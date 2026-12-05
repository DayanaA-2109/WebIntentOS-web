"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import CommandBar from "@/components/CommandBar";
import OverviewView from "@/components/OverviewView";
import type { RecoveryUi } from "@/components/RecoveryPanel";
import ResumeBanner from "@/components/ResumeBanner";
import ReportView from "@/components/ReportView";
import Sidebar from "@/components/Sidebar";
import Topbar from "@/components/Topbar";
import WebIntentOSView from "@/components/WebIntentOSView";
import TransactionsView from "@/components/TransactionsView";
import {
  DEFAULT_FILTERS,
  applyFilters,
  computeMetrics,
  scopeRows,
  groupByFailureReason,
  hasActiveFilters,
  uniqueFailureReasons,
} from "@/lib/analytics";
import { appendAuditEvent, clearAuditStorage, loadAudit, saveAudit } from "@/lib/audit";
import { interpretGoal } from "@/lib/interpretClient";
import { clearCheckpoint, finalizeCheckpoint, isResumable, loadCheckpoint, saveCheckpoint, type Checkpoint } from "@/lib/checkpointStore";
import { checkPermissionFor, createGuard, upsertDecision } from "@/lib/permissions";
import { planRecovery, runRecovery } from "@/lib/recovery";
import { initialRunState } from "@/lib/actions";
import { csvFilename, downloadCsv, reportToCsv } from "@/lib/report";
import { buildPlan } from "@/lib/workflowPlanner";
import { runWorkflow, type RunHooks } from "@/lib/workflowEngine";
import { SAMPLE_TRANSACTIONS } from "@/lib/sampleTransactions";
import type { AuditEvent, AuditInput, Filters, ParsedIntent, PermissionDecision, Report, Role, ViewId, Workflow } from "@/types/workflow";

export default function Home() {
  const [view, setView] = useState<ViewId>("overview");
  const [role, setRole] = useState<Role>("Analyst");
  const [menuOpen, setMenuOpen] = useState(false);
  const [resetCount, setResetCount] = useState(0); // remounts the command box on reset

  // Dashboard state. Phase 5 workflow actions will update `filters` through this same state,
  // so the table, cards and chart change on screen exactly as if a person had clicked.
  const [transactions] = useState(SAMPLE_TRANSACTIONS);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);

  const rows = useMemo(() => applyFilters(transactions, filters), [transactions, filters]);
  // Cards use every filter except status so the failure rate is not always 100% on a Failed view.
  const metrics = useMemo(() => computeMetrics(scopeRows(transactions, filters)), [transactions, filters]);
  const groups = useMemo(() => groupByFailureReason(rows), [rows]);
  const reasons = useMemo(() => uniqueFailureReasons(transactions), [transactions]);
  const filtered = hasActiveFilters(filters);

  // Phase 3: intent engine state. Phase 4 turns `parsed` into a workflow plan.
  const [parsed, setParsed] = useState<ParsedIntent | null>(null);
  const [interpreting, setInterpreting] = useState(false);
  const requestId = useRef(0);
  // Refs, not state: they change immediately, so a double click or a late reply cannot start overlapping work.
  const runningRef = useRef(false);
  const interpretingRef = useRef(false);

  // Phase 4: the plan built from the parsed intent. Phase 5 runs it.
  const [workflow, setWorkflow] = useState<Workflow | null>(null);
  const [planIssues, setPlanIssues] = useState<string[]>([]);

  // Phase 5: execution. The engine works on its own RunState and we mirror it on screen.
  const [report, setReport] = useState<Report | null>(null);
  const [running, setRunning] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");

  // Phase 6: trust. The audit trail lives in a ref (the source of truth) and is mirrored into state.
  // The role is read through a ref so the guard always sees the role signed in at that moment.
  const roleRef = useRef<Role>(role);
  useEffect(() => {
    roleRef.current = role;
  }, [role]);

  const auditRef = useRef<AuditEvent[]>([]);
  const [audit, setAudit] = useState<AuditEvent[]>([]);
  const [decisions, setDecisions] = useState<PermissionDecision[]>([]);
  const [auditNotice, setAuditNotice] = useState<string | null>(null);

  useEffect(() => {
    // Load after mount so the server and first browser render match (no hydration mismatch).
    auditRef.current = loadAudit();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAudit(auditRef.current);

    // Phase 7: an unfinished workflow from before a refresh is offered for recovery.
    const cp = loadCheckpoint();
    if (cp && isResumable(cp)) {
      setCheckpoint(cp);
      setResumePrompt(true);
      setWorkflow({
        ...cp.workflow,
        status: cp.workflow.status === "failed" ? "failed" : "paused",
        // A step that was mid-run when the page closed did not finish: show it as waiting.
        steps: cp.workflow.steps.map((st) => (st.status === "running" ? { ...st, status: "pending" } : st)),
      });
      setParsed({ text: cp.workflow.intentText, intent: cp.workflow.intent, source: "rules", notes: ["Restored from the saved checkpoint after a refresh."], at: cp.savedAt });
      setFilters(cp.state.filters);
      if (cp.state.report) setReport(cp.state.report);
    } else if (cp) {
      clearCheckpoint();
    }
  }, []);

  function record(input: AuditInput) {
    auditRef.current = appendAuditEvent(auditRef.current, { role: roleRef.current, ...input });
    saveAudit(auditRef.current);
    setAudit(auditRef.current);
  }

  function handleClearAudit() {
    const decision = checkPermissionFor(roleRef.current, "settings:manage");
    if (!decision.allowed) {
      setAuditNotice(`Not cleared. ${decision.reason} The attempt was recorded.`);
      record({ workflowId: "system", action: "audit", status: "blocked", permission: "blocked", message: `Tried to clear the audit trail. ${decision.reason}` });
      return;
    }
    const count = auditRef.current.length;
    auditRef.current = [];
    clearAuditStorage();
    setAuditNotice(`Cleared ${count} event${count === 1 ? "" : "s"}.`);
    // The trail starts again with a record of who cleared it, so clearing is never invisible.
    record({ workflowId: "system", action: "audit", status: "completed", permission: "allowed", message: `Audit trail cleared (${count} events removed).` });
  }

  // Phase 7: recovery. The failure simulation is Admin-only and fires exactly once.
  const [checkpoint, setCheckpoint] = useState<Checkpoint | null>(null);
  const [resumePrompt, setResumePrompt] = useState(false);
  const [simArmed, setSimArmed] = useState(false);
  const simRef = useRef(false);
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);

  const recoveryPlan = useMemo(
    () =>
      checkpoint && isResumable(checkpoint) && !running
        ? planRecovery(checkpoint, { transactions, workflowId: checkpoint.workflow.workflowId }, role)
        : null,
    [checkpoint, role, transactions, running]
  );

  function handleToggleSim(armed: boolean) {
    const d = checkPermissionFor(roleRef.current, "settings:manage");
    const wfId = workflow?.workflowId ?? "system";
    if (!d.allowed) {
      setRecoveryNotice(`Not changed. ${d.reason} The attempt was recorded.`);
      record({ workflowId: wfId, action: "audit", status: "blocked", permission: "blocked", message: `Tried to ${armed ? "turn on" : "turn off"} the failure simulation. ${d.reason}` });
      return;
    }
    simRef.current = armed;
    setSimArmed(armed);
    setRecoveryNotice(null);
    record({
      workflowId: wfId,
      action: "audit",
      status: "info",
      permission: "allowed",
      message: armed
        ? "Failure simulation turned on: the next analysis step will fail once. This is a developer toggle, not a real outage."
        : "Failure simulation turned off.",
    });
  }

  /** The same hooks for a normal run and a recovery run: guard, audit, checkpoint and the simulated fault. */
  function buildHooks(): RunHooks {
    return {
      delayMs: 700,
      guard: createGuard(() => roleRef.current, (d) => setDecisions((prev) => upsertDecision(prev, d))),
      onAudit: record,
      beforeExecute: (step) => {
        if (simRef.current && step.action === "groupByFailureReason") {
          simRef.current = false; // one-time: switch off before throwing so a retry succeeds
          setSimArmed(false);
          throw new Error("Simulated failure: analytics service unavailable (developer toggle, not a real outage)");
        }
      },
      onStepVerified: (w, st) => setCheckpoint(saveCheckpoint(w, st).checkpoint),
      onUpdate: ({ workflow: w, state, message }) => {
        setWorkflow(w);
        setFilters(state.filters); // the table, cards and chart change on screen
        if (state.report) setReport(state.report);
        setStatusMessage(message);
      },
    };
  }

  /** What the intent panel shows for a workflow restored from its checkpoint. */
  function restoredIntent(cp: Checkpoint): ParsedIntent {
    return { text: cp.workflow.intentText, intent: cp.workflow.intent, source: "rules", notes: ["Restored from the saved checkpoint."], at: cp.savedAt };
  }

  async function handleRecover(confirmed: boolean) {
    if (!checkpoint || runningRef.current || interpretingRef.current) return;
    const cp = checkpoint;
    runningRef.current = true;
    // The user may have typed a newer goal since the failure: bring the intent back in line with the workflow.
    setParsed(restoredIntent(cp));
    setPlanIssues([]);
    setRunning(true);
    setResumePrompt(false);
    setRecoveryNotice(null);
    setAuditNotice(null);
    const result = await runRecovery(cp, { transactions, workflowId: cp.workflow.workflowId }, buildHooks(), {
      role: roleRef.current,
      confirmed,
    });
    if (result.outcome) {
      setWorkflow(result.outcome.workflow);
      setFilters(result.outcome.state.filters);
      if (result.outcome.state.report) setReport(result.outcome.state.report);
      setCheckpoint(finalizeCheckpoint(result.outcome));
    } else {
      setRecoveryNotice(result.plan.message); // nothing ran; the checkpoint is kept
      setResumePrompt(true);
    }
    runningRef.current = false;
    setRunning(false);
  }

  function handleDiscard() {
    if (checkpoint) {
      record({ workflowId: checkpoint.workflow.workflowId, action: "recover", status: "info", message: "Checkpoint discarded by the user. The verified results stay on screen but the workflow will not be resumed.", recovery: "discarded" });
    }
    clearCheckpoint();
    setCheckpoint(null);
    setResumePrompt(false);
    setRecoveryNotice(null);
  }

  async function handleRun() {
    if (!workflow || !parsed || runningRef.current || interpretingRef.current) return;
    let wf = workflow;
    if (wf.status !== "planned") {
      // Re-running starts from a fresh plan so no old step status is reused.
      const fresh = buildPlan(parsed).workflow;
      if (!fresh) return;
      wf = fresh;
      setWorkflow(fresh);
    }
    runningRef.current = true;
    setRunning(true);
    setAuditNotice(null);
    setRecoveryNotice(null);
    setResumePrompt(false);
    clearCheckpoint(); // a fresh run replaces any older checkpoint
    setCheckpoint(null);
    setDecisions((prev) => prev.filter((d) => d.workflowId !== wf.workflowId));
    const outcome = await runWorkflow(wf, initialRunState(), { transactions, workflowId: wf.workflowId }, buildHooks());
    setCheckpoint(finalizeCheckpoint(outcome)); // failed -> keep for recovery; completed/blocked -> clear
    runningRef.current = false;
    setRunning(false);
  }

  /** CSV export goes through the same permission check and audit trail as a workflow step. */
  function handleExport() {
    if (!report) return;
    const d = checkPermissionFor(roleRef.current, "reports:export");
    record({
      workflowId: report.workflowId,
      action: "exportReportCsv",
      status: d.allowed ? "completed" : "blocked",
      permission: d.allowed ? "allowed" : "blocked",
      message: d.allowed ? `Exported ${csvFilename(report)} with ${report.transactions.length} rows.` : `CSV export blocked. ${d.reason}`,
    });
    if (d.allowed) downloadCsv(csvFilename(report), reportToCsv(report));
  }

  /** Back to a clean, preloaded dashboard between judge scenarios. The audit trail is deliberately kept. */
  function handleReset() {
    if (runningRef.current) return;
    requestId.current += 1; // ignore any reply still on its way
    interpretingRef.current = false;
    simRef.current = false;
    clearCheckpoint();
    setSimArmed(false);
    setCheckpoint(null);
    setResumePrompt(false);
    setRecoveryNotice(null);
    setAuditNotice(null);
    setParsed(null);
    setInterpreting(false);
    setWorkflow(null);
    setPlanIssues([]);
    setReport(null);
    setStatusMessage("");
    setDecisions([]);
    setFilters(DEFAULT_FILTERS);
    setRole("Analyst");
    roleRef.current = "Analyst";
    setView("overview");
    setResetCount((n) => n + 1);
    record({ workflowId: "system", action: "audit", status: "info", message: "Demo reset: dashboard, plan, report and checkpoint cleared. The audit trail was kept." });
  }

  async function handleGoal(text: string) {
    if (runningRef.current) return;
    const id = ++requestId.current;
    interpretingRef.current = true;
    setInterpreting(true);
    if (view !== "overview" && view !== "webintentos") setView("overview");
    const result = await interpretGoal(text);
    if (id !== requestId.current) return; // a newer request replaced this one
    const plan = buildPlan(result);
    setParsed(result);
    setWorkflow(plan.workflow);
    setPlanIssues(plan.issues);
    interpretingRef.current = false;
    setInterpreting(false);
    // A failed workflow is still recoverable after a new goal: keep it reachable from the banner.
    if (checkpoint && isResumable(checkpoint)) setResumePrompt(true);
    if (plan.workflow) {
      const n = plan.workflow.steps.length;
      const flagged = plan.restricted.length > 0 ? " It contains a restricted action." : "";
      record({
        workflowId: plan.workflow.workflowId,
        action: "plan",
        status: "planned",
        message: `Plan created with ${n} step${n === 1 ? "" : "s"} for: "${text.length > 100 ? text.slice(0, 100) + "…" : text}".${flagged}`,
      });
    }
  }

  const recovery: RecoveryUi = {
    checkpoint: running ? null : checkpoint,
    plan: recoveryPlan,
    simArmed,
    notice: recoveryNotice,
    onToggleSim: handleToggleSim,
    onRecover: handleRecover,
    onDiscard: handleDiscard,
  };

  return (
    <div className="flex h-dvh overflow-hidden">
      <Sidebar
        active={view}
        onNavigate={setView}
        role={role}
        onRoleChange={setRole}
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        onReset={handleReset}
        resetDisabled={running}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar active={view} role={role} onMenu={() => setMenuOpen(true)} />
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:overflow-hidden">
        <CommandBar key={resetCount} onSubmit={handleGoal} busy={interpreting || running} />
        {resumePrompt && checkpoint && (
          <ResumeBanner
            checkpoint={checkpoint}
            plan={recoveryPlan}
            running={running}
            onOpenPanel={() => setView("webintentos")}
            onResume={() => handleRecover(false)}
            onDiscard={handleDiscard}
          />
        )}

        <main className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          {view === "overview" && (
            <OverviewView
              rows={rows}
              metrics={metrics}
              groups={groups}
              filtered={filtered}
              onNavigate={setView}
              parsed={parsed}
              interpreting={interpreting}
              workflow={workflow}
              planIssues={planIssues}
              running={running}
              statusMessage={statusMessage}
              onRun={handleRun}
              hasReport={report !== null}
              role={role}
              decisions={decisions}
              audit={audit}
              auditNotice={auditNotice}
              onClearAudit={handleClearAudit}
              recovery={recovery}
            />
          )}
          {view === "transactions" && (
            <TransactionsView
              rows={rows}
              totalCount={transactions.length}
              metrics={metrics}
              groups={groups}
              filters={filters}
              onFiltersChange={setFilters}
              reasons={reasons}
              filtered={filtered}
            />
          )}
          {view === "reports" && (
            <ReportView report={report} onExport={handleExport} stale={!!report && !!workflow && report.workflowId !== workflow.workflowId} />
          )}
          {view === "webintentos" && (
            <WebIntentOSView
              parsed={parsed}
              busy={interpreting}
              workflow={workflow}
              planIssues={planIssues}
              running={running}
              statusMessage={statusMessage}
              onRun={handleRun}
              onNavigate={setView}
              hasReport={report !== null}
              role={role}
              decisions={decisions}
              audit={audit}
              auditNotice={auditNotice}
              onClearAudit={handleClearAudit}
              recovery={recovery}
            />
          )}
        </main>
        </div>
      </div>
    </div>
  );
}
