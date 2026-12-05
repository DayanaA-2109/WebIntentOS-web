import type { RunState, Transaction, TransactionStatus, WorkflowStep } from "@/types/workflow";
import {
  DEFAULT_FILTERS,
  applyFilters,
  computeMetrics,
  groupByFailureReason,
  scopeRows,
} from "./analytics";
import { buildReport, csvFilename, reportToCsv } from "./report";

/**
 * The code behind every registered action. Each action is a pure function:
 * (state, input) -> new state. Nothing here touches React, so it is easy to test,
 * and the UI simply shows whatever state comes back.
 */

export interface ExecContext {
  transactions: Transaction[]; // read-only dataset
  workflowId: string;
  now?: () => string;
}

export type StepErrorKind = "blocked" | "precondition" | "execution" | "verification";

export class StepError extends Error {
  kind: StepErrorKind;
  constructor(kind: StepErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

export function initialRunState(): RunState {
  return { filters: { ...DEFAULT_FILTERS }, groups: null, totals: null, report: null, csv: null };
}

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export function newestDate(rows: Transaction[]): string {
  return rows.reduce((max, t) => (t.date > max ? t.date : max), rows[0]?.date ?? "");
}

function shiftDays(iso: string, delta: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

const inView = (state: RunState, ctx: ExecContext) => applyFilters(ctx.transactions, state.filters);

// ---------------------------------------------------------------- preconditions

/** Returns a message when the step must not run yet, or null when it may. */
export function checkPrecondition(step: WorkflowStep, state: RunState, ctx: ExecContext): string | null {
  switch (step.action) {
    case "filterTransactions":
    case "setDateRange":
      return ctx.transactions.length > 0 ? null : "No transaction data is loaded.";
    case "groupByFailureReason":
    case "calculateFailureRate": {
      const failed = inView(state, ctx).filter((t) => t.status === "Failed").length;
      return failed > 0
        ? null
        : "No failed transactions match the current filters, so there is nothing to analyse. Try a lower minimum amount or a wider date window.";
    }
    case "generateReport":
      return state.groups && state.totals ? null : "The report needs verified failure groups and totals first.";
    case "exportReportCsv":
      return state.report ? null : "There is no report to export yet.";
    default:
      return null;
  }
}

// ---------------------------------------------------------------- execution

export function executeAction(step: WorkflowStep, state: RunState, ctx: ExecContext): RunState {
  switch (step.action) {
    case "filterTransactions": {
      const input = step.input as { status?: TransactionStatus; minAmount?: number };
      const filters = { ...state.filters };
      if (input.status !== undefined) filters.status = input.status;
      if (input.minAmount !== undefined) filters.minAmount = input.minAmount;
      // Changing the filters makes any earlier analysis stale.
      return { ...state, filters, groups: null, totals: null };
    }
    case "setDateRange": {
      const { lastDays } = step.input as { lastDays: number };
      const to = newestDate(ctx.transactions);
      const from = shiftDays(to, -(lastDays - 1)); // "last 7 days" includes the newest day
      return { ...state, filters: { ...state.filters, dateFrom: from, dateTo: to }, groups: null, totals: null };
    }
    case "groupByFailureReason":
      return { ...state, groups: groupByFailureReason(inView(state, ctx)) };
    case "calculateFailureRate":
      // Totals use the scope (all filters except status) so the failure rate means something.
      return { ...state, totals: computeMetrics(scopeRows(ctx.transactions, state.filters)) };
    case "generateReport": {
      const { title } = step.input as { title: string };
      const report = buildReport({
        workflowId: ctx.workflowId,
        title,
        state,
        rows: inView(state, ctx),
        now: ctx.now?.() ?? new Date().toISOString(),
      });
      return { ...state, report };
    }
    case "exportReportCsv": {
      if (!state.report) throw new StepError("precondition", "There is no report to export yet.");
      return { ...state, csv: { filename: csvFilename(state.report), content: reportToCsv(state.report) } };
    }
    case "deleteTransaction":
      throw new StepError("blocked", "Deleting transactions is not allowed.");
    default:
      throw new StepError("blocked", `"${step.action}" is not a registered action.`);
  }
}

// ---------------------------------------------------------------- verification

export interface VerifyResult {
  passed: boolean;
  evidence: string;
}

/**
 * Checks the result by looking at the rows themselves, with simple loops that are
 * independent of the code that produced them. "It said it worked" is not evidence.
 */
export function verifyPostcondition(
  step: WorkflowStep,
  before: RunState,
  after: RunState,
  ctx: ExecContext
): VerifyResult {
  const rows = inView(after, ctx);
  const beforeRows = inView(before, ctx);
  const total = ctx.transactions.length;

  switch (step.action) {
    case "filterTransactions": {
      const input = step.input as { status?: TransactionStatus; minAmount?: number };
      if (input.status !== undefined) {
        const wrong = rows.filter((t) => t.status !== input.status).length;
        if (after.filters.status !== input.status || wrong > 0) {
          return { passed: false, evidence: `${wrong} rows in view are not ${input.status}.` };
        }
      }
      if (input.minAmount !== undefined) {
        const below = rows.filter((t) => t.amount < input.minAmount!).length;
        if (after.filters.minAmount !== input.minAmount || below > 0) {
          return { passed: false, evidence: `${below} rows in view are below ${rupees(input.minAmount)}.` };
        }
        if (input.minAmount === 0 && rows.length !== beforeRows.length) {
          return { passed: false, evidence: "Rows were removed although no minimum was set." };
        }
      }
      return { passed: true, evidence: `${rows.length} of ${total} transactions in view.` };
    }

    case "setDateRange": {
      const { dateFrom, dateTo } = after.filters;
      if (!dateFrom || !dateTo) return { passed: false, evidence: "The date window was not applied." };
      const outside = rows.filter((t) => t.date < dateFrom || t.date > dateTo).length;
      return outside > 0
        ? { passed: false, evidence: `${outside} rows fall outside ${dateFrom} to ${dateTo}.` }
        : { passed: true, evidence: `${rows.length} transactions between ${dateFrom} and ${dateTo}.` };
    }

    case "groupByFailureReason": {
      if (!after.groups) return { passed: false, evidence: "No failure groups were produced." };
      let counted = 0;
      let value = 0;
      for (const t of rows) {
        if (t.status === "Failed" && t.failureReason) {
          counted += 1;
          value += t.amount;
        }
      }
      const gCount = after.groups.reduce((s, g) => s + g.count, 0);
      const gValue = after.groups.reduce((s, g) => s + g.value, 0);
      if (gCount !== counted || gValue !== value) {
        return { passed: false, evidence: `Groups hold ${gCount} failures but the rows hold ${counted}.` };
      }
      const top = after.groups[0];
      return {
        passed: true,
        evidence: `${after.groups.length} failure reasons covering ${counted} failures. Most common: ${top.reason} (${top.count}).`,
      };
    }

    case "calculateFailureRate": {
      if (!after.totals) return { passed: false, evidence: "No totals were produced." };
      const scope = scopeRows(ctx.transactions, after.filters);
      let failed = 0;
      let failedValue = 0;
      for (const t of scope) {
        if (t.status === "Failed") {
          failed += 1;
          failedValue += t.amount;
        }
      }
      const rate = scope.length === 0 ? 0 : (failed / scope.length) * 100;
      const t = after.totals;
      const ok =
        t.total === scope.length &&
        t.failed === failed &&
        t.failedValue === failedValue &&
        Math.abs(t.failureRate - rate) < 1e-9;
      return ok
        ? {
            passed: true,
            evidence: `${failed} failed of ${scope.length} in scope (${rate.toFixed(1)}%), worth ${rupees(failedValue)}.`,
          }
        : { passed: false, evidence: "The totals do not match the rows in scope." };
    }

    case "generateReport": {
      const r = after.report;
      if (!r) return { passed: false, evidence: "No report was created." };
      if (r.reportId !== `rpt-${ctx.workflowId}`) return { passed: false, evidence: "The report id is not stable." };
      const failedInRows = rows.filter((t) => t.status === "Failed").length;
      const groupTotal = r.groups.reduce((s, g) => s + g.count, 0);
      if (
        r.transactions.length !== rows.length ||
        r.failedCount !== failedInRows ||
        groupTotal !== failedInRows ||
        r.totalCount !== scopeRows(ctx.transactions, after.filters).length
      ) {
        return { passed: false, evidence: "The report does not match the rows in view." };
      }
      if ((r.groups[0]?.reason ?? null) !== r.mainReason) {
        return { passed: false, evidence: "The main reason does not match the breakdown." };
      }
      return {
        passed: true,
        evidence: `Report ${r.reportId} covers ${r.transactions.length} transactions. Main reason: ${r.mainReason ?? "none"}.`,
      };
    }

    case "exportReportCsv": {
      const lines = after.csv?.content.split("\r\n").filter(Boolean).length ?? 0;
      const expected = (after.report?.transactions.length ?? 0) + 1;
      return lines === expected
        ? { passed: true, evidence: `${after.csv!.filename} has ${expected - 1} data rows.` }
        : { passed: false, evidence: "The CSV row count does not match the report." };
    }

    default:
      return { passed: false, evidence: "This action cannot be verified." };
  }
}
