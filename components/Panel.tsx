interface PanelProps {
  title: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}

export default function Panel({ title, hint, children, className = "" }: PanelProps) {
  return (
    <section
      className={`min-w-0 rounded-xl border border-[var(--line)] bg-[var(--surface)] ${className}`}
    >
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-[var(--line)] px-5 py-3.5">
        <h2 className="text-sm font-semibold">{title}</h2>
        {hint && <p className="min-w-0 break-words text-xs text-[var(--muted)]">{hint}</p>}
      </header>
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  );
}
