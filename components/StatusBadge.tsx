import type { TransactionStatus } from "@/types/workflow";

const STYLES: Record<TransactionStatus, string> = {
  Success: "bg-[var(--ok-soft)] text-[var(--ok)]",
  Failed: "bg-[var(--bad-soft)] text-[var(--bad)]",
  Pending: "bg-[var(--warn-soft)] text-[var(--warn)]",
};

export default function StatusBadge({ status }: { status: TransactionStatus }) {
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${STYLES[status]}`}>
      {status}
    </span>
  );
}
