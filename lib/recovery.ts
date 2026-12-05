import type { AuditInput, Filters, Role, RunState, Workflow, WorkflowStep } from "@/types/workflow";
import { checkPrecondition, executeAction, initialRunState, verifyPostcondition, type ExecContext } from "./actions";
import { getActionSpec } from "./actionRegistry";
import { applyFilters, DEFAULT_FILTERS } from "./analytics";
import type { Checkpoint } from "./checkpointStore";
import { checkPermission, type Policy } from "./permissions";
import { validatePlan } from "./planValidator";
import { runWorkflow, type RunHooks, type RunOutcome } from "./workflowEngine";

/**
 * Phase 7: the Recovery Brain.
 *
 * planRecovery decides what to do with a saved checkpoint WITHOUT running anything:
 *   1. is the saved plan still valid?
 *   2. do the earlier verified results still hold against the data? (re-checked, not trusted)
 *   3. which is the first step that is not safely done?
 *   4. may the current role run the rest? may this step be retried automatically?
 * runRecovery then executes that decision. Verified steps are never repeated unless
 * their saved results fail the re-check, in which case they are recomputed from their saved inputs.
 */

export type RecoveryAction =
  | "retry" // a step failed: run it again
  | "resume" // the run was interrupted (refresh/close): continue from the next step
  | "needs_confirmation" // automatic retries used up or not allowed: the user must confirm
  | "unrecoverable" // retrying cannot help (e.g. nothing matched the filters)
  | "blocked" // the current role may not run the remaining steps
  | "invalid" // the checkpoint is not a valid plan
  | "nothing_to_do"; // already complete

export interface RecoveryPlan {
  action: RecoveryAction;
  runnable: boolean; // true when runRecovery will execute steps
  message: string; // one plain-language sentence for the UI and the audit trail
  notes: string[]; // supporting detail: what was re-checked, what was kept
  workflow: Workflow | null; // steps reset from the resume point
  state: RunState | null; // the verified state to continue from
  resumeFrom: string | null; // id of the first step that will run
  keptSteps: string[]; // verified steps that were re-checked and will NOT be repeated
  rebuilt: boolean; // true if saved results failed the re-check and were recomputed
}

export interface PlanOptions {
  confirmed?: boolean; // the user explicitly approved a retry that is not automatic
  policy?: Policy; // tests only
}

const MAX_RECOMPUTE_ATTEMPTS = 3;

const OUTPUT_FIELD: Partial<Record<WorkflowStep["action"], keyof RunState>> = {
  groupByFailureReason: "groups",
  calculateFailureRate: "totals",
  generateReport: "report",
  exportReportCsv: "csv",
};

const FILTER_KEYS = Object.keys(DEFAULT_FILTERS) as (keyof Filters)[];
const sameFilters = (a: Filters, b: Filters) => FILTER_KEYS.every((k) => a[k] === b[k]);

/** Re-runs the filter steps only, to know what the filters SHOULD be after `upTo` verified steps. */
function expectedFilters(steps: WorkflowStep[], upTo: number, ctx: ExecContext): Filters {
  let st = initialRunState();
  for (let i = 0; i < upTo; i++) {
    const a = steps[i].action;
    if (a === "filterTransactions" || a === "setDateRange") st = executeAction(steps[i], st, ctx);
  }
  return st.filters;
}

/** Recomputes the first `upTo` steps from their saved inputs. Stops at the first step that does not verify. */
function replay(steps: WorkflowStep[], upTo: number, ctx: ExecContext): { state: RunState; reached: number } {
  let state = initialRunState();
  for (let i = 0; i < upTo; i++) {
    try {
      if (checkPrecondition(steps[i], state, ctx)) return { state, reached: i };
      const next = executeAction(steps[i], state, ctx);
      if (!verifyPostcondition(steps[i], state, next, ctx).passed) return { state, reached: i };
      state = next;
    } catch {
      return { state, reached: i };
    }
  }
  return { state, reached: upTo };
}

const emptyPlan = (action: RecoveryAction, message: string, notes: string[] = []): RecoveryPlan => ({
  action,
  runnable: false,
  message,
  notes,
  workflow: null,
  state: null,
  resumeFrom: null,
  keptSteps: [],
  rebuilt: false,
});

export function planRecovery(cp: Checkpoint, ctx: ExecContext, role: Role, opts: PlanOptions = {}): RecoveryPlan {
  const wf0 = cp.workflow;
  const notes: string[] = [];

  if (wf0.status === "completed") return emptyPlan("nothing_to_do", "This workflow already completed, so there is nothing to recover.");
  if (wf0.status === "blocked") return emptyPlan("unrecoverable", "This workflow was blocked by a permission rule. Recovery never overrides a block.");

  const check = validatePlan(wf0.steps);
  if (!check.ok) return emptyPlan("invalid", "The saved plan is no longer valid, so it will not be run.", check.issues);

  // ---- Re-check what was already verified (never trust the saved results blindly)
  const steps: WorkflowStep[] = wf0.steps.map((s) => ({ ...s }));
  let boundary = steps.findIndex((s) => s.status !== "verified");
  if (boundary === -1) boundary = steps.length;
  const originalBoundary = boundary;

  let state: RunState = { ...cp.state, filters: { ...cp.state.filters } };
  let bad = -1;
  let drift = false;
  try {
    for (let i = 0; i < boundary; i++) {
      if (!verifyPostcondition(steps[i], state, state, ctx).passed) {
        bad = i;
        break;
      }
    }
    if (bad === -1 && boundary > 0) {
      const saved = wf0.stateSnapshot?.visibleTransactionIds;
      if (saved) {
        const now = applyFilters(ctx.transactions, state.filters).map((t) => t.transactionId);
        drift = now.length !== saved.length || now.some((id, i) => id !== saved[i]);
      }
      if (!sameFilters(state.filters, expectedFilters(steps, boundary, ctx))) drift = true;
    }
  } catch {
    bad = bad === -1 ? 0 : bad; // a malformed saved result counts as "does not hold"
  }

  let rebuilt = false;
  if (bad !== -1 || drift) {
    // Saved results do not match the data: recompute from the saved inputs instead of trusting them.
    const upTo = bad !== -1 ? bad : boundary;
    const r = replay(steps, upTo, ctx);
    state = r.state;
    boundary = r.reached;
    rebuilt = true;
    notes.push(
      drift
        ? "The saved results no longer matched the data, so the earlier steps were recomputed from their saved inputs."
        : `The saved result of ${steps[bad].title} failed its re-check, so it and the steps after it will be recomputed.`
    );
  } else if (boundary > 0) {
    notes.push(`Re-checked ${boundary} verified step${boundary === 1 ? "" : "s"} against the data: all still hold, so they are not repeated.`);
  }

  // Everything from the boundary onwards is pending again and its saved output is discarded.
  for (let i = boundary; i < steps.length; i++) {
    steps[i] = { ...steps[i], status: steps[i].status === "failed" && i === boundary && !rebuilt ? "failed" : "pending", evidence: undefined };
    const field = OUTPUT_FIELD[steps[i].action];
    if (field) state = { ...state, [field]: null };
  }
  const keptSteps = steps.slice(0, boundary).map((s) => s.id);
  const resumeFrom = boundary < steps.length ? steps[boundary].id : null;
  const workflow: Workflow = {
    ...wf0,
    steps,
    status: "paused",
    lastVerifiedStep: boundary > 0 ? steps[boundary - 1].id : null,
  };

  if (boundary >= steps.length) {
    return {
      action: "nothing_to_do",
      runnable: false,
      message: "Every step was already verified, so the work is complete. Nothing needs to run again.",
      notes,
      workflow: { ...workflow, status: "completed" },
      state,
      resumeFrom: null,
      keptSteps,
      rebuilt,
    };
  }

  const step = steps[boundary];
  const spec = getActionSpec(step.action)!; // validatePlan guarantees it exists
  const base = { workflow, state, resumeFrom, keptSteps, rebuilt, notes };
  const savedIds = wf0.stateSnapshot?.visibleTransactionIds;
  if (boundary > 0 && !rebuilt && savedIds) notes.push(`The filtered view of ${savedIds.length} transaction${savedIds.length === 1 ? "" : "s"} is restored from the checkpoint.`);

  // ---- Is the current role still allowed to run everything that is left?
  for (let j = boundary; j < steps.length; j++) {
    const d = checkPermission(role, steps[j].action, opts.policy);
    if (!d.allowed) {
      return { ...base, action: "blocked", runnable: false, message: `Recovery stopped before running anything. ${d.reason}` };
    }
  }

  // ---- Should this step be retried automatically?
  const failedHere = originalBoundary === boundary && wf0.steps[boundary]?.status === "failed";
  const attempts = step.attempts ?? 0;
  const where = boundary === 0 ? "from the first step" : `from ${step.title}, using the saved results of ${boundary} verified step${boundary === 1 ? "" : "s"}`;

  if (failedHere) {
    if (step.failureKind === "precondition") {
      return {
        ...base,
        action: "unrecoverable",
        runnable: false,
        message: `Retrying cannot help: ${step.error ?? "the step's starting condition is not met"} Start a new goal with different filters.`,
      };
    }
    const retryLimit = spec.retryPolicy === "retry_once" ? 2 : spec.retryPolicy === "recompute" ? MAX_RECOMPUTE_ATTEMPTS : 0;
    const autoOk = (spec.retryPolicy === "retry_once" || spec.retryPolicy === "recompute") && attempts < retryLimit;
    if (!autoOk && !opts.confirmed) {
      const why =
        spec.retryPolicy === "retry_once"
          ? `${step.title} has already been retried once.`
          : spec.retryPolicy === "recompute"
            ? `${step.title} has failed ${attempts} times.`
            : `${step.title} is never retried automatically.`;
      return {
        ...base,
        action: "needs_confirmation",
        runnable: false,
        message: `${why} Check the error, then confirm if you want to try again ${where}.`,
      };
    }
    return { ...base, action: "retry", runnable: true, message: `Retry ${where}. Earlier verified steps are not repeated.` };
  }

  // Interrupted (page refreshed or closed mid-run): nothing failed, so continue.
  if ((spec.retryPolicy === "none" || spec.retryPolicy === "ask_user") && !opts.confirmed) {
    return {
      ...base,
      action: "needs_confirmation",
      runnable: false,
      message: `${step.title} should not be repeated without approval. Confirm to continue ${where}.`,
    };
  }
  return { ...base, action: "resume", runnable: true, message: `Continue ${where}. Earlier verified steps are not repeated.` };
}

export interface RecoveryRun {
  plan: RecoveryPlan;
  outcome: RunOutcome | null; // null when the plan was not runnable
}

/** Plans, records the decision, runs the remaining steps with the same guard/verify/audit as a normal run. */
export async function runRecovery(
  cp: Checkpoint,
  ctx: ExecContext,
  hooks: RunHooks,
  opts: PlanOptions & { role: Role }
): Promise<RecoveryRun> {
  const plan = planRecovery(cp, ctx, opts.role, opts);
  const wfId = cp.workflow.workflowId;
  const log = (e: Omit<AuditInput, "workflowId" | "action">) => hooks.onAudit?.({ workflowId: wfId, action: "recover", ...e });

  if (!plan.runnable) {
    const status = plan.action === "nothing_to_do" && plan.workflow ? "recovered" : plan.action === "blocked" || plan.action === "unrecoverable" ? "blocked" : "failed";
    log({
      status,
      permission: plan.action === "blocked" ? "blocked" : undefined,
      message: plan.message,
      recovery: plan.action,
    });
    const outcome: RunOutcome | null = plan.action === "nothing_to_do" && plan.workflow && plan.state ? { workflow: plan.workflow, state: plan.state } : null;
    return { plan, outcome };
  }

  const kept = plan.keptSteps.length;
  log({
    status: "started",
    message: `Recovery started. ${plan.message} ${kept} step${kept === 1 ? "" : "s"} kept, not repeated.${plan.rebuilt ? " Some saved results were recomputed." : ""}`,
    recovery: plan.action,
  });

  const outcome = await runWorkflow(plan.workflow!, plan.state!, ctx, {
    ...hooks,
    onAudit: (e) => {
      // The step that was retried or resumed finishing is the recovery itself.
      if (e.stepId === plan.resumeFrom && e.status === "completed") {
        hooks.onAudit?.({ ...e, status: "recovered", recovery: plan.action === "retry" ? "retry_succeeded" : "resumed" });
      } else hooks.onAudit?.(e);
    },
  });

  if (outcome.workflow.status === "completed") {
    log({ status: "recovered", message: `Workflow recovered and completed. ${outcome.workflow.steps.length} steps are verified.`, recovery: "completed" });
  } else if (outcome.workflow.status === "failed") {
    log({ status: "failed", message: "Recovery did not finish: the step failed again. Verified work was kept.", recovery: "retry_failed" });
  }
  return { plan, outcome };
}
