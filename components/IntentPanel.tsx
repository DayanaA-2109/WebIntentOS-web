import type { ParsedIntent } from "@/types/workflow";
import Panel from "./Panel";

interface IntentPanelProps {
  parsed: ParsedIntent | null;
  busy: boolean;
}

const LABELS: Record<ParsedIntent["intent"]["type"], string> = {
  investigate_failed_transactions: "Investigate failed payments",
  delete_transactions: "Delete transactions",
  unsupported: "Goal not understood",
};

export default function IntentPanel({ parsed, busy }: IntentPanelProps) {
  const hint = busy
    ? "Reading your goal"
    : parsed
      ? parsed.source === "gemini"
        ? "Gemini, validated"
        : "Rules parser"
      : "Waiting for a goal";

  return (
    <Panel title="Understood intent" hint={hint}>
      {busy && <p className="text-sm text-[var(--muted)]">Working out what you want to do…</p>}

      {!busy && !parsed && (
        <p className="text-sm text-[var(--muted)]">
          Describe a goal in the box above. What the system understood will be shown here before
          anything runs.
        </p>
      )}

      {!busy && parsed && (
        <div className="space-y-4" aria-live="polite">
          <blockquote className="border-l-2 border-[var(--accent)] pl-3 text-sm text-[var(--muted)]">
            {parsed.text}
          </blockquote>

          <div>
            <p className="flex flex-wrap items-center gap-2 text-base font-semibold">
              {LABELS[parsed.intent.type]}
              {parsed.intent.type === "delete_transactions" && (
                <span className="rounded-full bg-[var(--bad-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--bad)]">
                  Restricted
                </span>
              )}
              {parsed.intent.type === "investigate_failed_transactions" && (
                <span className="rounded-full bg-[var(--ok-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--ok)]">
                  Supported
                </span>
              )}
            </p>
          </div>

          {parsed.intent.type === "unsupported" ? (
            <p className="text-sm">{parsed.intent.message}</p>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {parsed.notes.map((n) => (
                <li key={n} className="flex gap-2">
                  <span aria-hidden="true" className="mt-2 h-1 w-1 shrink-0 rounded-full bg-[var(--muted)]" />
                  {n}
                </li>
              ))}
            </ul>
          )}

          {parsed.intent.type === "delete_transactions" && (
            <p className="rounded-lg bg-[var(--warn-soft)] p-3 text-sm text-[var(--warn)]">
              Nothing was changed. The permission guard will block this request and record
              the attempt in the audit trail.
            </p>
          )}

          <details className="text-sm">
            <summary className="cursor-pointer font-medium text-[var(--accent)]">
              View structured intent
            </summary>
            <pre className="mt-2 overflow-x-auto rounded-lg bg-[var(--paper)] p-3 text-xs leading-relaxed">
              {JSON.stringify(parsed.intent, null, 2)}
            </pre>
          </details>

        </div>
      )}
    </Panel>
  );
}
