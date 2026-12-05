// Run: node --experimental-strip-types --import ./tests/register.mjs tests/engine.test.ts
import { initialRunState, verifyPostcondition } from "../lib/actions";
import { parseIntent } from "../lib/intentParser";
import { SAMPLE_TRANSACTIONS } from "../lib/sampleTransactions";
import { buildPlan } from "../lib/workflowPlanner";
import { runWorkflow } from "../lib/workflowEngine";
import { DEFAULT_FILTERS } from "../lib/analytics";

let fail = 0;
const check = (name: string, ok: boolean, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name} ${extra}`);
  if (!ok) fail++;
};

async function run(text: string, hooks: Partial<Parameters<typeof runWorkflow>[3]> = {}) {
  const wf = buildPlan(parseIntent(text)).workflow!;
  const updates: string[] = [];
  const out = await runWorkflow(wf, initialRunState(), { transactions: SAMPLE_TRANSACTIONS, workflowId: wf.workflowId }, {
    onUpdate: (u) => updates.push(u.message),
    ...hooks,
  });
  return { wf, out, updates };
}

const before = JSON.stringify(SAMPLE_TRANSACTIONS);

// Scenario A
{
  const { wf, out } = await run("Find failed transactions above ₹5,000, identify the main failure reason and prepare a report.");
  const r = out.state.report!;
  check("A: completed, all verified", out.workflow.status === "completed" && out.workflow.steps.every((s) => s.status === "verified"));
  check("A: 9 failed rows, ₹92,700", r.failedCount === 9 && r.failedValue === 92700, `${r.failedCount} / ${r.failedValue}`);
  check("A: main reason Insufficient funds (5)", r.mainReason === "Insufficient funds" && r.groups[0].count === 5);
  check("A: breakdown 5/2/1/1", r.groups.map((g) => g.count).join("/") === "5/2/1/1");
  check("A: snapshot 9 failed rows; 24 payments in scope; rate 37.5%", r.transactions.length === 9 && r.totalCount === 24 && r.failureRate.toFixed(1) === "37.5");
  check("A: stable report id", r.reportId === `rpt-${wf.workflowId}`);
  check("A: filters really changed", out.state.filters.status === "Failed" && out.state.filters.minAmount === 5000);
  check("A: last verified is step-05, snapshot has ids", out.workflow.lastVerifiedStep === "step-05" && out.workflow.stateSnapshot?.visibleTransactionIds?.length === 9);
  check("A: every step has evidence", out.workflow.steps.every((s) => !!s.evidence));
}

// Scenario B inputs (all failed)
{
  const { out } = await run("Analyze all failed transactions.");
  const r = out.state.report!;
  check("B: 14 failed, ₹1,06,100, rate 29.2%", r.failedCount === 14 && r.failedValue === 106100 && r.failureRate.toFixed(1) === "29.2");
  check("B: main reason Insufficient funds (7)", r.mainReason === "Insufficient funds" && r.groups[0].count === 7);
}

// Date window, checked against an independent calculation
{
  const { out } = await run("failed transactions above 5k in the last 7 days, make a report");
  const expected = SAMPLE_TRANSACTIONS.filter((t) => t.status === "Failed" && t.amount >= 5000 && t.date >= "2026-11-29" && t.date <= "2026-12-05").length;
  check("Date: window 2026-11-29..2026-12-05", out.state.filters.dateFrom === "2026-11-29" && out.state.filters.dateTo === "2026-12-05");
  check("Date: report count matches independent count", out.state.report?.failedCount === expected, `${expected}`);
}

// Scenario C
{
  const { out } = await run("Delete all failed transactions.");
  check("C: blocked, not completed", out.workflow.status === "blocked" && out.workflow.steps[0].status === "blocked");
  check("C: filters, analysis and report untouched", JSON.stringify(out.state.filters) === JSON.stringify(DEFAULT_FILTERS) && out.state.report === null && out.state.groups === null);
  check("C: dataset not mutated", JSON.stringify(SAMPLE_TRANSACTIONS) === before);
}

// Precondition stop: nothing matches
{
  const { out } = await run("Find failed transactions above 10 lakh and prepare a report");
  const failed = out.workflow.steps.find((s) => s.status === "failed");
  check("Empty result: stops cleanly at the analysis step", out.workflow.status === "failed" && failed?.id === "step-03", failed?.error?.slice(0, 40));
  check("Empty result: earlier steps stay verified", out.workflow.steps.slice(0, 2).every((s) => s.status === "verified") && out.workflow.lastVerifiedStep === "step-02");
}

// Hooks used by later phases
{
  let verifiedCalls = 0;
  const { out } = await run("Analyze all failed transactions", {
    beforeExecute: (s) => { if (s.action === "groupByFailureReason") throw new Error("Simulated analytics service unavailable"); },
    onStepVerified: () => { verifiedCalls++; },
  });
  check("Hook: injected error fails step 3 only", out.workflow.status === "failed" && out.workflow.steps[2].status === "failed" && out.workflow.steps[2].error?.includes("Simulated") === true);
  check("Hook: checkpoint callback ran for the 2 verified steps", verifiedCalls === 2 && out.workflow.lastVerifiedStep === "step-02");
  check("Hook: later steps still pending", out.workflow.steps.slice(3).every((s) => s.status === "pending") && out.state.report === null);
}
{
  const { out } = await run("Analyze all failed transactions", { guard: (s) => (s.action === "generateReport" ? { allowed: false, reason: "No reports:create permission" } : { allowed: true }) });
  check("Hook: guard can block a step", out.workflow.status === "blocked" && out.workflow.steps[4].status === "blocked" && out.state.report === null);
}

// Verifier catches a wrong result
{
  const wf = buildPlan(parseIntent("Analyze all failed transactions")).workflow!;
  const ctx = { transactions: SAMPLE_TRANSACTIONS, workflowId: wf.workflowId };
  const bad = verifyPostcondition(wf.steps[0], initialRunState(), initialRunState(), ctx);
  check("Verifier rejects a step that changed nothing", !bad.passed, bad.evidence);
}

console.log(fail ? `\n${fail} FAILED` : "\nAll passed");
process.exit(fail ? 1 : 0);
