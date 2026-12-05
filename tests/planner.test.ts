// Run: node --experimental-strip-types --import ./tests/register.mjs tests/planner.test.ts
import { getActionSpec } from "../lib/actionRegistry";
import { parseIntent } from "../lib/intentParser";
import { validatePlan } from "../lib/planValidator";
import { buildPlan } from "../lib/workflowPlanner";

let fail = 0;
const check = (name: string, ok: boolean, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name} ${extra}`);
  if (!ok) fail++;
};
const plan = (t: string) => buildPlan(parseIntent(t));

// Scenario A
const a = plan("Find failed transactions above ₹5,000, identify the main failure reason and prepare a report.");
check("A: plan exists, no issues", !!a.workflow && a.issues.length === 0);
check("A: 5 ordered steps", a.workflow?.steps.map((s) => s.action).join(",") ===
  "filterTransactions,filterTransactions,groupByFailureReason,calculateFailureRate,generateReport");
check("A: threshold carried into step 2", a.workflow?.steps[1].input.minAmount === 5000, a.workflow?.steps[1].title);
check("A: ids sequential", a.workflow?.steps.map((s) => s.id).join(",") === "step-01,step-02,step-03,step-04,step-05");
check("A: all pending, nothing verified", a.workflow!.steps.every((s) => s.status === "pending") && a.workflow!.lastVerifiedStep === null);
check("A: permissions come from registry", a.workflow!.steps.every((s) => s.requiresPermission === getActionSpec(s.action)!.permission));

// Scenario B
const b = plan("Analyze all failed transactions.");
check("B: step 3 is the analysis step", b.workflow?.steps[2].action === "groupByFailureReason");
check("B: step 2 keeps all amounts", b.workflow?.steps[1].title === "Keep all amounts");

// Date window
const d = plan("failed transactions above 5k in the last 7 days, make a report");
check("Date: 6 steps, date step third", d.workflow?.steps.length === 6 && d.workflow.steps[2].action === "setDateRange");

// Scenario C
const c = plan("Delete all failed transactions.");
check("C: one deleteTransaction step", c.workflow?.steps.length === 1 && c.workflow.steps[0].action === "deleteTransaction");
check("C: flagged restricted", c.restricted.length === 1);

// Unsupported
const u = plan("What is the weather?");
check("Unsupported: no plan", u.workflow === null && u.issues.length === 0);

// Validator is deny-by-default
const good = a.workflow!.steps;
const unknown = validatePlan([{ ...good[0], action: "dropDatabase" as never }]);
check("Rejects unregistered action", !unknown.ok, unknown.issues[0]);
const wrongPerm = validatePlan([{ ...good[0], requiresPermission: "reports:export" }]);
check("Rejects wrong permission", !wrongPerm.ok, wrongPerm.issues[0]);
const badInput = validatePlan([{ ...good[0], input: { status: "Failed", sql: "DROP" } }]);
check("Rejects unexpected input keys", !badInput.ok, badInput.issues[0]);
const badNum = validatePlan([{ ...good[1], id: "step-01", input: { minAmount: -5 } }]);
check("Rejects negative amount", !badNum.ok, badNum.issues[0]);
check("Rejects empty plan", !validatePlan([]).ok);
check("Registry rejects prototype names", getActionSpec("constructor") === null && getActionSpec("__proto__") === null);

console.log(fail ? `\n${fail} FAILED` : "\nAll passed");
process.exit(fail ? 1 : 0);
