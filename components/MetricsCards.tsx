import { formatINR, type Metrics } from "@/lib/analytics";

interface MetricsCardsProps {
  metrics: Metrics;
  filtered: boolean; // true when the numbers reflect an active filter
}

export default function MetricsCards({ metrics, filtered }: MetricsCardsProps) {
  const items = [
    { label: "Total transactions", value: metrics.total.toLocaleString("en-IN"), tone: "" },
    { label: "Failed", value: metrics.failed.toLocaleString("en-IN"), tone: "text-[var(--bad)]" },
    {
      label: "Failure rate",
      value: `${metrics.failureRate.toFixed(1)}%`,
      tone: metrics.failureRate >= 25 ? "text-[var(--bad)]" : "",
    },
    { label: "Failed value", value: formatINR(metrics.failedValue), tone: "text-[var(--bad)]" },
  ];

  return (
    <div>
      <dl className="grid grid-cols-2 overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface)] lg:grid-cols-4">
        {items.map((m, i) => (
          <div
            key={m.label}
            className={`p-5 ${i % 2 === 1 ? "border-l" : ""} ${
              i > 1 ? "border-t lg:border-t-0" : ""
            } ${i > 0 ? "lg:border-l" : ""} border-[var(--line)]`}
          >
            <dt className="text-sm text-[var(--muted)]">{m.label}</dt>
            <dd className={`mt-1 text-2xl font-semibold tracking-tight sm:text-3xl ${m.tone}`}>
              {m.value}
            </dd>
          </div>
        ))}
      </dl>
      {filtered && (
        <p className="mt-2 text-xs text-[var(--muted)]">
          Totals follow your filters except status, so the failure rate stays meaningful.
        </p>
      )}
    </div>
  );
}
