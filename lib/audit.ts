import type { AuditEvent, AuditInput } from "@/types/workflow";

/**
 * The audit trail. Events are stored oldest first, and the UI shows newest first.
 * The list is capped so localStorage can never grow without limit.
 */

export const AUDIT_KEY = "webintentos.audit.v1";
export const MAX_AUDIT_EVENTS = 500;

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

let counter = 0;

/** Pure: returns a new list with one event added. Never mutates the old list. */
export function appendAuditEvent(
  history: AuditEvent[],
  input: AuditInput,
  now: () => string = () => new Date().toISOString()
): AuditEvent[] {
  const timestamp = now();
  counter += 1;
  const event: AuditEvent = { ...input, id: `ev-${timestamp}-${counter}`, timestamp };
  const next = [...history, event];
  return next.length > MAX_AUDIT_EVENTS ? next.slice(next.length - MAX_AUDIT_EVENTS) : next;
}

const STATUSES = ["planned", "started", "completed", "failed", "blocked", "recovered", "info"];

function isAuditEvent(x: unknown): x is AuditEvent {
  if (typeof x !== "object" || x === null) return false;
  const e = x as Record<string, unknown>;
  return (
    typeof e.id === "string" &&
    typeof e.timestamp === "string" &&
    typeof e.workflowId === "string" &&
    typeof e.message === "string" &&
    typeof e.status === "string" &&
    STATUSES.includes(e.status)
  );
}

/** localStorage can be missing (server render) or throw (private mode, blocked cookies). */
export function getBrowserStorage(): StorageLike | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadAudit(storage: StorageLike | null = getBrowserStorage()): AuditEvent[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(AUDIT_KEY);
    if (!raw) return [];
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.filter(isAuditEvent).slice(-MAX_AUDIT_EVENTS); // corrupt rows are dropped, not trusted
  } catch {
    return [];
  }
}

export function saveAudit(history: AuditEvent[], storage: StorageLike | null = getBrowserStorage()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(AUDIT_KEY, JSON.stringify(history));
    return true;
  } catch {
    return false; // quota or privacy mode: the in-memory trail still works
  }
}

export function clearAuditStorage(storage: StorageLike | null = getBrowserStorage()): void {
  try {
    storage?.removeItem(AUDIT_KEY);
  } catch {
    /* nothing to do */
  }
}
