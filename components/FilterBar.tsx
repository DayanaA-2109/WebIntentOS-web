"use client";

import { DEFAULT_FILTERS, hasActiveFilters } from "@/lib/analytics";
import type { Filters, TransactionStatus } from "@/types/workflow";

interface FilterBarProps {
  filters: Filters;
  onChange: (next: Filters) => void;
  reasons: string[];
}

const field =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-sm focus:border-[var(--accent)]";

export default function FilterBar({ filters, onChange, reasons }: FilterBarProps) {
  const set = <K extends keyof Filters>(key: K, value: Filters[K]) =>
    onChange({ ...filters, [key]: value });

  return (
    <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <label className="block text-xs text-[var(--muted)] lg:col-span-2">
          Search
          <input
            type="search"
            value={filters.search}
            onChange={(e) => set("search", e.target.value)}
            placeholder="ID, customer, region or reason"
            className={`${field} mt-1`}
          />
        </label>

        <label className="block text-xs text-[var(--muted)]">
          Status
          <select
            value={filters.status}
            onChange={(e) => set("status", e.target.value as TransactionStatus | "All")}
            className={`${field} mt-1`}
          >
            <option value="All">All statuses</option>
            <option value="Success">Success</option>
            <option value="Failed">Failed</option>
            <option value="Pending">Pending</option>
          </select>
        </label>

        <label className="block text-xs text-[var(--muted)]">
          Failure reason
          <select
            value={filters.failureReason}
            onChange={(e) => set("failureReason", e.target.value)}
            className={`${field} mt-1`}
          >
            <option value="All">All reasons</option>
            {reasons.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-xs text-[var(--muted)]">
          Minimum amount (₹)
          <input
            type="number"
            min={0}
            step={500}
            value={filters.minAmount === 0 ? "" : filters.minAmount}
            onChange={(e) => set("minAmount", Math.max(0, Number(e.target.value) || 0))}
            placeholder="0"
            className={`${field} mt-1`}
          />
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label className="block text-xs text-[var(--muted)]">
            From
            <input
              type="date"
              value={filters.dateFrom ?? ""}
              onChange={(e) => set("dateFrom", e.target.value || null)}
              className={`${field} mt-1`}
            />
          </label>
          <label className="block text-xs text-[var(--muted)]">
            To
            <input
              type="date"
              value={filters.dateTo ?? ""}
              onChange={(e) => set("dateTo", e.target.value || null)}
              className={`${field} mt-1`}
            />
          </label>
        </div>
      </div>

      {hasActiveFilters(filters) && (
        <button
          type="button"
          onClick={() => onChange(DEFAULT_FILTERS)}
          className="mt-3 text-sm font-medium text-[var(--accent)] hover:underline"
        >
          Clear all filters
        </button>
      )}
    </div>
  );
}
