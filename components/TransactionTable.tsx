"use client";

import { useMemo, useState } from "react";
import { formatDate, formatINR } from "@/lib/analytics";
import type { Transaction } from "@/types/workflow";
import StatusBadge from "./StatusBadge";

type SortKey = "date" | "amount";

interface TransactionTableProps {
  rows: Transaction[];
  /** Limit visible rows (used on the Overview). Omit to show all. */
  limit?: number;
  /** Highlight these IDs (used by workflow actions in Phase 5). */
  highlightIds?: string[];
  /** Narrower layout for side-by-side screens: no region column. */
  compact?: boolean;
}

export default function TransactionTable({ rows, limit, highlightIds, compact }: TransactionTableProps) {
  const [sortKey, setSortKey] = useState<SortKey>("date");
  const [dir, setDir] = useState<"asc" | "desc">("desc");

  const sorted = useMemo(() => {
    const copy = [...rows];
    copy.sort((a, b) => {
      const av = sortKey === "date" ? a.date : a.amount;
      const bv = sortKey === "date" ? b.date : b.amount;
      const cmp = av < bv ? -1 : av > bv ? 1 : a.transactionId.localeCompare(b.transactionId);
      return dir === "asc" ? cmp : -cmp;
    });
    return copy;
  }, [rows, sortKey, dir]);

  const visible = limit ? sorted.slice(0, limit) : sorted;

  function toggle(key: SortKey) {
    if (key === sortKey) setDir(dir === "asc" ? "desc" : "asc");
    else {
      setSortKey(key);
      setDir("desc");
    }
  }

  const sortMark = (key: SortKey) => (key === sortKey ? (dir === "asc" ? " ↑" : " ↓") : "");

  if (rows.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-[var(--line)] p-8 text-center">
        <p className="text-sm font-medium">No transactions match these filters</p>
        <p className="mt-1 text-sm text-[var(--muted)]">Clear a filter or lower the minimum amount.</p>
      </div>
    );
  }

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm sm:min-w-[500px]">
          <thead>
            <tr className="border-b border-[var(--line)] text-[var(--muted)]">
              <th className="py-2 pr-4 font-medium">Transaction</th>
              <th
                className="hidden py-2 pr-4 font-medium sm:table-cell"
                aria-sort={sortKey === "date" ? (dir === "asc" ? "ascending" : "descending") : "none"}
              >
                <button type="button" onClick={() => toggle("date")} className="font-medium hover:text-[var(--text)]">
                  Date{sortMark("date")}
                </button>
              </th>
              <th className={`hidden py-2 pr-4 font-medium ${compact ? "" : "md:table-cell"}`}>Region</th>
              <th
                className="py-2 pr-4 text-right font-medium"
                aria-sort={sortKey === "amount" ? (dir === "asc" ? "ascending" : "descending") : "none"}
              >
                <button type="button" onClick={() => toggle("amount")} className="font-medium hover:text-[var(--text)]">
                  Amount{sortMark("amount")}
                </button>
              </th>
              <th className="py-2 pr-4 font-medium">Status</th>
              <th className="hidden py-2 font-medium sm:table-cell">Failure reason</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((t) => {
              const hl = highlightIds?.includes(t.transactionId);
              return (
                <tr
                  key={t.transactionId}
                  className={`border-b border-[var(--line)] last:border-0 ${
                    hl ? "bg-[var(--accent-soft)]" : ""
                  }`}
                >
                  <td className="py-2.5 pr-4">
                    <p className="font-medium">{t.transactionId}</p>
                    <p className="text-xs text-[var(--muted)]">{t.customer}</p>
                    <p className="text-xs text-[var(--muted)] sm:hidden">{formatDate(t.date)}</p>
                  </td>
                  <td className="hidden py-2.5 pr-4 whitespace-nowrap sm:table-cell">{formatDate(t.date)}</td>
                  <td className={`hidden py-2.5 pr-4 ${compact ? "" : "md:table-cell"}`}>{t.region}</td>
                  <td className="py-2.5 pr-4 text-right font-medium">{formatINR(t.amount)}</td>
                  <td className="py-2.5 pr-4">
                    <StatusBadge status={t.status} />
                    {t.failureReason && <p className="mt-1 text-xs text-[var(--muted)] sm:hidden">{t.failureReason}</p>}
                  </td>
                  <td className="hidden py-2.5 text-[var(--muted)] sm:table-cell">{t.failureReason ?? "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-[var(--muted)]">
        Showing {visible.length} of {rows.length} transactions
      </p>
    </div>
  );
}
