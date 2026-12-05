import type { AuditInput, RunState, Workflow, WorkflowStep } from "@/types/workflow";
import { getActionSpec } from "./actionRegistry";
import { applyFilters } from "./analytics";
import { StepError, checkPrecondition, executeAction, verifyPostcondition, type ExecContext } from "./actions";

export interface RunUpdate {
  workflow: Workflow;
  state: RunState;
  message: string; // short live status line
}

export interface RunHooks {
  /** Called after every change so the UI can redraw. */
  onUpdate: (update: RunUpdate) => void;
  /** Pause between steps so people can watch the dashboard change. Use 0 in tests. */
  delayMs?: number;
  /** Phase 6: role-based permission check, called right before each action (even if the planner checked). */
  guard?: (step: WorkflowStep, workflow: Workflow) => { allowed: boolean; reason?: string };
  /** Phase 6: receives one audit event for every started, completed, failed and blocked step. */
  onAudit?: (event: AuditInput) => void;
  /** Phase 7: the failure simulation throws from here. */
  beforeExecute?: (step: WorkflowStep, workflow: Workflow) => void;
  /** Phase 7: save a checkpoint here. Called only after a step is verified. */
  onStepVerified?: (workflow: Workflow, state: RunState) => void;
}

export interface RunOutcome {
  workflow: Workflow;
  state: RunState;
}

const sleep = (ms: number) => (ms > 0 ? new Promise<void>((r) => setTimeout(r, ms)) : Promise.resolve());

function patch(wf: Workflow, id: string, step: Partial<WorkflowStep>, workflow: Partial<Workflow> = {}): Workflow {
  return {
    ...wf,
    ...workflow,
    updatedAt: new Date().toISOString(),
    steps: wf.steps.map((s) => (s.id === id ? { ...s, ...step } : s)),
  };
}

/**
 * Runs a plan step by step: gate -> precondition -> execute -> verify -> mark verified.
 * Steps that are already verified are skipped, which is what lets Phase 7 resume a workflow.
 * On any problem the run stops safely and keeps everything that was already verified.
 */
export async function runWorkflow(
  workflow: Workflow,
  initialState: RunState,
  ctx: ExecContext,
  hooks: RunHooks
): Promise<RunOutcome> {
  const delay = hooks.delayMs ?? 0;
  let wf: Workflow = { ...workflow, status: "running", updatedAt: new Date().toISOString() };
  let state = initialState;
  const emit = (message: string) => hooks.onUpdate({ workflow: wf, state, message });
  const audit = (step: WorkflowStep, event: Pick<AuditInput, "status" | "message" | "permission">) =>
    hooks.onAudit?.({ workflowId: wf.workflowId, stepId: step.id, action: step.action, ...event });

  emit("Starting workflow");

  for (const planned of workflow.steps) {
    const step = wf.steps.find((s) => s.id === planned.id)!;
    if (step.status === "verified") continue;

    wf = patch(wf, step.id, { status: "running", error: undefined, evidence: undefined, failureKind: undefined });
    emit(`${step.title}…`);
    await sleep(delay);

    // 1. Gate: deny by default. The guard runs first so every step, even an unknown or
    //    restricted one, gets a recorded permission decision with a reason.
    const spec = getActionSpec(step.action);
    const decision = hooks.guard?.(step, wf);
    let blocked: string | null = null;
    if (decision && !decision.allowed) blocked = decision.reason ?? "Permission denied.";
    else if (!spec) blocked = `"${step.action}" is not a registered action.`;
    else if (spec.restricted) blocked = `${spec.label} is a restricted action and is not allowed.`;
    if (blocked) {
      wf = patch(wf, step.id, { status: "blocked", error: blocked }, { status: "blocked" });
      emit(`Blocked: ${blocked}`);
      audit(step, { status: "blocked", permission: "blocked", message: blocked });
      return { workflow: wf, state };
    }

    // 2. Precondition: a missing input is a clean stop, not a crash.
    const pre = checkPrecondition(step, state, ctx);
    if (pre) {
      wf = patch(wf, step.id, { status: "failed", error: pre, failureKind: "precondition" }, { status: "failed" });
      emit(`Stopped at "${step.title}": ${pre}`);
      audit(step, { status: "failed", permission: "allowed", message: pre });
      return { workflow: wf, state };
    }

    // 3. Execute and 4. verify. The new state is only kept if verification passes.
    wf = patch(wf, step.id, { attempts: (step.attempts ?? 0) + 1 });
    audit(step, {
      status: "started",
      permission: "allowed",
      message: `Started: ${step.title}${(step.attempts ?? 0) > 0 ? ` (attempt ${(step.attempts ?? 0) + 1})` : ""}`,
    });
    try {
      hooks.beforeExecute?.(step, wf);
      const next = executeAction(step, state, ctx);
      const check = verifyPostcondition(step, state, next, ctx);
      if (!check.passed) throw new StepError("verification", `Verification failed: ${check.evidence}`);

      state = next;
      wf = patch(
        wf,
        step.id,
        { status: "verified", evidence: check.evidence },
        {
          lastVerifiedStep: step.id,
          stateSnapshot: {
            activeFilters: { ...state.filters },
            visibleTransactionIds: applyFilters(ctx.transactions, state.filters).map((t) => t.transactionId),
          },
        }
      );
      emit(`Verified: ${step.title}`);
      audit(step, { status: "completed", permission: "allowed", message: `${step.title}. ${check.evidence}` });
      hooks.onStepVerified?.(wf, state);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Unknown error";
      const isBlocked = e instanceof StepError && e.kind === "blocked";
      wf = patch(
        wf,
        step.id,
        {
          status: isBlocked ? "blocked" : "failed",
          error: message,
          failureKind: isBlocked ? undefined : e instanceof StepError && e.kind !== "blocked" ? e.kind : "execution",
        },
        { status: isBlocked ? "blocked" : "failed" }
      );
      emit(isBlocked ? `Blocked: ${message}` : `Failed at "${step.title}": ${message}`);
      audit(step, {
        status: isBlocked ? "blocked" : "failed",
        permission: isBlocked ? "blocked" : "allowed",
        message,
      });
      return { workflow: wf, state };
    }
  }

  wf = { ...wf, status: "completed", updatedAt: new Date().toISOString() };
  emit(`Workflow completed: ${wf.steps.length} steps verified`);
  return { workflow: wf, state };
}
