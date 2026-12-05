import type { ActionName, Permission, RetryPolicy } from "@/types/workflow";

/**
 * The allowlist. The planner (and later the AI) may only choose actions that exist here.
 * Anything not in this table is rejected: deny by default.
 * Phase 5 adds the functions that actually run each action; this file holds the rules.
 */

export interface ActionSpec {
  name: ActionName;
  label: string;
  description: string;
  permission: Permission;
  retryPolicy: RetryPolicy;
  /** Restricted actions are planned so the guard can block and record them; they never run in the MVP. */
  restricted: boolean;
  /** Returns an error message, or null when the input is valid. */
  validateInput: (input: Record<string, unknown>) => string | null;
}

const STATUSES = ["Success", "Failed", "Pending"];

function onlyKeys(input: Record<string, unknown>, allowed: string[]): string | null {
  const extra = Object.keys(input).filter((k) => !allowed.includes(k));
  return extra.length ? `Unexpected input: ${extra.join(", ")}` : null;
}

export const ACTION_REGISTRY: Record<ActionName, ActionSpec> = {
  filterTransactions: {
    name: "filterTransactions",
    label: "Filter transactions",
    description: "Filters the transaction table by status and/or minimum amount.",
    permission: "transactions:read",
    retryPolicy: "recompute",
    restricted: false,
    validateInput: (i) => {
      const bad = onlyKeys(i, ["status", "minAmount"]);
      if (bad) return bad;
      if (i.status === undefined && i.minAmount === undefined) return "Needs a status or a minimum amount";
      if (i.status !== undefined && !(typeof i.status === "string" && STATUSES.includes(i.status)))
        return "Status must be Success, Failed or Pending";
      if (i.minAmount !== undefined && !(typeof i.minAmount === "number" && Number.isFinite(i.minAmount) && i.minAmount >= 0))
        return "Minimum amount must be a number of 0 or more";
      return null;
    },
  },
  setDateRange: {
    name: "setDateRange",
    label: "Set date range",
    description: "Limits the table to the most recent N days of data.",
    permission: "transactions:read",
    retryPolicy: "recompute",
    restricted: false,
    validateInput: (i) =>
      onlyKeys(i, ["lastDays"]) ??
      (typeof i.lastDays === "number" && Number.isInteger(i.lastDays) && i.lastDays >= 1 && i.lastDays <= 365
        ? null
        : "lastDays must be a whole number from 1 to 365"),
  },
  groupByFailureReason: {
    name: "groupByFailureReason",
    label: "Group by failure reason",
    description: "Counts the failed transactions in view for each failure reason.",
    permission: "analytics:read",
    retryPolicy: "retry_once",
    restricted: false,
    validateInput: (i) =>
      onlyKeys(i, ["field"]) ?? (i.field === "failureReason" ? null : 'field must be "failureReason"'),
  },
  calculateFailureRate: {
    name: "calculateFailureRate",
    label: "Calculate failure totals",
    description: "Calculates failed count, failed value and failure rate for the rows in view.",
    permission: "analytics:read",
    retryPolicy: "recompute",
    restricted: false,
    validateInput: (i) => onlyKeys(i, []),
  },
  generateReport: {
    name: "generateReport",
    label: "Generate report",
    description: "Builds a report from the verified results of earlier steps.",
    permission: "reports:create",
    retryPolicy: "recompute", // safe because the report uses a stable workflow-based ID
    restricted: false,
    validateInput: (i) => {
      const bad = onlyKeys(i, ["title", "includeBreakdown"]);
      if (bad) return bad;
      if (typeof i.title !== "string" || i.title.length === 0 || i.title.length > 80)
        return "Title must be 1 to 80 characters";
      if (typeof i.includeBreakdown !== "boolean") return "includeBreakdown must be true or false";
      return null;
    },
  },
  exportReportCsv: {
    name: "exportReportCsv",
    label: "Export report as CSV",
    description: "Downloads the current report as a CSV file.",
    permission: "reports:export",
    retryPolicy: "recompute",
    restricted: false,
    validateInput: (i) => onlyKeys(i, []),
  },
  deleteTransaction: {
    name: "deleteTransaction",
    label: "Delete transactions",
    description: "Destructive. Not available in the MVP; always blocked.",
    permission: "transactions:delete",
    retryPolicy: "none",
    restricted: true,
    validateInput: (i) =>
      onlyKeys(i, ["status"]) ??
      (i.status === undefined || (typeof i.status === "string" && STATUSES.includes(i.status))
        ? null
        : "Status must be Success, Failed or Pending"),
  },
};

/** Deny by default: unknown names (including "constructor", "__proto__") return null. */
export function getActionSpec(name: string): ActionSpec | null {
  return Object.prototype.hasOwnProperty.call(ACTION_REGISTRY, name)
    ? ACTION_REGISTRY[name as ActionName]
    : null;
}
