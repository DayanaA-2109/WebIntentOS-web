import { PERMISSION_LABELS, ROLE_PERMISSIONS, checkPermission } from "@/lib/permissions";
import { getActionSpec } from "@/lib/actionRegistry";
import type { PermissionDecision, Role, Workflow } from "@/types/workflow";
import Panel from "./Panel";

interface PermissionPanelProps {
  role: Role;
  workflow: Workflow | null;
  decisions: PermissionDecision[]; // decisions recorded while running
  compact?: boolean; // Overview: hide the role table
}

type Row = {
  stepId: string;
  title: string;
  action: string;
  permission: string;
  state: "allowed" | "blocked" | "preview-allowed" | "preview-blocked" | "not-reached";
  reason: string;
  role: Role;
};

const BADGE: Record<Row["state"], { label: string; cls: string }> = {
  allowed: { label: "Allowed", cls: "bg-[var(--ok-soft)] text-[var(--ok)]" },
  blocked: { label: "Blocked", cls: "bg-[var(--bad-soft)] text-[var(--bad)]" },
  "preview-allowed": { label: "Would be allowed", cls: "bg-[var(--accent-soft)] text-[var(--accent)]" },
  "preview-blocked": { label: "Would be blocked", cls: "bg-[var(--warn-soft)] text-[var(--warn)]" },
  "not-reached": { label: "Not reached", cls: "bg-[var(--paper)] text-[var(--muted)]" },
};

function buildRows(role: Role, workflow: Workflow, decisions: PermissionDecision[]): Row[] {
  const mine = decisions.filter((d) => d.workflowId === workflow.workflowId);
  return workflow.steps.map((step) => {
    const recorded = mine.find((d) => d.stepId === step.id);
    const base = { stepId: step.id, title: step.title, action: step.action, permission: step.requiresPermission };
    if (recorded) {
      return {
        ...base,
        permission: recorded.permission ?? step.requiresPermission,
        state: recorded.allowed ? "allowed" : "blocked",
        reason: recorded.reason,
        role: recorded.role,
      };
    }
    if (step.status === "verified") {
      return { ...base, state: "allowed", reason: "Allowed and verified in an earlier run. It is not repeated on recovery.", role };
    }
    if (workflow.status === "planned") {
      const d = checkPermission(role, step.action);
      return { ...base, state: d.allowed ? "preview-allowed" : "preview-blocked", reason: d.reason, role };
    }
    return { ...base, state: "not-reached", reason: "The workflow stopped before this step, so no decision was needed.", role };
  });
}

const MATRIX_ROLES: Role[] = ["Analyst", "Admin"];
const MATRIX_PERMISSIONS = Object.keys(PERMISSION_LABELS) as (keyof typeof PERMISSION_LABELS)[];

export default function PermissionPanel({ role, workflow, decisions, compact = false }: PermissionPanelProps) {
  const rows = workflow ? buildRows(role, workflow, decisions) : [];
  const preview = workflow?.status === "planned";
  const blockedCount = rows.filter((r) => r.state === "blocked").length;

  return (
    <Panel
      title="Permission decisions"
      hint={workflow ? (preview ? `Preview for ${role}` : `${rows.filter((r) => r.state === "allowed" || r.state === "blocked").length} checked`) : `Signed in as ${role}`}
    >
      {!workflow && (
        <p className="text-sm text-[var(--muted)]">
          Create a plan and each step will be checked against the {role} role here. The check runs again
          right before the step executes.
        </p>
      )}

      {workflow && (
        <>
          {preview && (
            <p className="mb-3 text-xs text-[var(--muted)]">
              This is a preview. The real check happens immediately before each step runs, using whichever
              role is signed in at that moment.
            </p>
          )}
          {blockedCount > 0 && (
            <p className="mb-3 rounded-lg bg-[var(--bad-soft)] p-3 text-sm text-[var(--bad)]" role="status">
              Blocked. No transaction data was changed, and the attempt was recorded in the audit trail.
            </p>
          )}
          <ul className="space-y-3">
            {rows.map((r) => {
              const badge = BADGE[r.state];
              const restricted = getActionSpec(r.action)?.restricted;
              return (
                <li key={r.stepId} className="rounded-lg border border-[var(--line)] p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${badge.cls}`}>{badge.label}</span>
                    <span className="text-sm font-medium">{r.title}</span>
                    {restricted && (
                      <span className="rounded-full bg-[var(--bad-soft)] px-2 py-0.5 text-xs font-medium text-[var(--bad)]">
                        Restricted
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    Needs <span className="font-medium text-[var(--text)]">{r.permission}</span> · {r.role} role
                  </p>
                  <p className="mt-1 text-sm">{r.reason}</p>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {!compact && (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer text-xs font-medium text-[var(--accent)]">What each role can do</summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[320px] text-left text-xs">
              <thead>
                <tr className="text-[var(--muted)]">
                  <th scope="col" className="py-1.5 pr-3 font-medium">Permission</th>
                  {MATRIX_ROLES.map((r) => (
                    <th key={r} scope="col" className="px-3 py-1.5 font-medium">{r}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {MATRIX_PERMISSIONS.map((p) => (
                  <tr key={p} className="border-t border-[var(--line)]">
                    <th scope="row" className="py-1.5 pr-3 font-normal">
                      <span className="font-medium">{p}</span>
                      <span className="block text-[var(--muted)]">{PERMISSION_LABELS[p]}</span>
                    </th>
                    {MATRIX_ROLES.map((r) => {
                      const yes = ROLE_PERMISSIONS[r].includes(p);
                      return (
                        <td key={r} className={`px-3 py-1.5 font-semibold ${yes ? "text-[var(--ok)]" : "text-[var(--bad)]"}`}>
                          {yes ? "Yes" : "No"}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-[var(--muted)]">
            Anything not listed is denied. This is a demo check in the browser; a real system enforces it on the server.
          </p>
        </details>
      )}
    </Panel>
  );
}
