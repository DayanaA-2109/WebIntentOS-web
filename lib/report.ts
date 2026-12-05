import type { Report, RunState, Transaction } from "@/types/workflow";

interface BuildArgs {
  workflowId: string;
  title: string;
  state: RunState; // must already hold verified groups and totals
  rows: Transaction[]; // the rows in scope
  now: string;
}

/** Builds the report only from results that earlier steps already verified. */
export function buildReport({ workflowId, title, state, rows, now }: BuildArgs): Report {
  const groups = state.groups ?? [];
  const totals = state.totals!;
  return {
    reportId: `rpt-${workflowId}`,
    workflowId,
    title,
    generatedAt: now,
    filters: { ...state.filters },
    totalCount: totals.total,
    failedCount: totals.failed,
    failedValue: totals.failedValue,
    failureRate: totals.failureRate,
    groups,
    mainReason: groups.length > 0 ? groups[0].reason : null,
    transactions: rows.map((t) => ({ ...t })),
  };
}

// Spreadsheet apps can run text that starts with = + - @ as a formula, so defuse it.
function cell(value: string | number | null): string {
  if (value === null) return "";
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = "'" + text;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function reportToCsv(report: Report): string {
  const header = ["transactionId", "date", "customer", "amount", "status", "failureReason", "region"];
  const lines = [header.join(",")];
  for (const t of report.transactions) {
    lines.push(
      [t.transactionId, t.date, t.customer, t.amount, t.status, t.failureReason, t.region].map(cell).join(",")
    );
  }
  return lines.join("\r\n") + "\r\n";
}

export function csvFilename(report: Report): string {
  return `failed-payments-${report.workflowId}.csv`;
}

/** Browser-only: saves a CSV file through a temporary download link. */
export function downloadCsv(filename: string, content: string): void {
  const blob = new Blob(["\uFEFF" + content], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
