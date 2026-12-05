"use client";

import { useState } from "react";
import type { AuditEvent, Role } from "@/types/workflow";
import Panel from "./Panel";

interface AuditLogProps {
  events: AuditEvent[]; // oldest first
  role: Role;
  onClear: () => void;
  notice: string | null; // result of the last clear attempt
  limit?: number; // rows shown before "Show all"
  onOpenFull?: () => void; // Overview: link to the full trail
}

type FilterId = "all" | "blocked" | "problems";

const STATUS_STYLE: Record<AuditEvent["status"], string> = {
  planned: "bg-[var(--accent-soft)] text-[var(--accent)]",
  started: "bg-[var(--paper)] text-[var(--muted)]",
  completed: "bg-[var(--ok-soft)] text-[var(--ok)]",
  failed: "bg-[var(--bad-soft)] text-[var(--bad)]",
  blocked: "bg-[var(--bad-soft)] text-[var(--bad)]",
  recovered: "bg-[var(--warn-soft)] text-[var(--warn)]",
  info: "bg-[var(--paper)] text-[var(--muted)]",
};

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

export default function AuditLog({ events, role, onClear, notice, limit = 12, onOpenFull }: AuditLogProps) {
  const [filter, setFilter] = useState<FilterId>("all");
  const [showAll, setShowAll] = useState(false);

  const newestFirst = [...events].reverse();
  const filtered = newestFirst.filter((e) =>
    filter === "all" ? true : filter === "blocked" ? e.status === "blocked" : e.status === "blocked" || e.status === "failed"
  );
  const shown = showAll ? filtered : filtered.slice(0, limit);
  const blockedTotal = events.filter((e) => e.status === "blocked").length;

  const filters: { id: FilterId; label: string }[] = [
    { id: "all", label: `All (${events.length})` },
    { id: "blocked", label: `Blocked (${blockedTotal})` },
    { id: "problems", label: "Blocked and failed" },
  ];

  return (
    <Panel title="Audit trail" hint={events.length === 0 ? "Nothing recorded yet" : `${events.length} event${events.length === 1 ? "" : "s"} · newest first`}>
      {events.length === 0 ? (
        <p className="text-sm text-[var(--muted)]">
          Every planned, blocked, completed and failed action is listed here with a timestamp and the
          reason. It is kept in this browser, so it survives a refresh.
        </p>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {filters.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  filter === f.id
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--line)] text-[var(--muted)] hover:border-[var(--accent)]"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {shown.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">No events match this filter.</p>
          ) : (
            <ol className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
              {shown.map((e) => (
                <li key={e.id} className="rounded-lg border border-[var(--line)] p-3">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold capitalize ${STATUS_STYLE[e.status]}`}>
                      {e.status}
                    </span>
                    <span className="text-sm font-medium">{e.action ?? "event"}</span>
                    <time dateTime={e.timestamp} className="ml-auto text-xs text-[var(--muted)]">
                      {time(e.timestamp)}
                    </time>
                  </div>
                  <p className="mt-1 text-sm">{e.message}</p>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    {e.workflowId}
                    {e.stepId ? ` · ${e.stepId}` : ""}
                    {e.role ? ` · ${e.role}` : ""}
                    {e.permission ? ` · permission ${e.permission}` : ""}
                  </p>
                </li>
              ))}
            </ol>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-3">
            {filtered.length > limit && !showAll && (
              <button type="button" onClick={() => setShowAll(true)} className="text-sm font-medium text-[var(--accent)] hover:underline">
                Show all {filtered.length}
              </button>
            )}
            {onOpenFull && (
              <button type="button" onClick={onOpenFull} className="text-sm font-medium text-[var(--accent)] hover:underline">
                Open the full audit trail
              </button>
            )}
          </div>
        </>
      )}

      {!onOpenFull && (
        <div className="mt-4 border-t border-[var(--line)] pt-4">
          <button
            type="button"
            onClick={onClear}
            disabled={events.length === 0 && role === "Admin"}
            className="rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-semibold hover:border-[var(--bad)] hover:text-[var(--bad)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Clear audit trail
          </button>
          <span className="ml-3 text-xs text-[var(--muted)]">Needs settings:manage (Admin only)</span>
          {notice && (
            <p role="status" className="mt-2 text-sm text-[var(--muted)]">
              {notice}
            </p>
          )}
        </div>
      )}
    </Panel>
  );
}
