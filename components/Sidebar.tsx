"use client";

import { useEffect } from "react";
import { NAV_ITEMS } from "@/lib/nav";
import type { Role, ViewId } from "@/types/workflow";
import {
  CloseIcon,
  IntentIcon,
  OverviewIcon,
  ReportsIcon,
  TransactionsIcon,
} from "./Icons";

const ICONS: Record<ViewId, (p: React.SVGProps<SVGSVGElement>) => React.JSX.Element> = {
  overview: OverviewIcon,
  transactions: TransactionsIcon,
  reports: ReportsIcon,
  webintentos: IntentIcon,
};

interface SidebarProps {
  active: ViewId;
  onNavigate: (id: ViewId) => void;
  role: Role;
  onRoleChange: (role: Role) => void;
  open: boolean; // mobile drawer
  onClose: () => void;
  onReset: () => void;
  resetDisabled: boolean;
}

export default function Sidebar({
  active,
  onNavigate,
  role,
  onRoleChange,
  open,
  onClose,
  onReset,
  resetDisabled,
}: SidebarProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <>
      {/* Mobile overlay */}
      <div
        className={`fixed inset-0 z-30 bg-black/50 transition-opacity lg:hidden ${
          open ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        aria-label="Primary"
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-[var(--ink)] text-white overflow-y-auto transition-[transform,visibility] lg:visible lg:static lg:translate-x-0 ${
          open ? "visible translate-x-0" : "invisible -translate-x-full"
        }`}
      >
        {/* Brand */}
        <div className="flex items-center justify-between px-5 pb-6 pt-6">
          <div>
            <p className="text-lg font-semibold tracking-tight">PayFlow</p>
            <p className="text-xs text-white/60">Intelligence</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-white/70 hover:bg-white/10 lg:hidden"
            aria-label="Close menu"
          >
            <CloseIcon />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 px-3">
          <ul className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = ICONS[item.id];
              const isActive = item.id === active;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate(item.id);
                      onClose();
                    }}
                    aria-current={isActive ? "page" : undefined}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                      isActive
                        ? "bg-[var(--accent)] text-white"
                        : "text-white/70 hover:bg-white/10 hover:text-white"
                    }`}
                  >
                    <Icon />
                    {item.label}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        {/* Role switcher: drives permission checks from Phase 6 onward */}
        <div className="border-t border-[var(--ink-line)] px-5 py-5">
          <p className="mb-2 text-xs text-white/60">Signed in as</p>
          <div
            role="radiogroup"
            aria-label="Demo role"
            className="grid grid-cols-2 rounded-lg bg-[var(--ink-2)] p-1"
          >
            {(["Analyst", "Admin"] as Role[]).map((r) => (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={role === r}
                onClick={() => onRoleChange(r)}
                className={`rounded-md px-2 py-1.5 text-sm font-medium transition-colors ${
                  role === r
                    ? "bg-white text-[var(--ink)]"
                    : "text-white/70 hover:text-white"
                }`}
              >
                {r}
              </button>
            ))}
          </div>
          <p className="mt-3 text-xs leading-relaxed text-white/50">
            Demo roles. Real systems enforce permissions on the server.
          </p>
          <button
            type="button"
            disabled={resetDisabled}
            onClick={() => {
              onReset();
              onClose();
            }}
            className="mt-3 w-full rounded-lg border border-[var(--ink-line)] px-3 py-2 text-sm font-medium text-white/80 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Reset demo
          </button>
        </div>
      </aside>
    </>
  );
}
