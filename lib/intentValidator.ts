import type { Intent } from "@/types/workflow";

/**
 * Strict validator for any intent that did not come from our own rules
 * (for example, JSON returned by Gemini). Returns a clean Intent or null.
 * Unknown keys are dropped; unknown intent types are rejected (deny by default).
 */

const TYPES = ["investigate_failed_transactions", "delete_transactions", "unsupported"] as const;
const STATUSES = ["Success", "Failed", "Pending"] as const;

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function validateIntent(raw: unknown): Intent | null {
  if (!isObject(raw)) return null;
  const type = raw.type;
  if (typeof type !== "string" || !(TYPES as readonly string[]).includes(type)) return null;

  const intent: Intent = { type: type as Intent["type"] };

  if (raw.filters !== undefined && raw.filters !== null) {
    if (!isObject(raw.filters)) return null;
    const f = raw.filters;
    const filters: NonNullable<Intent["filters"]> = {};

    if (f.status !== undefined && f.status !== null) {
      if (typeof f.status !== "string" || !(STATUSES as readonly string[]).includes(f.status)) return null;
      filters.status = f.status as (typeof STATUSES)[number];
    }
    // The model may call it minAmount or minimumAmount; accept both, validate the number.
    const minRaw = f.minAmount ?? f.minimumAmount;
    if (minRaw !== undefined && minRaw !== null) {
      if (typeof minRaw !== "number" || !Number.isFinite(minRaw) || minRaw < 0 || minRaw > 100_000_000) return null;
      filters.minAmount = Math.round(minRaw);
    }
    if (f.lastDays !== undefined && f.lastDays !== null) {
      if (typeof f.lastDays !== "number" || !Number.isInteger(f.lastDays) || f.lastDays < 1 || f.lastDays > 365) return null;
      filters.lastDays = f.lastDays;
    }
    intent.filters = filters;
  }

  const output = raw.output ?? raw.requestedOutput;
  if (output !== undefined && output !== null) {
    if (output !== "report") return null;
    intent.output = "report";
  }

  if (typeof raw.message === "string") intent.message = raw.message.slice(0, 200);

  // An investigation always needs the Failed filter; fill it in rather than trust the model.
  if (intent.type === "investigate_failed_transactions") {
    intent.filters = { status: "Failed", minAmount: 0, ...intent.filters };
    intent.filters.status = "Failed";
    intent.output = "report";
  }
  return intent;
}
