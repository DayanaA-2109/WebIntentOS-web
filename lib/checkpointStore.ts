import type { Filters, RunState, Workflow, WorkflowStatus } from "@/types/workflow";
import { getBrowserStorage, type StorageLike } from "./audit";
import { validatePlan } from "./planValidator";
import type { RunOutcome } from "./workflowEngine";

/**
 * Phase 7: checkpoints. After every verified step the workflow and the results so far are saved
 * to localStorage (this browser only: there is no cross-device sync without a backend).
 * Anything read back is untrusted: it is validated, and recovery re-checks it against the data.
 */

export const CHECKPOINT_KEY = "webintentos.checkpoint.v1";

export interface Checkpoint {
  version: 1;
  workflow: Workflow;
  state: RunState;
  savedAt: string; // ISO
}

const STEP_STATUSES = ["pending", "running", "verified", "failed", "blocked", "skipped"];
const WORKFLOW_STATUSES: WorkflowStatus[] = ["planned", "running", "paused", "completed", "blocked", "failed"];
const INTENT_TYPES = ["investigate_failed_transactions", "delete_transactions", "unsupported"];
const FILTER_STATUSES = ["All", "Success", "Failed", "Pending"];

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const strOrNull = (x: unknown) => x === null || typeof x === "string";

function parseFilters(x: unknown): Filters | null {
  if (!isObj(x)) return null;
  const ok =
    typeof x.search === "string" &&
    FILTER_STATUSES.includes(x.status as string) &&
    typeof x.minAmount === "number" &&
    Number.isFinite(x.minAmount) &&
    x.minAmount >= 0 &&
    typeof x.failureReason === "string" &&
    strOrNull(x.dateFrom) &&
    strOrNull(x.dateTo);
  return ok ? (x as unknown as Filters) : null;
}

/** Returns a safe Checkpoint, or null if the data is not one. Never throws. */
export function parseCheckpoint(data: unknown): Checkpoint | null {
  try {
    if (!isObj(data) || data.version !== 1 || typeof data.savedAt !== "string") return null;
    const wf = data.workflow;
    if (!isObj(wf) || typeof wf.workflowId !== "string" || typeof wf.intentText !== "string") return null;
    if (!isObj(wf.intent) || !INTENT_TYPES.includes(wf.intent.type as string)) return null;
    if (!WORKFLOW_STATUSES.includes(wf.status as WorkflowStatus) || !Array.isArray(wf.steps)) return null;
    for (const s of wf.steps) {
      if (!isObj(s) || typeof s.id !== "string" || typeof s.action !== "string" || !isObj(s.input)) return null;
      if (!STEP_STATUSES.includes(s.status as string)) return null;
    }
    // The same rules as a new plan: registered actions, right permissions, valid inputs.
    if (!validatePlan(wf.steps as never).ok) return null;

    const st = data.state;
    if (!isObj(st)) return null;
    const filters = parseFilters(st.filters);
    if (!filters) return null;
    const state: RunState = {
      filters,
      groups: Array.isArray(st.groups) ? (st.groups as RunState["groups"]) : null,
      totals: isObj(st.totals) ? (st.totals as unknown as RunState["totals"]) : null,
      report: isObj(st.report) ? (st.report as unknown as RunState["report"]) : null,
      csv: isObj(st.csv) ? (st.csv as unknown as RunState["csv"]) : null,
    };
    return { version: 1, workflow: wf as unknown as Workflow, state, savedAt: data.savedAt };
  } catch {
    return null;
  }
}

export function makeCheckpoint(workflow: Workflow, state: RunState, now: () => string = () => new Date().toISOString()): Checkpoint {
  return { version: 1, workflow, state, savedAt: now() };
}

/** Saves a checkpoint. `persisted` is false if localStorage is unavailable; the checkpoint still works in memory. */
export function saveCheckpoint(
  workflow: Workflow,
  state: RunState,
  storage: StorageLike | null = getBrowserStorage(),
  now?: () => string
): { checkpoint: Checkpoint; persisted: boolean } {
  const checkpoint = makeCheckpoint(workflow, state, now);
  if (!storage) return { checkpoint, persisted: false };
  try {
    storage.setItem(CHECKPOINT_KEY, JSON.stringify(checkpoint));
    return { checkpoint, persisted: true };
  } catch {
    return { checkpoint, persisted: false };
  }
}

export function clearCheckpoint(storage: StorageLike | null = getBrowserStorage()): void {
  try {
    storage?.removeItem(CHECKPOINT_KEY);
  } catch {
    /* nothing to do */
  }
}

/** Loads and validates the saved checkpoint. A corrupt one is removed so it cannot trip the app again. */
export function loadCheckpoint(storage: StorageLike | null = getBrowserStorage()): Checkpoint | null {
  if (!storage) return null;
  let raw: string | null = null;
  try {
    raw = storage.getItem(CHECKPOINT_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  let parsed: Checkpoint | null = null;
  try {
    parsed = parseCheckpoint(JSON.parse(raw));
  } catch {
    parsed = null;
  }
  if (!parsed) clearCheckpoint(storage);
  return parsed;
}

/** A workflow that stopped part-way (failed, paused, or interrupted by a refresh) can be recovered. */
export function isResumable(cp: Checkpoint | null): boolean {
  return !!cp && (cp.workflow.status === "running" || cp.workflow.status === "failed" || cp.workflow.status === "paused");
}

/**
 * Called once a run ends. A failed run keeps its checkpoint so it can be recovered;
 * a completed or blocked run has nothing left to recover, so the checkpoint is removed.
 */
export function finalizeCheckpoint(
  outcome: RunOutcome,
  storage: StorageLike | null = getBrowserStorage(),
  now?: () => string
): Checkpoint | null {
  if (outcome.workflow.status === "failed") return saveCheckpoint(outcome.workflow, outcome.state, storage, now).checkpoint;
  clearCheckpoint(storage);
  return null;
}
