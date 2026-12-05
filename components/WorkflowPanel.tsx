import { getActionSpec } from "@/lib/actionRegistry";
import type { RetryPolicy, StepStatus, Workflow } from "@/types/workflow";
import Panel from "./Panel";

const STATUS_STYLE: Record<StepStatus, { label: string; dot: string; text: string }> = {
  pending: { label: "Pending", dot: "border-[var(--line)] bg-[var(--surface)]", text: "text-[var(--muted)]" },
  running: { label: "Running", dot: "animate-pulse border-[var(--accent)] bg-[var(--accent-soft)]", text: "text-[var(--accent)]" },
  verified: { label: "Verified", dot: "border-[var(--ok)] bg-[var(--ok)]", text: "text-[var(--ok)]" },
  failed: { label: "Failed", dot: "border-[var(--bad)] bg-[var(--bad)]", text: "text-[var(--bad)]" },
  blocked: { label: "Blocked", dot: "border-[var(--bad)] bg-[var(--bad)]", text: "text-[var(--bad)]" },
  skipped: { label: "Skipped", dot: "border-[var(--line)] bg-[var(--paper)]", text: "text-[var(--muted)]" },
};

const RETRY_TEXT: Record<RetryPolicy, string> = {
  retry_once: "Retry once, then stop and ask",
  recompute: "Recompute from saved inputs",
  ask_user: "Ask the user before retrying",
  none: "Never retried automatically",
};

const STAGES = [
  { name: "Plan", text: "Your goal becomes ordered steps you can review." },
  { name: "Permissions", text: "Each step is checked against your role before it runs." },
  { name: "Run and verify", text: "Steps change the dashboard, then prove their result." },
  { name: "Recover", text: "If a step fails, work resumes from the last verified step." },
];

interface WorkflowPanelProps {
  workflow: Workflow | null;
  issues: string[];
  hasGoal: boolean; // true once the user has submitted a goal
  running: boolean;
  statusMessage: string; // live status line while running
  onRun: () => void;
  onOpenReport: () => void;
  hasReport: boolean;
}

export default function WorkflowPanel({
  workflow,
  issues,
  hasGoal,
  running,
  statusMessage,
  onRun,
  onOpenReport,
  hasReport,
}: WorkflowPanelProps) {
  if (!workflow) {
    return (
      <Panel title="Workflow" hint={hasGoal ? "No plan created" : "No workflow yet"}>
        {issues.length > 0 ? (
          <div className="rounded-lg bg-[var(--bad-soft)] p-3 text-sm text-[var(--bad)]">
            <p className="font-medium">The plan was rejected and will not run.</p>
            <ul className="mt-1 list-disc pl-5">
              {issues.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          </div>
        ) : hasGoal ? (
          <p className="text-sm text-[var(--muted)]">
            There is nothing to plan yet because the goal was not understood. Rephrase it above.
          </p>
        ) : (
          <>
            <p className="mb-4 text-sm text-[var(--muted)]">
              Type a goal above. The plan appears here before anything runs.
            </p>
            <ul className="space-y-4">
              {STAGES.map((s) => (
                <li key={s.name} className="border-l-2 border-[var(--line)] pl-4">
                  <p className="text-sm font-medium">{s.name}</p>
                  <p className="text-sm text-[var(--muted)]">{s.text}</p>
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>
    );
  }

  const total = workflow.steps.length;
  const verified = workflow.steps.filter((s) => s.status === "verified").length;
  const restricted = workflow.steps.some((s) => getActionSpec(s.action)?.restricted);
  const failedStep = workflow.steps.find((s) => s.status === "failed");
  const blockedStep = workflow.steps.find((s) => s.status === "blocked");
  const hasReportStep = workflow.steps.some((s) => s.action === "generateReport");

  return (
    <Panel title="Workflow plan" hint={`${total} step${total === 1 ? "" : "s"} · ${workflow.workflowId}`}>
      {/* Progress */}
      <div className="mb-5">
        <div className="flex items-baseline justify-between text-xs text-[var(--muted)]">
          <span>{verified} of {total} steps verified</span>
          {running && <span aria-live="polite">{statusMessage}</span>}
        </div>
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={verified}
          aria-label="Verified steps"
          className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[var(--paper)]"
        >
          <div
            className={`h-full rounded-full transition-[width] ${
              blockedStep || failedStep ? "bg-[var(--bad)]" : "bg-[var(--ok)]"
            }`}
            style={{ width: `${(verified / total) * 100}%` }}
          />
        </div>
      </div>

      <ol>
        {workflow.steps.map((step, i) => {
          const spec = getActionSpec(step.action);
          const style = STATUS_STYLE[step.status];
          const last = i === total - 1;
          return (
            <li key={step.id} className="relative flex gap-3 pb-5 last:pb-0">
              {!last && <span aria-hidden="true" className="absolute left-[9px] top-5 h-full w-px bg-[var(--line)]" />}
              <span aria-hidden="true" className={`relative mt-0.5 h-5 w-5 shrink-0 rounded-full border-2 ${style.dot}`} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="text-sm font-medium">{step.title}</p>
                  <span className={`text-xs font-medium ${style.text}`}>{style.label}</span>
                  {spec?.restricted && (
                    <span className="rounded-full bg-[var(--bad-soft)] px-2 py-0.5 text-xs font-medium text-[var(--bad)]">
                      Restricted
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-sm text-[var(--muted)]">{step.why}</p>

                {step.evidence && (
                  <p className="mt-1 text-sm text-[var(--ok)]">Result: {step.evidence}</p>
                )}
                {step.error && <p className="mt-1 text-sm text-[var(--bad)]">{step.error}</p>}

                <details className="mt-1.5 text-sm">
                  <summary className="cursor-pointer text-xs font-medium text-[var(--accent)]">
                    Checks and details
                  </summary>
                  <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                    <dt className="text-[var(--muted)]">Action</dt>
                    <dd className="font-medium">{step.action}</dd>
                    <dt className="text-[var(--muted)]">Permission</dt>
                    <dd className="font-medium">{step.requiresPermission}</dd>
                    <dt className="text-[var(--muted)]">Before</dt>
                    <dd>{step.precondition}</dd>
                    <dt className="text-[var(--muted)]">Expected result</dt>
                    <dd>{step.postcondition}</dd>
                    <dt className="text-[var(--muted)]">If it fails</dt>
                    <dd>{RETRY_TEXT[step.retryPolicy]}</dd>
                    <dt className="text-[var(--muted)]">Input</dt>
                    <dd className="break-all font-medium">{JSON.stringify(step.input)}</dd>
                  </dl>
                </details>
              </div>
            </li>
          );
        })}
      </ol>

      <div className="mt-5 space-y-3 border-t border-[var(--line)] pt-4">
        {workflow.status === "planned" && restricted && (
          <p className="rounded-lg bg-[var(--warn-soft)] p-3 text-sm text-[var(--warn)]">
            This plan contains a restricted action. Running it will be blocked and nothing will change.
          </p>
        )}
        {workflow.status === "completed" && (
          <p className="rounded-lg bg-[var(--ok-soft)] p-3 text-sm text-[var(--ok)]">
            Workflow completed. All {total} steps were verified against the data.
          </p>
        )}
        {workflow.status === "blocked" && (
          <p className="rounded-lg bg-[var(--bad-soft)] p-3 text-sm text-[var(--bad)]">
            Blocked. No transaction data was changed.
          </p>
        )}
        {workflow.status === "failed" && (
          <p className="rounded-lg bg-[var(--bad-soft)] p-3 text-sm text-[var(--bad)]">
            The workflow stopped safely. {verified} verified step{verified === 1 ? "" : "s"} were kept and a
            checkpoint was saved. Use the Recovery Brain panel to continue from the last verified step.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onRun}
            disabled={running}
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
          >
            {running
              ? "Running…"
              : workflow.status === "planned"
                ? "Run workflow"
                : workflow.status === "failed" || workflow.status === "paused"
                  ? "Start over"
                  : "Run again"}
          </button>
          {workflow.status === "completed" && hasReportStep && hasReport && (
            <button
              type="button"
              onClick={onOpenReport}
              className="rounded-lg border border-[var(--line)] px-4 py-2 text-sm font-semibold hover:border-[var(--accent)] hover:text-[var(--accent)]"
            >
              Open report
            </button>
          )}
          {workflow.status === "planned" && !restricted && (
            <p className="text-xs text-[var(--muted)]">Running starts from an unfiltered table.</p>
          )}
        </div>
      </div>
    </Panel>
  );
}
