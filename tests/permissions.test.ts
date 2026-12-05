// Run: node --experimental-strip-types --import ./tests/register.mjs tests/permissions.test.ts
import { initialRunState } from "../lib/actions";
import { ACTION_REGISTRY } from "../lib/actionRegistry";
import { AUDIT_KEY, MAX_AUDIT_EVENTS, appendAuditEvent, loadAudit, saveAudit } from "../lib/audit";
import { parseIntent } from "../lib/intentParser";
import {
  ROLE_PERMISSIONS,
  checkPermission,
  checkPermissionFor,
  createGuard,
  upsertDecision,
  type Policy,
} from "../lib/permissions";
import { SAMPLE_TRANSACTIONS } from "../lib/sampleTransactions";
import { runWorkflow } from "../lib/workflowEngine";
import { buildPlan } from "../lib/workflowPlanner";
import type { AuditEvent, AuditInput, PermissionDecision, Role } from "../types/workflow";

let fail = 0;
const check = (name: string, ok: boolean, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name} ${extra}`);
  if (!ok) fail++;
};

// ---------- the policy itself
const registered = Object.keys(ACTION_REGISTRY).filter((a) => !ACTION_REGISTRY[a as keyof typeof ACTION_REGISTRY].restricted);
for (const role of ["Analyst", "Admin"] as Role[]) {
  check(`${role}: every registered, non-restricted action is allowed`, registered.every((a) => checkPermission(role, a).allowed));
  const del = checkPermission(role, "deleteTransaction");
  check(`${role}: deleteTransaction is blocked and explained`, !del.allowed && del.permission === "transactions:delete" && del.reason.includes(role) && del.reason.includes("every role"), del.reason);
}
check("Nobody holds transactions:delete", !ROLE_PERMISSIONS.Analyst.includes("transactions:delete") && !ROLE_PERMISSIONS.Admin.includes("transactions:delete"));
for (const name of ["dropTables", "constructor", "__proto__", "toString", ""]) {
  const d = checkPermission("Admin", name);
  check(`Unknown action "${name}" is denied, even for Admin`, !d.allowed && d.permission === null && d.reason.includes("denied by default"));
}
check("settings:manage is Admin only", checkPermissionFor("Admin", "settings:manage").allowed && !checkPermissionFor("Analyst", "settings:manage").allowed);
check("Denial names who can do it", checkPermissionFor("Analyst", "settings:manage").reason.includes("Only Admin"), checkPermissionFor("Analyst", "settings:manage").reason);
check("Allowed decision reason names the permission", checkPermission("Analyst", "generateReport").reason.includes("reports:create"));

// ---------- engine + guard + audit
const ctxFor = (wfId: string) => ({ transactions: SAMPLE_TRANSACTIONS, workflowId: wfId });
async function run(text: string, role: () => Role, policy?: Policy) {
  const wf = buildPlan(parseIntent(text)).workflow!;
  const decisions: PermissionDecision[] = [];
  const events: AuditInput[] = [];
  const out = await runWorkflow(wf, initialRunState(), ctxFor(wf.workflowId), {
    onUpdate: () => {},
    guard: createGuard(role, (d) => decisions.push(d), policy),
    onAudit: (e) => events.push(e),
  });
  return { wf, out, decisions, events };
}
const before = JSON.stringify(SAMPLE_TRANSACTIONS);

{
  const { out, decisions, events } = await run("Find failed transactions above ₹5,000, identify the main failure reason and prepare a report.", () => "Analyst");
  check("A as Analyst: completes with a report", out.workflow.status === "completed" && out.state.report?.failedCount === 9);
  check("A: 5 decisions, all allowed, each with a reason", decisions.length === 5 && decisions.every((d) => d.allowed && d.reason.length > 0 && d.role === "Analyst"));
  check("A: decisions are in step order", decisions.map((d) => d.stepId).join() === "step-01,step-02,step-03,step-04,step-05");
  check("A: audit has started+completed for each step", events.filter((e) => e.status === "started").length === 5 && events.filter((e) => e.status === "completed").length === 5);
  check("A: audit has no blocked or failed events", !events.some((e) => e.status === "blocked" || e.status === "failed"));
  check("A: completed message carries the evidence", events.some((e) => e.status === "completed" && e.message.includes("Most common: Insufficient funds")));
  check("A: every event names workflow, step and action", events.every((e) => e.workflowId === out.workflow.workflowId && !!e.stepId && !!e.action));
}
{
  const { out, decisions } = await run("Analyze all failed transactions", () => "Admin");
  check("B as Admin: also completes", out.workflow.status === "completed" && decisions.every((d) => d.allowed && d.role === "Admin"));
}
for (const role of ["Analyst", "Admin"] as Role[]) {
  const { out, decisions, events } = await run("Delete all failed transactions.", () => role);
  const blockedEvents = events.filter((e) => e.status === "blocked");
  check(`C as ${role}: blocked, nothing changed`, out.workflow.status === "blocked" && out.state.report === null && out.state.groups === null && JSON.stringify(SAMPLE_TRANSACTIONS) === before);
  check(`C as ${role}: the guard, not the fallback, made the decision`, decisions.length === 1 && !decisions[0].allowed && decisions[0].reason.includes("transactions:delete"), decisions[0]?.reason);
  check(`C as ${role}: exactly one blocked audit event, permission=blocked`, blockedEvents.length === 1 && blockedEvents[0].permission === "blocked" && blockedEvents[0].action === "deleteTransaction");
  check(`C as ${role}: the blocked action never "started"`, !events.some((e) => e.status === "started"));
}
{
  // Without any guard the engine's own restricted check still blocks (defence in depth)
  const wf = buildPlan(parseIntent("Delete all failed transactions")).workflow!;
  const events: AuditInput[] = [];
  const out = await runWorkflow(wf, initialRunState(), ctxFor(wf.workflowId), { onUpdate: () => {}, onAudit: (e) => events.push(e) });
  check("No guard: restricted action is still blocked and audited", out.workflow.status === "blocked" && events.some((e) => e.status === "blocked"));
}
{
  // Permission is checked immediately before EACH step: revoke reports:create after step 4
  const policy: Policy = { Analyst: [...ROLE_PERMISSIONS.Analyst], Admin: [...ROLE_PERMISSIONS.Admin] };
  const wf = buildPlan(parseIntent("Analyze all failed transactions")).workflow!;
  const decisions: PermissionDecision[] = [];
  const events: AuditInput[] = [];
  const out = await runWorkflow(wf, initialRunState(), ctxFor(wf.workflowId), {
    onUpdate: () => {},
    guard: createGuard(() => "Analyst", (d) => decisions.push(d), policy),
    onAudit: (e) => {
      events.push(e);
      if (e.stepId === "step-04" && e.status === "completed") policy.Analyst = policy.Analyst.filter((p) => p !== "reports:create");
    },
  });
  check("Revoked mid-run: first four steps verified, step 5 blocked", out.workflow.steps.slice(0, 4).every((s) => s.status === "verified") && out.workflow.steps[4].status === "blocked");
  check("Revoked mid-run: no report was created", out.state.report === null);
  check("Revoked mid-run: reason names reports:create", decisions[4].reason.includes("reports:create"), decisions[4].reason);
  check("Revoked mid-run: earlier work is kept (lastVerifiedStep)", out.workflow.lastVerifiedStep === "step-04");
}
{
  // Role is read fresh before every step
  let role: Role = "Analyst";
  const seen: Role[] = [];
  const wf = buildPlan(parseIntent("Analyze all failed transactions")).workflow!;
  await runWorkflow(wf, initialRunState(), ctxFor(wf.workflowId), {
    onUpdate: () => {},
    guard: createGuard(() => role, (d) => seen.push(d.role)),
    onAudit: (e) => { if (e.stepId === "step-02" && e.status === "completed") role = "Admin"; },
  });
  check("Role switch mid-run is picked up on the next step", seen.join() === "Analyst,Analyst,Admin,Admin,Admin", seen.join());
}
{
  const d1: PermissionDecision = { workflowId: "w", stepId: "step-01", action: "a", permission: null, role: "Analyst", allowed: true, reason: "x", at: "t" };
  const list = upsertDecision(upsertDecision([], d1), { ...d1, allowed: false, reason: "y" });
  check("upsertDecision replaces the same step", list.length === 1 && list[0].reason === "y");
}

// ---------- audit store
{
  let h: AuditEvent[] = [];
  h = appendAuditEvent(h, { workflowId: "w1", status: "planned", message: "m1" }, () => "2026-12-05T10:00:00.000Z");
  const h2 = appendAuditEvent(h, { workflowId: "w1", status: "blocked", permission: "blocked", message: "m2" });
  check("appendAuditEvent is pure and adds id + timestamp", h.length === 1 && h2.length === 2 && !!h2[1].id && !!h2[1].timestamp && h2[0].timestamp === "2026-12-05T10:00:00.000Z");
  check("ids are unique", new Set(h2.map((e) => e.id)).size === 2);

  let big: AuditEvent[] = [];
  for (let i = 0; i < MAX_AUDIT_EVENTS + 25; i++) big = appendAuditEvent(big, { workflowId: "w", status: "completed", message: `m${i}` });
  check("History is capped, newest kept", big.length === MAX_AUDIT_EVENTS && big[big.length - 1].message === `m${MAX_AUDIT_EVENTS + 24}` && big[0].message === "m25");

  const store = new Map<string, string>();
  const fake = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
  check("save + load round trip", saveAudit(h2, fake) && loadAudit(fake).length === 2);
  store.set(AUDIT_KEY, "{not json");
  check("Corrupt JSON loads as empty, no crash", loadAudit(fake).length === 0);
  store.set(AUDIT_KEY, JSON.stringify([h2[0], { nope: 1 }, "x", null, { ...h2[1], status: "hacked" }]));
  check("Malformed or unknown-status rows are dropped", loadAudit(fake).length === 1);
  store.set(AUDIT_KEY, JSON.stringify({ a: 1 }));
  check("Non-array JSON loads as empty", loadAudit(fake).length === 0);
  const throwing = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("quota"); }, removeItem: () => { throw new Error("denied"); } };
  check("Storage that throws never crashes the app", loadAudit(throwing).length === 0 && saveAudit(h2, throwing) === false);
  check("No storage at all (server render) is safe", loadAudit(null).length === 0 && saveAudit(h2, null) === false);
}

check("Dataset never mutated by any test", JSON.stringify(SAMPLE_TRANSACTIONS) === before);
console.log(fail ? `\n${fail} FAILED` : "\nAll passed");
process.exit(fail ? 1 : 0);
