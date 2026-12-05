"use client";

import { useState } from "react";
import { EXAMPLE_PROMPTS } from "@/lib/nav";
import { SparkIcon } from "./Icons";

interface CommandBarProps {
  onSubmit: (text: string) => void;
  busy?: boolean;
}

export default function CommandBar({ onSubmit, busy = false }: CommandBarProps) {
  const [text, setText] = useState("");
  const canSubmit = !busy && text.trim().length > 0;

  function submit() {
    if (canSubmit) onSubmit(text.trim());
  }

  return (
    <section
      aria-label="Intent command center"
      className="border-b border-[var(--line)] bg-[var(--surface)] px-4 pb-5 pt-4 sm:px-8"
    >
      <label htmlFor="intent-input" className="mb-2 block text-sm font-medium">
        What do you want to get done?
      </label>

      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <SparkIcon className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--accent)]" />
          <input
            id="intent-input"
            value={text}
            maxLength={300}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submit();
            }}
            placeholder="Describe your goal in plain words"
            className="w-full rounded-lg border border-[var(--line)] bg-[var(--paper)] py-3 pl-10 pr-3 text-base sm:text-sm placeholder:text-[var(--muted)] focus:border-[var(--accent)]"
          />
        </div>
        <button
          type="button"
          disabled={!canSubmit}
          onClick={submit}
          className="rounded-lg bg-[var(--accent)] px-5 py-3 text-sm font-semibold text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy ? "Reading…" : "Create plan"}
        </button>
      </div>

      <div className="mt-3 flex gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
        {EXAMPLE_PROMPTS.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setText(p)}
            className="max-w-[16rem] shrink-0 truncate rounded-full sm:max-w-full border border-[var(--line)] px-3 py-1 text-xs text-[var(--muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
            title={p}
          >
            {p}
          </button>
        ))}
      </div>
    </section>
  );
}
