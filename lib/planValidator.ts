import type { WorkflowStep } from "@/types/workflow";
import { getActionSpec } from "./actionRegistry";

export interface PlanCheck {
  ok: boolean;
  issues: string[]; // problems that make the plan unusable
  restricted: string[]; // step ids whose action is restricted (they will be blocked, not run)
}

const MAX_STEPS = 10;

/** Checks a plan against the registry before anything is shown as runnable. */
export function validatePlan(steps: WorkflowStep[]): PlanCheck {
  const issues: string[] = [];
  const restricted: string[] = [];

  if (steps.length === 0) issues.push("The plan has no steps.");
  if (steps.length > MAX_STEPS) issues.push(`The plan has more than ${MAX_STEPS} steps.`);

  const seen = new Set<string>();
  steps.forEach((step, index) => {
    const expectedId = `step-${String(index + 1).padStart(2, "0")}`;
    if (step.id !== expectedId) issues.push(`${step.id}: expected id ${expectedId}.`);
    if (seen.has(step.id)) issues.push(`${step.id}: duplicate step id.`);
    seen.add(step.id);

    const spec = getActionSpec(step.action);
    if (!spec) {
      issues.push(`${step.id}: "${step.action}" is not a registered action.`);
      return;
    }
    if (step.requiresPermission !== spec.permission) {
      issues.push(`${step.id}: permission should be ${spec.permission}, not ${step.requiresPermission}.`);
    }
    const inputError = spec.validateInput(step.input);
    if (inputError) issues.push(`${step.id}: ${inputError}.`);
    if (spec.restricted) restricted.push(step.id);
  });

  return { ok: issues.length === 0, issues, restricted };
}
