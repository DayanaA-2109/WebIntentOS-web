import type { Checkpoint } from "@/lib/checkpointStore";
import type { RecoveryPlan } from "@/lib/recovery";

interface ResumeBannerProps {
  checkpoint: Checkpoint;
  plan: RecoveryPlan | null;
  running: boolean;
  onOpenPanel: () => void;
  onResume: () => void;
  onDiscard: () => void;
}

/** Shown after a refresh when an unfinished workflow was found in this browser. */
export default function ResumeBanner({ checkpoint, plan, running, onOpenPanel, onResume, onDiscard }: ResumeBannerProps) {
  const steps = checkpoint.workflow.steps;
  const verified = steps.filter((s) => s.status === "verified").length;
  return (
    <div role="region" aria-label="Unfinished workflow" className="border-b border-[var(--warn)] bg-[var(--warn-soft)] px-4 py-3 sm:px-8">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="min-w-0 flex-1 text-sm">
          <span className="font-semibold text-[var(--warn)]">Unfinished workflow found.</span>{" "}
          “{checkpoint.workflow.intentText.length > 90 ? checkpoint.workflow.intentText.slice(0, 90) + "…" : checkpoint.workflow.intentText}”
          {" "}stopped after {verified} of {steps.length} steps. Your verified work was kept.
          {plan && !plan.runnable && <span className="mt-1 block text-[var(--muted)]">{plan.message}</span>}
        </p>
        <div className="flex gap-2">
          {plan?.runnable ? (
            <button
              type="button"
              disabled={running}
              onClick={onResume}
              className="rounded-lg bg-[var(--warn)] px-4 py-1.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              Resume workflow
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenPanel}
              className="rounded-lg bg-[var(--warn)] px-4 py-1.5 text-sm font-semibold text-white"
            >
              Open recovery panel
            </button>
          )}
          <button
            type="button"
            disabled={running}
            onClick={onDiscard}
            className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-4 py-1.5 text-sm font-semibold hover:border-[var(--bad)] hover:text-[var(--bad)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Discard
          </button>
        </div>
      </div>
    </div>
  );
}
