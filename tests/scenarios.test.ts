// The three judge scenarios from the blueprint (section 12), end to end through the real modules.
import { initialRunState } from "@/lib/actions";
import { finalizeCheckpoint, loadCheckpoint } from "@/lib/checkpointStore";
import { parseIntent } from "@/lib/intentParser";
import { createGuard } from "@/lib/permissions";
import { runRecovery } from "@/lib/recovery";
import { SAMPLE_TRANSACTIONS as transactions } from "@/lib/sampleTransactions";
import { runWorkflow, type RunHooks } from "@/lib/workflowEngine";
import { buildPlan } from "@/lib/workflowPlanner";
import type { AuditInput, Role } from "@/types/workflow";

let failures = 0;
const check = (name: string, ok: boolean) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) failures++;
};
const before = JSON.stringify(transactions);
const hooks = (role: Role, log: AuditInput[], extra: Partial<RunHooks> = {}): RunHooks => ({
  delayMs: 0, onUpdate: () => {}, guard: createGuard(() => role, () => {}), onAudit: (e) => log.push(e), ...extra,
});
const run = (goal: string, h: RunHooks) => {
  const wf = buildPlan(parseIntent(goal)).workflow!;
  return runWorkflow(wf, initialRunState(), { transactions, workflowId: wf.workflowId }, h);
};

// A: successful execution
const logA: AuditInput[] = [];
const a = await run("Find failed transactions above ₹5,000, identify the main failure reason and prepare a report.", hooks("Analyst", logA));
check("A: completes with every step verified", a.workflow.status === "completed" && a.workflow.steps.every((s) => s.status === "verified"));
check("A: 9 of 24 failed, worth 92700", a.state.report?.failedCount === 9 && a.state.report.totalCount === 24 && a.state.report.failedValue === 92700);
check("A: main reason is Insufficient funds", a.state.report?.mainReason === "Insufficient funds");
check("A: audit has one completion per step", logA.filter((e) => e.status === "completed").length === a.workflow.steps.length);

// B: one-time simulated failure, then recovery from the saved checkpoint
const mem = new Map<string, string>();
const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
let armed = true;
const logB: AuditInput[] = [];
const b = await run("Analyze all failed transactions.", hooks("Admin", logB, {
  beforeExecute: (s) => { if (armed && s.action === "groupByFailureReason") { armed = false; throw new Error("Simulated failure"); } },
}));
check("B: fails at step 3 with steps 1-2 verified", b.workflow.status === "failed" && b.workflow.steps.map((s) => s.status).join() === "verified,verified,failed,pending,pending");
finalizeCheckpoint(b, storage);
const cp = loadCheckpoint(storage)!;
check("B: checkpoint survives a reload", !!cp);
const logR: AuditInput[] = [];
const r = await runRecovery(cp, { transactions, workflowId: cp.workflow.workflowId }, hooks("Analyst", logR), { role: "Analyst" });
check("B: recovery completes the workflow", r.outcome?.workflow.status === "completed");
check("B: earlier steps are not repeated", r.plan.keptSteps.length === 2 && r.outcome!.workflow.steps.slice(0, 2).every((s) => s.attempts === 1));
check("B: report is 14 of 48, worth 106100", r.outcome?.state.report?.failedCount === 14 && r.outcome.state.report.totalCount === 48 && r.outcome.state.report.failedValue === 106100);
check("B: recovery is in the audit trail", logR.some((e) => e.status === "recovered"));

// C: permission denied, for both roles
for (const role of ["Analyst", "Admin"] as Role[]) {
  const log: AuditInput[] = [];
  const c = await run("Delete all failed transactions.", hooks(role, log));
  check(`C (${role}): blocked and recorded`, c.workflow.status === "blocked" && log.some((e) => e.status === "blocked"));
}
check("C: dataset unchanged", JSON.stringify(transactions) === before);

if (failures) { console.error(`${failures} failed`); process.exit(1); }
console.log("\nAll passed");
