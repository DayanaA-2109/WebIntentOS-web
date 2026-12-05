import { useEffect, useRef } from "react";
import type { FailureGroup, Metrics } from "@/lib/analytics";
import type { AuditEvent, ParsedIntent, PermissionDecision, Role, Transaction, ViewId, Workflow } from "@/types/workflow";
import AuditLog from "./AuditLog";
import PermissionPanel from "./PermissionPanel";
import RecoveryPanel, { type RecoveryUi } from "./RecoveryPanel";
import FailureChart from "./FailureChart";
import IntentPanel from "./IntentPanel";
import MetricsCards from "./MetricsCards";
import Panel from "./Panel";
import TransactionTable from "./TransactionTable";
import WorkflowPanel from "./WorkflowPanel";

interface OverviewViewProps {
  rows: Transaction[]; // already filtered
  metrics: Metrics;
  groups: FailureGroup[];
  filtered: boolean;
  onNavigate: (id: ViewId) => void;
  parsed: ParsedIntent | null;
  interpreting: boolean;
  workflow: Workflow | null;
  planIssues: string[];
  running: boolean;
  statusMessage: string;
  onRun: () => void;
  hasReport: boolean;
  role: Role;
  decisions: PermissionDecision[];
  audit: AuditEvent[];
  auditNotice: string | null;
  onClearAudit: () => void;
  recovery: RecoveryUi;
}

export default function OverviewView({
  rows,
  metrics,
  groups,
  filtered,
  onNavigate,
  parsed,
  interpreting,
  workflow,
  planIssues,
  running,
  statusMessage,
  onRun,
  hasReport,
  role,
  decisions,
  audit,
  auditNotice,
  onClearAudit,
  recovery,
}: OverviewViewProps) {
  // On narrower screens the plan sits above the table; bring it into view when a new one arrives.
  const side = useRef<HTMLDivElement>(null);
  const goalAt = parsed?.at;
  useEffect(() => {
    if (goalAt && window.matchMedia("(max-width: 1279px)").matches) side.current?.scrollIntoView({ block: "start" });
  }, [goalAt]);

  return (
    <div className="space-y-6 px-4 py-6 sm:px-8">
      <MetricsCards metrics={metrics} filtered={filtered} />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        {/* Stays in view on wide screens, so each workflow step can be matched to the rows it changes. */}
        <div className="min-w-0 xl:sticky xl:top-6 xl:self-start">
          <Panel title="Recent transactions" hint={filtered ? "Filtered view" : "Latest first"}>
            <TransactionTable rows={rows} limit={8} compact />
            <button
              type="button"
              onClick={() => onNavigate("transactions")}
              className="mt-3 text-sm font-medium text-[var(--accent)] hover:underline"
            >
              Open all transactions
            </button>
          </Panel>
        </div>

        <div ref={side} className={`min-w-0 space-y-6 ${parsed || interpreting ? "order-first xl:order-none" : ""}`}>
          <IntentPanel parsed={parsed} busy={interpreting} />
          <WorkflowPanel
            workflow={workflow}
            issues={planIssues}
            hasGoal={parsed !== null}
            running={running}
            statusMessage={statusMessage}
            onRun={onRun}
            onOpenReport={() => onNavigate("reports")}
            hasReport={hasReport}
          />
          {workflow && <PermissionPanel role={role} workflow={workflow} decisions={decisions} compact />}
          {(workflow || recovery.checkpoint) && (
            <RecoveryPanel ui={recovery} workflow={workflow} role={role} running={running} audit={audit} compact />
          )}
          <Panel title="Why payments fail" hint="Failed transactions only">
            <FailureChart groups={groups} />
          </Panel>
        </div>
      </div>

      <AuditLog
        events={audit}
        role={role}
        onClear={onClearAudit}
        notice={auditNotice}
        limit={6}
        onOpenFull={() => onNavigate("webintentos")}
      />
    </div>
  );
}
