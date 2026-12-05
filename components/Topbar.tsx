"use client";

import { NAV_ITEMS } from "@/lib/nav";
import type { Role, ViewId } from "@/types/workflow";
import { MenuIcon } from "./Icons";

interface TopbarProps {
  active: ViewId;
  role: Role;
  onMenu: () => void;
}

export default function Topbar({ active, role, onMenu }: TopbarProps) {
  const item = NAV_ITEMS.find((n) => n.id === active)!;
  return (
    <header className="flex items-center gap-3 border-b border-[var(--line)] bg-[var(--surface)] px-4 py-4 sm:px-8">
      <button
        type="button"
        onClick={onMenu}
        className="rounded-md p-2 text-[var(--muted)] hover:bg-[var(--paper)] lg:hidden"
        aria-label="Open menu"
      >
        <MenuIcon />
      </button>

      <div className="min-w-0 flex-1">
        <h1 className="truncate text-xl font-semibold tracking-tight">{item.title}</h1>
        <p className="truncate text-sm text-[var(--muted)]">{item.subtitle}</p>
      </div>

      <span className="hidden rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-medium text-[var(--accent)] sm:inline">
        Sample data
      </span>
      <span className="rounded-full border border-[var(--line)] px-3 py-1 text-xs font-medium">
        {role}
      </span>
    </header>
  );
}
