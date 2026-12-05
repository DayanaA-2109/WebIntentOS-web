import type { Checkpoint } from "@/lib/checkpointStore";
import type { RecoveryPlan } from "@/lib/recovery";
import type { AuditEvent, Role, StepStatus, Workflow } from "@/types/workflow";
import Panel from "./Panel";

/** Everything the recovery UI needs, bundled so it can be passed through the views as one prop. */
export interface RecoveryUi {
  checkpoint: Checkpoint | null;
  plan: RecoveryPlan | null; // what recovery WOULD do right now (computed, nothing has run)
  simArmed: boolean;
  notice: string | null;
  onToggleSim: (armed: boolean) => void;
  onRecover: (confirmed: boolean) => void;
  onDiscard: () => void;
}

interface RecoveryPanelProps {
  ui: RecoveryUi;
  workflow: Workflow | null;
  role: Role;
  running: boolean;
  audit: AuditEvent[];
  compact?: boolean; // Overview: hide the history list
}

const STEP_LABEL: Record<StepStatus, { text: string; cls: string }> = {
  verified: { text: "VERIFIED", cls: "text-[var(--ok)]" },
  failed: { text: "FAILED", cls: "text-[var(--bad)]" },
  blocked: { text: "BLOCKED", cls: "text-[var(--bad)]" },
  running: { text: "RUNNING", cls: "text-[var(--accent)]" },
  pending: { text: "WAITING", cls: "text-[var(--muted)]" },
  skipped: { text: "SKIPPED", cls: "text-[var(--muted)]" },
};

const ACTION_TITLE: Record<RecoveryPlan["action"], string> = {
  retry: "Safe to retry",
  resume: "Safe to continue",
  needs_confirmation: "Needs your approval",
  unrecoverable: "A retry cannot help",
  blocked: "Blocked by permissions",
  invalid: "Checkpoint not valid",
  nothing_to_do: "Nothing to recover",
};

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

export default function RecoveryPanel({ ui, workflow, role, running, audit, compact = false }: RecoveryPanelProps) {
  const { checkpoint: cp, plan } = ui;
  const history = audit.filter((e) => e.action === "recover" || e.status === "recovered").slice(-6).reverse();
  const canSimulate = role === "Admin";
  const showCheckpoint = !!cp && !!workflow && cp.workflow.workflowId === workflow.workflowId;
  const steps = showCheckpoint ? cp!.workflow.steps : (workflow?.steps ?? []);
  const verified = steps.filter((s) => s.status === "verified").length;

  return (
    <Panel title="Recovery Brain" hint={showCheckpoint ? `Checkpoint at ${cp!.workflow.lastVerifiedStep ?? "start"}` : "Checkpoints save after every verified step"}>
      {/* Developer simulation */}
      <div className="rounded-lg border border-dashed border-[var(--warn)] bg-[var(--warn-soft)] p-3">
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            checked={ui.simArmed}
            disabled={running}
            onChange={(e) => ui.onToggleSim(e.target.checked)}
            className="mt-1 h-4 w-4 shrink-0 accent-[var(--warn)]"
          />
          <span className="text-sm">
            <span className="font-semibold text-[var(--warn)]">Simulate failure on next analysis step</span>
            <span className="ml-2 rounded-full bg-[var(--surface)] px-2 py-0.5 text-xs font-semibold text-[var(--warn)]">SIMULATION</span>
            <span className="mt-1 block text-xs text-[var(--text)]">
              Makes the “Group failures by reason” step throw one controlled error. It is not a real outage.
              {" "}
              {canSimulate ? "Needs settings:manage (you are Admin)." : "Needs settings:manage: Admin only. Trying it as Analyst is blocked and recorded."}
            </span>
          </span>
        </label>
        {ui.simArmed && (
          <p role="status" className="mt-2 text-xs font-medium text-[var(--warn)]">
            Armed. The next “Group failures by reason” step will fail once, then the toggle switches off.
          </p>
        )}
      </div>

      {ui.notice && (
        <p role="status" className="mt-3 rounded-lg bg-[var(--paper)] p-3 text-sm">
          {ui.notice}
        </p>
      )}

      {/* Recovery display */}
      {showCheckpoint && plan ? (
        <div className="mt-4">
          <p className="text-xs text-[var(--muted)]">
            Saved {time(cp!.savedAt)} · {verified} of {steps.length} steps verified · this browser only
          </p>
          <ol className="mt-3 space-y-1.5">
            {steps.map((s, i) => {
              const label = STEP_LABEL[s.status];
              return (
                <li key={s.id} className="text-sm">
                  <span className="text-[var(--muted)]">Step {i + 1}</span> {s.title}{" "}
                  <span className={`text-xs font-bold ${label.cls}`}>{label.text}</span>
                  {s.status === "failed" && s.error && <span className="block pl-1 text-xs text-[var(--bad)]">{s.error}</span>}
                  {(s.attempts ?? 0) > 1 && <span className="block pl-1 text-xs text-[var(--muted)]">Attempt {s.attempts}</span>}
                </li>
              );
            })}
          </ol>

          <div className="mt-4 rounded-lg border border-[var(--line)] p-3">
            <p className="text-sm font-semibold">{ACTION_TITLE[plan.action]}</p>
            <p className="mt-1 text-sm">{plan.message}</p>
            {plan.notes.length > 0 && (
              <ul className="mt-2 list-disc pl-5 text-xs text-[var(--muted)]">
                {plan.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            )}
          </div>

          <div className="mt-4 flex flex-wrap gap-3">
            {plan.runnable && (
              <button
                type="button"
                disabled={running}
                onClick={() => ui.onRecover(false)}
                className="rounded-lg bg-[var(--warn)] px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                {running ? "Recovering…" : "Recover workflow"}
              </button>
            )}
            {plan.action === "needs_confirmation" && (
              <button
                type="button"
                disabled={running}
                onClick={() => ui.onRecover(true)}
                className="rounded-lg bg-[var(--warn)] px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                Confirm and retry
              </button>
            )}
            <button
              type="button"
              disabled={running}
              onClick={ui.onDiscard}
              className="rounded-lg border border-[var(--line)] px-4 py-2 text-sm font-semibold hover:border-[var(--bad)] hover:text-[var(--bad)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              Discard checkpoint
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-4 text-sm text-[var(--muted)]">
          No failure to recover from. If a step fails, work that was already verified is kept and this panel
          offers to continue from the last verified step.
        </p>
      )}

      {!compact && (
        <div className="mt-5 border-t border-[var(--line)] pt-4">
          <h3 className="text-sm font-semibold">Recovery history</h3>
          {history.length === 0 ? (
            <p className="mt-1 text-sm text-[var(--muted)]">No recoveries yet.</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {history.map((e) => (
                <li key={e.id} className="text-sm">
                  <time dateTime={e.timestamp} className="text-xs text-[var(--muted)]">{time(e.timestamp)}</time>{" "}
                  <span className="text-xs font-semibold capitalize">{e.status}</span>
                  {e.recovery && <span className="text-xs text-[var(--muted)]"> · {e.recovery}</span>}
                  <span className="block">{e.message}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Panel>
  );
}
