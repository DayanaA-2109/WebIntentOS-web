import type { FailureGroup, Filters, Metrics, Transaction } from "@/types/workflow";

export type { FailureGroup, Metrics };

export const DEFAULT_FILTERS: Filters = {
  search: "",
  status: "All",
  minAmount: 0,
  failureReason: "All",
  dateFrom: null,
  dateTo: null,
};

export function hasActiveFilters(f: Filters): boolean {
  return (
    f.search.trim() !== "" ||
    f.status !== "All" ||
    f.minAmount > 0 ||
    f.failureReason !== "All" ||
    f.dateFrom !== null ||
    f.dateTo !== null
  );
}

/** Pure function: same rows + same filters => same result. Phase 5 actions reuse it. */
export function applyFilters(rows: Transaction[], f: Filters): Transaction[] {
  const q = f.search.trim().toLowerCase();
  return rows.filter((t) => {
    if (q) {
      const hay = `${t.transactionId} ${t.customer} ${t.region} ${t.failureReason ?? ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (f.status !== "All" && t.status !== f.status) return false;
    if (t.amount < f.minAmount) return false;
    if (f.failureReason !== "All" && t.failureReason !== f.failureReason) return false;
    if (f.dateFrom && t.date < f.dateFrom) return false;
    if (f.dateTo && t.date > f.dateTo) return false;
    return true;
  });
}

/**
 * Rows in scope for totals: every filter applies EXCEPT status. Otherwise a "Failed" filter
 * would make the failure rate 100% and the total equal to the failed count.
 */
export function scopeRows(rows: Transaction[], f: Filters): Transaction[] {
  return applyFilters(rows, { ...f, status: "All" });
}

export function computeMetrics(rows: Transaction[]): Metrics {
  const failedRows = rows.filter((t) => t.status === "Failed");
  return {
    total: rows.length,
    failed: failedRows.length,
    failureRate: rows.length === 0 ? 0 : (failedRows.length / rows.length) * 100,
    failedValue: failedRows.reduce((sum, t) => sum + t.amount, 0),
  };
}

export function groupByFailureReason(rows: Transaction[]): FailureGroup[] {
  const failed = rows.filter((t) => t.status === "Failed" && t.failureReason);
  const map = new Map<string, { count: number; value: number }>();
  for (const t of failed) {
    const g = map.get(t.failureReason!) ?? { count: 0, value: 0 };
    g.count += 1;
    g.value += t.amount;
    map.set(t.failureReason!, g);
  }
  return [...map.entries()]
    .map(([reason, g]) => ({
      reason,
      count: g.count,
      value: g.value,
      share: failed.length ? (g.count / failed.length) * 100 : 0,
    }))
    .sort((a, b) => b.count - a.count || b.value - a.value);
}

export function uniqueFailureReasons(rows: Transaction[]): string[] {
  return [...new Set(rows.map((t) => t.failureReason).filter((r): r is string => !!r))].sort();
}

const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});
export const formatINR = (n: number) => inr.format(n);

export const formatDate = (iso: string) =>
  new Date(iso + "T00:00:00").toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
