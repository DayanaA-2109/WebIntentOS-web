import type { Permission, PermissionDecision, Role, WorkflowStep, Workflow } from "@/types/workflow";
import { getActionSpec } from "./actionRegistry";

/**
 * Phase 6: the Permission and Trust Engine.
 *
 * Rules, in order:
 *   1. Unknown action                -> denied (deny by default)
 *   2. Role lacks the permission     -> denied
 *   3. Otherwise                     -> allowed
 * Restricted actions (deleting) are listed in no role, so every role is denied.
 *
 * This is a demo-level, frontend-only check. A real system must enforce the same
 * rules on the server, because anything in the browser can be bypassed.
 */

export type Policy = Record<Role, Permission[]>;

export const ROLE_PERMISSIONS: Policy = {
  Analyst: ["transactions:read", "analytics:read", "reports:create", "reports:export"],
  // Admin = everything an Analyst can do, plus the demo-only settings permission.
  // Nobody holds transactions:delete in this MVP.
  Admin: ["transactions:read", "analytics:read", "reports:create", "reports:export", "settings:manage"],
};

export const PERMISSION_LABELS: Record<Permission, string> = {
  "transactions:read": "Read and filter transactions",
  "analytics:read": "Run analytics",
  "reports:create": "Create reports",
  "reports:export": "Export reports",
  "transactions:delete": "Delete transactions",
  "settings:manage": "Manage demo settings",
};

export const ALL_PERMISSIONS = Object.keys(PERMISSION_LABELS) as Permission[];

export interface Decision {
  allowed: boolean;
  reason: string; // plain-language explanation, safe to show to the user
  permission: Permission | null; // the permission that was checked, null for unknown actions
}

export function roleHas(role: Role, permission: Permission, policy: Policy = ROLE_PERMISSIONS): boolean {
  return (policy[role] ?? []).includes(permission);
}

/** Is any role at all allowed this permission? Used to explain "blocked for everyone". */
function anyRoleHas(permission: Permission, policy: Policy): boolean {
  return (Object.keys(policy) as Role[]).some((r) => roleHas(r, permission, policy));
}

/** Checks a permission directly, for things that are not workflow actions (e.g. clearing the audit trail). */
export function checkPermissionFor(role: Role, permission: Permission, policy: Policy = ROLE_PERMISSIONS): Decision {
  if (roleHas(role, permission, policy)) {
    return { allowed: true, permission, reason: `${role} has ${permission}.` };
  }
  const holders = (Object.keys(policy) as Role[]).filter((r) => roleHas(r, permission, policy));
  const hint = holders.length ? ` Only ${holders.join(" and ")} can do this.` : " No role has this permission in the MVP.";
  return { allowed: false, permission, reason: `${role} does not have ${permission}.${hint}` };
}

/** Checks whether a role may run a named action. Unknown names are denied. */
export function checkPermission(role: Role, action: string, policy: Policy = ROLE_PERMISSIONS): Decision {
  const spec = getActionSpec(action);
  if (!spec) {
    return {
      allowed: false,
      permission: null,
      reason: `"${action}" is not a registered action. Unknown actions are denied by default.`,
    };
  }
  const base = checkPermissionFor(role, spec.permission, policy);
  if (base.allowed) {
    return { ...base, reason: `${role} has ${spec.permission}, which "${spec.label}" needs.` };
  }
  if (spec.restricted && !anyRoleHas(spec.permission, policy)) {
    return {
      allowed: false,
      permission: spec.permission,
      reason: `${role} does not have ${spec.permission}. "${spec.label}" is switched off for every role in this MVP, so nothing was changed.`,
    };
  }
  return { ...base, reason: `${base.reason} "${spec.label}" needs it, so nothing was changed.` };
}

/**
 * Builds the guard the workflow engine calls right before every step.
 * `getRole` is read each time, so a role change in the middle of a run takes effect on the next step.
 * `onDecision` lets the UI and the tests see every decision, allowed or blocked.
 */
export function createGuard(
  getRole: () => Role,
  onDecision?: (d: PermissionDecision) => void,
  policy: Policy = ROLE_PERMISSIONS,
  now: () => string = () => new Date().toISOString()
) {
  return (step: WorkflowStep, workflow: Workflow): { allowed: boolean; reason?: string } => {
    const role = getRole();
    const decision = checkPermission(role, step.action, policy);
    onDecision?.({
      workflowId: workflow.workflowId,
      stepId: step.id,
      action: step.action,
      permission: decision.permission,
      role,
      allowed: decision.allowed,
      reason: decision.reason,
      at: now(),
    });
    return { allowed: decision.allowed, reason: decision.reason };
  };
}

/** Keeps the latest decision for each step of one workflow; a re-check replaces the old one. */
export function upsertDecision(list: PermissionDecision[], d: PermissionDecision): PermissionDecision[] {
  return [...list.filter((x) => !(x.workflowId === d.workflowId && x.stepId === d.stepId)), d];
}
