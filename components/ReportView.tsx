"use client";

import { formatDate, formatINR } from "@/lib/analytics";
import type { Report } from "@/types/workflow";
import FailureChart from "./FailureChart";
import Panel from "./Panel";
import TransactionTable from "./TransactionTable";

function describeFilters(r: Report): string[] {
  const f = r.filters;
  const out: string[] = [];
  if (f.status !== "All") out.push(`Status: ${f.status}`);
  out.push(f.minAmount > 0 ? `Amount: ${formatINR(f.minAmount)} or more` : "Amount: any");
  if (f.dateFrom && f.dateTo) out.push(`Dates: ${formatDate(f.dateFrom)} to ${formatDate(f.dateTo)}`);
  if (f.failureReason !== "All") out.push(`Reason: ${f.failureReason}`);
  return out;
}

interface ReportViewProps {
  report: Report | null;
  onExport: () => void; // permission-checked and audited by the page
  stale: boolean; // true when a newer workflow has not produced its own report
}

export default function ReportView({ report, onExport, stale }: ReportViewProps) {
  if (!report) {
    return (
      <div className="px-4 py-10 sm:px-8">
        <div className="max-w-xl rounded-xl border border-dashed border-[var(--line)] bg-[var(--surface)] p-8">
          <h2 className="text-lg font-semibold">No report yet</h2>
          <p className="mt-2 text-sm text-[var(--muted)]">
            Ask for one in the box above, for example “Find failed transactions above ₹5,000 and prepare
            a report”, then run the workflow.
          </p>
        </div>
      </div>
    );
  }

  const main = report.groups[0];
  const scopeLabel = report.filters.minAmount > 0 ? `payments of ${formatINR(report.filters.minAmount)} or more` : "payments";

  return (
    <div className="space-y-6 px-4 py-6 sm:px-8">
      <section className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">{report.title}</h2>
            <p className="mt-1 text-sm text-[var(--muted)]">
              Prepared {new Date(report.generatedAt).toLocaleString("en-IN")} · {report.reportId}
            </p>
          </div>
          <button
            type="button"
            onClick={onExport}
            className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white"
          >
            Download CSV
          </button>
        </div>

        {stale && (
          <p role="status" className="mt-4 rounded-lg bg-[var(--warn-soft)] p-3 text-sm text-[var(--warn)]">
            This report is from an earlier workflow. Your current plan has not produced a new one.
          </p>
        )}

        {main ? (
          <p className="mt-5 max-w-2xl text-base leading-relaxed">
            {report.failedCount} of {report.totalCount} {scopeLabel} failed ({report.failureRate.toFixed(1)}%), worth{" "}
            {formatINR(report.failedValue)}. The main reason was <strong>{main.reason}</strong>, behind{" "}
            {main.count} of the {report.failedCount} failures ({main.share.toFixed(0)}%).
          </p>
        ) : (
          <p className="mt-5 text-base">No failures were found in this scope.</p>
        )}

        <ul className="mt-4 flex flex-wrap gap-2 text-xs">
          {describeFilters(report).map((d) => (
            <li key={d} className="rounded-full border border-[var(--line)] px-3 py-1 text-[var(--muted)]">
              {d}
            </li>
          ))}
        </ul>
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Panel title="Failed transactions in this report" hint={`${report.transactions.length} rows`}>
          <TransactionTable rows={report.transactions} />
        </Panel>
        <Panel title="Failure reasons" hint="Count and value">
          <FailureChart groups={report.groups} />
        </Panel>
      </div>
    </div>
  );
}
