import type { AuditEvent, ParsedIntent, PermissionDecision, Role, ViewId, Workflow } from "@/types/workflow";
import AuditLog from "./AuditLog";
import IntentPanel from "./IntentPanel";
import PermissionPanel from "./PermissionPanel";
import RecoveryPanel, { type RecoveryUi } from "./RecoveryPanel";
import Panel from "./Panel";
import WorkflowPanel from "./WorkflowPanel";


interface WebIntentOSViewProps {
  parsed: ParsedIntent | null;
  busy: boolean;
  workflow: Workflow | null;
  planIssues: string[];
  running: boolean;
  statusMessage: string;
  onRun: () => void;
  onNavigate: (id: ViewId) => void;
  hasReport: boolean;
  role: Role;
  decisions: PermissionDecision[];
  audit: AuditEvent[];
  auditNotice: string | null;
  onClearAudit: () => void;
  recovery: RecoveryUi;
}

export default function WebIntentOSView({
  parsed,
  busy,
  workflow,
  planIssues,
  running,
  statusMessage,
  onRun,
  onNavigate,
  hasReport,
  role,
  decisions,
  audit,
  auditNotice,
  onClearAudit,
  recovery,
}: WebIntentOSViewProps) {
  return (
    <div className="space-y-6 px-4 py-6 sm:px-8">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <IntentPanel parsed={parsed} busy={busy} />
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
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <PermissionPanel role={role} workflow={workflow} decisions={decisions} />
        <RecoveryPanel ui={recovery} workflow={workflow} role={role} running={running} audit={audit} />
      </div>
      <AuditLog events={audit} role={role} onClear={onClearAudit} notice={auditNotice} limit={20} />
    </div>
  );
}
