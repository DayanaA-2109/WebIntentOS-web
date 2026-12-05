import type { ParsedIntent, Workflow, WorkflowStep } from "@/types/workflow";
import { getActionSpec } from "./actionRegistry";
import { validatePlan } from "./planValidator";

export interface PlanResult {
  workflow: Workflow | null; // null when there is nothing to plan (unsupported goal) or the plan is invalid
  issues: string[]; // validation problems; empty when the plan is fine
  restricted: string[]; // step ids that will be blocked by the permission guard
}

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const stepId = (n: number) => `step-${String(n).padStart(2, "0")}`;

type StepDraft = Omit<WorkflowStep, "id" | "status" | "requiresPermission" | "retryPolicy"> &
  Pick<WorkflowStep, "action">;

/** Turns drafts into full steps. Permission and retry policy always come from the registry. */
function finalize(drafts: StepDraft[]): WorkflowStep[] {
  return drafts.map((d, i) => {
    const spec = getActionSpec(d.action);
    return {
      ...d,
      id: stepId(i + 1),
      status: "pending",
      // If the action is unknown the validator reports it; these defaults are never trusted.
      requiresPermission: spec?.permission ?? "transactions:delete",
      retryPolicy: spec?.retryPolicy ?? "none",
    } as WorkflowStep;
  });
}

function investigationDrafts(parsed: ParsedIntent): StepDraft[] {
  const f = parsed.intent.filters ?? {};
  const min = f.minAmount ?? 0;
  const drafts: StepDraft[] = [
    {
      action: "filterTransactions",
      title: "Filter to failed transactions",
      why: "You asked about failed payments, so every other transaction is hidden first.",
      input: { status: "Failed" },
      precondition: "Transaction data is loaded",
      postcondition: "Only failed transactions are shown in the table",
    },
    {
      action: "filterTransactions",
      title: min > 0 ? `Keep payments of ${rupees(min)} or more` : "Keep all amounts",
      why:
        min > 0
          ? `You set a minimum of ${rupees(min)}, so smaller failures are left out.`
          : "You did not set a minimum amount, so no failed payment is left out.",
      input: { minAmount: min },
      precondition: "Failed transactions are in view",
      postcondition:
        min > 0 ? `Every row shown is ${rupees(min)} or more` : "No rows are removed by this step",
    },
  ];

  if (f.lastDays) {
    drafts.push({
      action: "setDateRange",
      title: `Limit to the last ${f.lastDays} day${f.lastDays === 1 ? "" : "s"}`,
      why: "You named a time window, so older transactions are left out.",
      input: { lastDays: f.lastDays },
      precondition: "Failed transactions are in view",
      postcondition: "Every row shown falls inside the date window",
    });
  }

  drafts.push(
    {
      action: "groupByFailureReason",
      title: "Group failures by reason",
      why: "Counting failures by reason shows what is causing them most often.",
      input: { field: "failureReason" },
      precondition: "At least one failed transaction is in view",
      postcondition: "Each failure reason has a count and a value",
    },
    {
      action: "calculateFailureRate",
      title: "Calculate failure totals",
      why: "Totals show the scale: how many failed, how much money, and what share of payments.",
      input: {},
      precondition: "At least one failed transaction is in view",
      postcondition: "Failed count, failed value and failure rate are calculated",
    },
    {
      action: "generateReport",
      title: "Prepare the report",
      why: "The report is the output you asked for. It uses only results that were verified above.",
      input: {
        title: min > 0 ? `Failed payments of ${rupees(min)} or more` : "Failed payments report",
        includeBreakdown: true,
      },
      precondition: "Failure groups and totals are verified",
      postcondition: "A report with the main failure reason exists",
    }
  );
  return drafts;
}

function deleteDrafts(parsed: ParsedIntent): StepDraft[] {
  const status = parsed.intent.filters?.status;
  return [
    {
      action: "deleteTransaction",
      title: status ? `Delete ${status.toLowerCase()} transactions` : "Delete transactions",
      why: "You asked to delete transaction data. This is a destructive action.",
      input: status ? { status } : {},
      precondition: "The user is authorised to delete transactions",
      postcondition: "Not applicable: this action is blocked in the MVP",
    },
  ];
}

export function buildPlan(parsed: ParsedIntent): PlanResult {
  let drafts: StepDraft[];
  switch (parsed.intent.type) {
    case "investigate_failed_transactions":
      drafts = investigationDrafts(parsed);
      break;
    case "delete_transactions":
      drafts = deleteDrafts(parsed);
      break;
    default:
      return { workflow: null, issues: [], restricted: [] };
  }

  const steps = finalize(drafts);
  const check = validatePlan(steps);
  if (!check.ok) return { workflow: null, issues: check.issues, restricted: [] };

  const now = new Date().toISOString();
  return {
    workflow: {
      workflowId: `wf-${Date.now().toString(36)}`,
      intentText: parsed.text,
      intent: parsed.intent,
      steps,
      lastVerifiedStep: null,
      status: "planned",
      updatedAt: now,
    },
    issues: [],
    restricted: check.restricted,
  };
}
