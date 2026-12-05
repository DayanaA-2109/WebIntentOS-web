// Shared contract for the whole team. Agree on these BEFORE parallel coding.

export type Role = "Analyst" | "Admin";

export type ViewId = "overview" | "transactions" | "reports" | "webintentos";

export type TransactionStatus = "Success" | "Failed" | "Pending";

export interface Transaction {
  transactionId: string;
  date: string; // YYYY-MM-DD
  customer: string;
  amount: number; // INR
  status: TransactionStatus;
  failureReason: string | null;
  region: string;
}

export interface Filters {
  search: string;
  status: TransactionStatus | "All";
  minAmount: number;
  failureReason: string | "All";
  dateFrom: string | null;
  dateTo: string | null;
}

// Allowlisted actions only. Anything else is blocked (deny-by-default).
export type ActionName =
  | "filterTransactions"
  | "setDateRange"
  | "groupByFailureReason"
  | "calculateFailureRate"
  | "generateReport"
  | "exportReportCsv"
  | "deleteTransaction"; // always blocked in MVP

export type Permission =
  | "transactions:read"
  | "analytics:read"
  | "reports:create"
  | "reports:export"
  | "transactions:delete"
  | "settings:manage"; // Admin-only demo setting (Phase 6: clearing the audit trail)

export type StepStatus =
  | "pending"
  | "running"
  | "verified"
  | "failed"
  | "blocked"
  | "skipped";

export type WorkflowStatus =
  | "planned"
  | "running"
  | "paused"
  | "completed"
  | "blocked"
  | "failed";

export type RetryPolicy = "retry_once" | "recompute" | "ask_user" | "none";

export interface Intent {
  type: "investigate_failed_transactions" | "delete_transactions" | "unsupported";
  filters?: {
    status?: TransactionStatus;
    minAmount?: number; // inclusive minimum, in INR
    lastDays?: number; // optional "last N days" window, relative to the newest transaction
  };
  output?: "report";
  message?: string; // used when unsupported
}

export interface WorkflowStep {
  id: string;
  action: ActionName;
  title: string; // human-readable, shown in the UI
  why: string; // "Why did the system do this?"
  input: Record<string, unknown>;
  requiresPermission: Permission;
  precondition: string;
  postcondition: string;
  status: StepStatus;
  retryPolicy: RetryPolicy;
  evidence?: string; // set when the step is verified: what was observed
  error?: string; // set when the step fails or is blocked: why
  attempts?: number; // Phase 7: how many times the step has actually executed (a retry makes it 2)
  failureKind?: "precondition" | "execution" | "verification"; // Phase 7: why it failed, decides if a retry can help
}

export interface Workflow {
  workflowId: string;
  intentText: string;
  intent: Intent;
  steps: WorkflowStep[];
  lastVerifiedStep: string | null;
  status: WorkflowStatus;
  updatedAt: string; // ISO
  stateSnapshot?: {
    activeFilters?: Partial<Filters>;
    visibleTransactionIds?: string[];
  };
}

export interface AuditEvent {
  id: string; // unique per event, assigned by appendAuditEvent
  timestamp: string; // ISO
  workflowId: string; // "system" for events that belong to no workflow
  stepId?: string;
  action?: ActionName | "plan" | "recover" | "audit";
  role?: Role; // who was signed in when it happened
  permission?: "allowed" | "blocked";
  status: "planned" | "started" | "completed" | "failed" | "blocked" | "recovered" | "info";
  message: string;
  recovery?: string;
}

/** What callers hand to appendAuditEvent; the id and timestamp are added for them. */
export type AuditInput = Omit<AuditEvent, "id" | "timestamp">;

/** One permission decision, kept so the UI can show what was decided and why. */
export interface PermissionDecision {
  workflowId: string;
  stepId: string;
  action: string; // a string, not ActionName: unknown names must be representable so they can be denied
  permission: Permission | null; // null when the action is not registered
  role: Role;
  allowed: boolean;
  reason: string;
  at: string; // ISO
}

export type IntentSource = "rules" | "gemini";

/** What the intent engine hands to the planner (Phase 4) and to the UI. */
export interface ParsedIntent {
  text: string; // the user's original words
  intent: Intent;
  source: IntentSource;
  notes: string[]; // plain-language "what I understood" lines
  at: string; // ISO timestamp
}

// ---- Phase 5: execution ----

export interface Metrics {
  total: number;
  failed: number;
  failureRate: number; // 0-100
  failedValue: number;
}

export interface FailureGroup {
  reason: string;
  count: number;
  value: number;
  share: number; // 0-100 of failed rows
}

export interface Report {
  reportId: string; // stable: derived from the workflow id, so a retry never makes a duplicate
  workflowId: string;
  title: string;
  generatedAt: string; // ISO
  filters: Filters; // filters in effect when the report was made
  totalCount: number; // rows in scope
  failedCount: number;
  failedValue: number;
  failureRate: number;
  groups: FailureGroup[];
  mainReason: string | null;
  transactions: Transaction[]; // snapshot of the rows in scope
}

export interface CsvExport {
  filename: string;
  content: string;
}

/** Everything an action may read or change. The UI mirrors this state on screen. */
export interface RunState {
  filters: Filters;
  groups: FailureGroup[] | null;
  totals: Metrics | null;
  report: Report | null;
  csv: CsvExport | null;
}
