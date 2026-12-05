import { formatINR, type FailureGroup } from "@/lib/analytics";

export default function FailureChart({ groups }: { groups: FailureGroup[] }) {
  if (groups.length === 0) {
    return (
      <p className="text-sm text-[var(--muted)]">
        No failed transactions in the current view, so there are no failure reasons to group.
      </p>
    );
  }
  const max = Math.max(...groups.map((g) => g.count));

  return (
    <ul className="space-y-4">
      {groups.map((g, i) => (
        <li key={g.reason}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="font-medium">{g.reason}</span>
            <span className="text-[var(--muted)]">
              {g.count} · {g.share.toFixed(0)}%
            </span>
          </div>
          <div
            className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-[var(--paper)]"
            role="img"
            aria-label={`${g.reason}: ${g.count} failed transactions`}
          >
            <div
              className={`h-full rounded-full ${i === 0 ? "bg-[var(--bad)]" : "bg-[var(--ink-line)]"}`}
              style={{ width: `${(g.count / max) * 100}%` }}
            />
          </div>
          <p className="mt-1 text-xs text-[var(--muted)]">{formatINR(g.value)} failed value</p>
        </li>
      ))}
    </ul>
  );
}
