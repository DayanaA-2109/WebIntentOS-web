// Run: node --experimental-strip-types --import ./tests/register.mjs tests/recovery.test.ts
import { initialRunState, type ExecContext } from "../lib/actions";
import { CHECKPOINT_KEY, finalizeCheckpoint, isResumable, loadCheckpoint, parseCheckpoint, saveCheckpoint, type Checkpoint } from "../lib/checkpointStore";
import { parseIntent } from "../lib/intentParser";
import { ROLE_PERMISSIONS, createGuard, type Policy } from "../lib/permissions";
import { planRecovery, runRecovery } from "../lib/recovery";
import { SAMPLE_TRANSACTIONS } from "../lib/sampleTransactions";
import { runWorkflow, type RunHooks, type RunOutcome } from "../lib/workflowEngine";
import { buildPlan } from "../lib/workflowPlanner";
import type { AuditInput, Role, Workflow } from "../types/workflow";

let fail = 0;
const check = (name: string, ok: boolean, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name} ${extra}`);
  if (!ok) fail++;
};
const before = JSON.stringify(SAMPLE_TRANSACTIONS);

const mem = () => {
  const m = new Map<string, string>();
  return { m, s: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } };
};
const ctxOf = (wf: Workflow): ExecContext => ({ transactions: SAMPLE_TRANSACTIONS, workflowId: wf.workflowId });
const plan = (text: string) => buildPlan(parseIntent(text)).workflow!;

/** The failure simulation, exactly as the page does it: throw once on the analysis step. */
function simulateOnce() {
  let armed = true;
  return (step: { action: string }) => {
    if (armed && step.action === "groupByFailureReason") {
      armed = false;
      throw new Error("Simulated failure: analytics service unavailable");
    }
  };
}

async function firstRun(text: string, store: ReturnType<typeof mem>, extra: Partial<RunHooks> = {}, role: Role = "Admin") {
  const wf = plan(text);
  const events: AuditInput[] = [];
  const out = await runWorkflow(wf, initialRunState(), ctxOf(wf), {
    onUpdate: () => {},
    guard: createGuard(() => role),
    onAudit: (e) => events.push(e),
    onStepVerified: (w, st) => void saveCheckpoint(w, st, store.s),
    ...extra,
  });
  finalizeCheckpoint(out, store.s);
  return { wf, out, events };
}

// ================= Scenario B: fail, checkpoint, recover
{
  const store = mem();
  const { wf, out } = await firstRun("Analyze all failed transactions.", store, { beforeExecute: simulateOnce() });
  check("B: stops at step-03, steps 1-2 verified", out.workflow.status === "failed" && out.workflow.steps[2].status === "failed" && out.workflow.steps.slice(0, 2).every((s) => s.status === "verified"));
  check("B: failure is marked execution, 1 attempt", out.workflow.steps[2].failureKind === "execution" && out.workflow.steps[2].attempts === 1);
  const cp = loadCheckpoint(store.s)!;
  check("B: checkpoint survives (loaded from storage as a refresh would)", !!cp && cp.workflow.status === "failed" && cp.workflow.lastVerifiedStep === "step-02" && isResumable(cp));
  check("B: checkpoint holds the 14 failed ids that were in view", cp.workflow.stateSnapshot?.visibleTransactionIds?.length === 14);

  const p = planRecovery(cp, ctxOf(wf), "Analyst");
  check("B: plan = retry from step-03, steps 1-2 kept, nothing rebuilt", p.action === "retry" && p.runnable && p.resumeFrom === "step-03" && p.keptSteps.join() === "step-01,step-02" && !p.rebuilt, p.message);
  check("B: plan explains what it re-checked", p.notes.some((n) => n.includes("Re-checked 2 verified steps")));

  const executed: string[] = [];
  const events: AuditInput[] = [];
  const run = await runRecovery(cp, ctxOf(wf), {
    onUpdate: () => {},
    guard: createGuard(() => "Analyst"),
    beforeExecute: (s) => void executed.push(s.id),
    onAudit: (e) => events.push(e),
    onStepVerified: (w, st) => void saveCheckpoint(w, st, store.s),
  }, { role: "Analyst" });
  const o = run.outcome!;
  check("B: recovery completes with every step verified", o.workflow.status === "completed" && o.workflow.steps.every((s) => s.status === "verified"));
  check("B: ONLY steps 3-5 executed; steps 1-2 were not redone", executed.join() === "step-03,step-04,step-05", executed.join());
  check("B: step-03 ran twice in total (attempt 2)", o.workflow.steps[2].attempts === 2);
  check("B: report is complete (14 failed, ₹1,06,100, Insufficient funds)", o.state.report?.failedCount === 14 && o.state.report.failedValue === 106100 && o.state.report.mainReason === "Insufficient funds");

  const clean = await firstRun("Analyze all failed transactions.", mem());
  const a = clean.out.state.report!, b = o.state.report!;
  check("B: recovered report equals an uninterrupted run's (ignoring ids/time)", JSON.stringify({ ...a, reportId: 0, workflowId: 0, generatedAt: 0 }) === JSON.stringify({ ...b, reportId: 0, workflowId: 0, generatedAt: 0 }));
  check("B: report id is the stable one for this workflow (no duplicate)", b.reportId === `rpt-${wf.workflowId}`);

  check("B: audit: recovery started, step 3 'recovered', final 'recovered'", events[0].action === "recover" && events[0].status === "started" && events.some((e) => e.stepId === "step-03" && e.status === "recovered" && e.recovery === "retry_succeeded") && events[events.length - 1].status === "recovered" && events[events.length - 1].recovery === "completed");
  check("B: audit has no 'started' for steps 1-2 during recovery", !events.some((e) => (e.stepId === "step-01" || e.stepId === "step-02") && e.status === "started"));
  finalizeCheckpoint(o, store.s);
  check("B: checkpoint is cleared after success", store.m.get(CHECKPOINT_KEY) === undefined && loadCheckpoint(store.s) === null);
}

// ================= Retry once, then ask
{
  const store = mem();
  const alwaysFail = (s: { action: string }) => { if (s.action === "groupByFailureReason") throw new Error("Simulated failure"); };
  const { wf } = await firstRun("Analyze all failed transactions", store, { beforeExecute: alwaysFail });
  let cp = loadCheckpoint(store.s)!;
  const p1 = planRecovery(cp, ctxOf(wf), "Analyst");
  check("Retry-once: first recovery is automatic", p1.action === "retry");
  const r1 = await runRecovery(cp, ctxOf(wf), { onUpdate: () => {}, beforeExecute: alwaysFail, guard: createGuard(() => "Analyst") }, { role: "Analyst" });
  check("Retry-once: it fails again, still not completed", r1.outcome!.workflow.status === "failed" && r1.outcome!.workflow.steps[2].attempts === 2);
  cp = finalizeCheckpoint(r1.outcome!, store.s)!;
  const p2 = planRecovery(cp, ctxOf(wf), "Analyst");
  check("Retry-once: a second automatic retry is NOT offered", p2.action === "needs_confirmation" && !p2.runnable, p2.message);
  const logged: AuditInput[] = [];
  const r2 = await runRecovery(cp, ctxOf(wf), { onUpdate: () => {}, onAudit: (e) => logged.push(e) }, { role: "Analyst" });
  check("Retry-once: unconfirmed recovery runs nothing and says why", r2.outcome === null && logged.length === 1 && logged[0].recovery === "needs_confirmation");
  const p3 = planRecovery(cp, ctxOf(wf), "Analyst", { confirmed: true });
  check("Retry-once: explicit confirmation allows one more try", p3.action === "retry" && p3.runnable);
  const r3 = await runRecovery(cp, ctxOf(wf), { onUpdate: () => {}, guard: createGuard(() => "Analyst") }, { role: "Analyst", confirmed: true });
  check("Retry-once: confirmed retry succeeds (fault is gone)", r3.outcome!.workflow.status === "completed" && r3.outcome!.workflow.steps[2].attempts === 3);
}

// ================= Nothing to retry: precondition
{
  const store = mem();
  const { wf, out } = await firstRun("Find failed transactions above 10 lakh and prepare a report", store);
  const cp = loadCheckpoint(store.s)!;
  const p = planRecovery(cp, ctxOf(wf), "Analyst");
  check("Precondition failure: saved with steps 1-2 verified", out.workflow.steps[2].failureKind === "precondition" && cp.workflow.lastVerifiedStep === "step-02");
  check("Precondition failure: unrecoverable, tells the user to change the goal", p.action === "unrecoverable" && !p.runnable && p.message.includes("new goal"), p.message);
}

// ================= Refresh mid-run (no failure recorded): resume
{
  const store = mem();
  let snap: Checkpoint | null = null;
  let n = 0;
  const wf = plan("Analyze all failed transactions");
  await runWorkflow(wf, initialRunState(), ctxOf(wf), {
    onUpdate: () => {},
    onStepVerified: (w, st) => { n++; if (n === 3) snap = saveCheckpoint(w, st, store.s).checkpoint; }, // the page "closed" right after step 3
  });
  const cp = loadCheckpoint(store.s)!;
  check("Refresh: checkpoint after step 3 is 'running' (interrupted) and resumable", cp.workflow.status === "running" && isResumable(cp) && !!snap);
  const p = planRecovery(cp, ctxOf(wf), "Analyst");
  check("Refresh: plan = resume from step-04 (not a retry)", p.action === "resume" && p.resumeFrom === "step-04" && p.keptSteps.length === 3, p.message);
  const executed: string[] = [];
  const r = await runRecovery(cp, ctxOf(wf), { onUpdate: () => {}, beforeExecute: (s) => void executed.push(s.id), guard: createGuard(() => "Analyst") }, { role: "Analyst" });
  check("Refresh: finishes with steps 4-5 only", r.outcome!.workflow.status === "completed" && executed.join() === "step-04,step-05" && r.outcome!.state.report?.failedCount === 14);
}

// ================= Tampered / stale checkpoints are not trusted
{
  const store = mem();
  const failAtTotals = (s: { action: string }) => { if (s.action === "calculateFailureRate") throw new Error("Simulated failure"); };
  const { wf } = await firstRun("Analyze all failed transactions", store, { beforeExecute: failAtTotals });
  const good = loadCheckpoint(store.s)!;
  check("Tamper setup: failed at step-04 with groups saved", good.workflow.lastVerifiedStep === "step-03" && !!good.state.groups);

  const wrongGroups = parseCheckpoint(JSON.parse(JSON.stringify(good)))!;
  wrongGroups.state.groups![0].count += 5;
  const p1 = planRecovery(wrongGroups, ctxOf(wf), "Analyst");
  check("Tamper: wrong saved counts fail the re-check and are recomputed", p1.rebuilt && p1.resumeFrom === "step-03", p1.notes.join(" | "));
  const r1 = await runRecovery(wrongGroups, ctxOf(wf), { onUpdate: () => {}, guard: createGuard(() => "Analyst") }, { role: "Analyst" });
  check("Tamper: recovery still ends with the CORRECT report (14 failures)", r1.outcome!.workflow.status === "completed" && r1.outcome!.state.report?.failedCount === 14 && r1.outcome!.state.groups!.reduce((s, g) => s + g.count, 0) === 14);

  const wrongFilters = parseCheckpoint(JSON.parse(JSON.stringify(good)))!;
  wrongFilters.state.filters.failureReason = "Timeout";
  const p2 = planRecovery(wrongFilters, ctxOf(wf), "Analyst");
  check("Tamper: extra filter is detected (state drift) and rebuilt", p2.rebuilt && p2.state!.filters.failureReason === "All", p2.notes.join(" | "));

  const shortIds = parseCheckpoint(JSON.parse(JSON.stringify(good)))!;
  shortIds.workflow.stateSnapshot = { ...shortIds.workflow.stateSnapshot, visibleTransactionIds: ["TXN-0000"] };
  check("Drift: saved visible ids no longer match the data -> rebuilt", planRecovery(shortIds, ctxOf(wf), "Analyst").rebuilt);

  const garbage = parseCheckpoint(JSON.parse(JSON.stringify(good)))!;
  (garbage.state as unknown as Record<string, unknown>).groups = [{}];
  const pg = planRecovery(garbage, ctxOf(wf), "Analyst");
  check("Tamper: malformed saved results never crash the planner", pg.rebuilt && pg.runnable);

  const orphan = parseCheckpoint(JSON.parse(JSON.stringify(good)))!;
  orphan.state.report = { reportId: "x" } as never;
  check("Stale output of an unverified step is discarded", planRecovery(orphan, ctxOf(wf), "Analyst").state!.report === null);
}

// ================= Parsing rejects bad data
{
  const store = mem();
  await firstRun("Analyze all failed transactions", store, { beforeExecute: simulateOnce() });
  const good = JSON.parse(store.m.get(CHECKPOINT_KEY)!);
  const mutate = (f: (c: any) => void) => { const c = JSON.parse(JSON.stringify(good)); f(c); return parseCheckpoint(c); };
  check("Parse: good checkpoint accepted", parseCheckpoint(good) !== null);
  check("Parse: unknown action rejected", mutate((c) => (c.workflow.steps[0].action = "dropTables")) === null);
  check("Parse: wrong permission on a step rejected", mutate((c) => (c.workflow.steps[0].requiresPermission = "transactions:delete")) === null);
  check("Parse: invalid step input rejected", mutate((c) => (c.workflow.steps[2].input = { field: "customer" })) === null);
  check("Parse: bad step status rejected", mutate((c) => (c.workflow.steps[0].status = "hacked")) === null);
  check("Parse: bad filters rejected", mutate((c) => (c.state.filters.minAmount = -5)) === null);
  check("Parse: wrong version rejected", mutate((c) => (c.version = 2)) === null);
  check("Parse: non-object rejected", parseCheckpoint("x") === null && parseCheckpoint(null) === null && parseCheckpoint([]) === null);
  const s2 = mem();
  s2.m.set(CHECKPOINT_KEY, "{broken");
  check("Load: corrupt JSON gives null and is removed", loadCheckpoint(s2.s) === null && !s2.m.has(CHECKPOINT_KEY));
  const throwing = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("quota"); }, removeItem: () => { throw new Error("x"); } };
  const wf = plan("Analyze all failed transactions");
  check("Storage that throws never crashes (checkpoint still returned in memory)", loadCheckpoint(throwing) === null && saveCheckpoint(wf, initialRunState(), throwing).persisted === false && loadCheckpoint(null) === null);
}

// ================= Permissions during recovery
{
  const store = mem();
  const { wf } = await firstRun("Analyze all failed transactions", store, { beforeExecute: simulateOnce() });
  const cp = loadCheckpoint(store.s)!;
  const policy: Policy = { Analyst: ROLE_PERMISSIONS.Analyst.filter((p) => p !== "reports:create"), Admin: ROLE_PERMISSIONS.Admin };
  const p = planRecovery(cp, ctxOf(wf), "Analyst", { policy });
  check("Permission: role that lost reports:create cannot recover", p.action === "blocked" && !p.runnable && p.message.includes("reports:create"), p.message);
  const events: AuditInput[] = [];
  const executed: string[] = [];
  const r = await runRecovery(cp, ctxOf(wf), { onUpdate: () => {}, beforeExecute: (s) => void executed.push(s.id), onAudit: (e) => events.push(e), guard: createGuard(() => "Analyst", undefined, policy) }, { role: "Analyst", policy });
  check("Permission: blocked recovery runs nothing and is audited as blocked", r.outcome === null && executed.length === 0 && events[0].status === "blocked" && events[0].permission === "blocked");
  const t = JSON.parse(JSON.stringify(cp)); t.workflow.status = "blocked";
  check("A blocked workflow can never be recovered", planRecovery(parseCheckpoint(t)!, ctxOf(wf), "Admin").action === "unrecoverable");
}
{
  // a delete plan can never be revived, even from a handcrafted failed checkpoint
  const wf = plan("Delete all failed transactions");
  const cp: Checkpoint = { version: 1, savedAt: "t", state: initialRunState(), workflow: { ...wf, status: "failed", steps: wf.steps.map((s) => ({ ...s, status: "failed" as const })) } };
  const p = planRecovery(cp, ctxOf(wf), "Admin");
  check("Delete plan: recovery is blocked even for Admin", p.action === "blocked" && !p.runnable, p.message);
}

// ================= Already complete
{
  const store = mem();
  const wf = plan("Analyze all failed transactions");
  const out = await runWorkflow(wf, initialRunState(), ctxOf(wf), { onUpdate: () => {} });
  const cp: Checkpoint = { version: 1, savedAt: "t", state: out.state, workflow: { ...out.workflow, status: "running" } }; // crashed before the status was saved
  const p = planRecovery(cp, ctxOf(wf), "Analyst");
  check("All steps verified: nothing to run, workflow marked completed", p.action === "nothing_to_do" && !p.runnable && p.workflow?.status === "completed" && p.state?.report !== null);
  const r = await runRecovery(cp, ctxOf(wf), { onUpdate: () => {} }, { role: "Analyst" });
  check("All steps verified: runRecovery returns the finished outcome", r.outcome?.workflow.status === "completed" && !!r.outcome.state.report);
  const done = JSON.parse(JSON.stringify(cp)); done.workflow.status = "completed";
  check("Completed workflow: nothing to recover", planRecovery(parseCheckpoint(done)!, ctxOf(wf), "Analyst").action === "nothing_to_do");
  void store;
}

// ================= finalizeCheckpoint
{
  const store = mem();
  const wf = plan("Analyze all failed transactions");
  const mk = (status: Workflow["status"]): RunOutcome => ({ workflow: { ...wf, status }, state: initialRunState() });
  check("finalize: failed run keeps a checkpoint", finalizeCheckpoint(mk("failed"), store.s) !== null && store.m.has(CHECKPOINT_KEY));
  check("finalize: completed run clears it", finalizeCheckpoint(mk("completed"), store.s) === null && !store.m.has(CHECKPOINT_KEY));
  saveCheckpoint(wf, initialRunState(), store.s);
  check("finalize: blocked run clears it", finalizeCheckpoint(mk("blocked"), store.s) === null && !store.m.has(CHECKPOINT_KEY));
}

check("Dataset never mutated", JSON.stringify(SAMPLE_TRANSACTIONS) === before);
console.log(fail ? `\n${fail} FAILED` : "\nAll passed");
process.exit(fail ? 1 : 0);
