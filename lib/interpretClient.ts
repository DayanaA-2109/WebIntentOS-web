import type { ParsedIntent } from "@/types/workflow";
import { parseIntent } from "./intentParser";
import { validateIntent } from "./intentValidator";

/**
 * Rules first, Gemini second.
 * 1. The deterministic parser handles every supported phrase instantly and offline.
 * 2. Only if it does not understand the sentence do we ask the optional Gemini route.
 * 3. Gemini's answer is validated again here; anything invalid falls back to the rules result.
 */
export async function interpretGoal(text: string): Promise<ParsedIntent> {
  const rules = parseIntent(text);
  if (rules.intent.type !== "unsupported") return rules;
  if (!text.trim()) return rules;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch("/api/interpret", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal: controller.signal,
    });
    if (!res.ok) return rules;
    const data = await res.json();
    if (!data?.available) return rules;

    const intent = validateIntent(data.intent);
    if (!intent || intent.type === "unsupported") return rules;

    const notes = [
      "Interpreted by Gemini, then checked against the allowed intent list",
      intent.type === "investigate_failed_transactions"
        ? "Goal: investigate failed payments"
        : "Goal: delete transactions (restricted)",
    ];
    if (intent.filters?.minAmount) {
      notes.push(`Amount filter: ₹${intent.filters.minAmount.toLocaleString("en-IN")} or more`);
    }
    if (intent.filters?.lastDays) notes.push(`Date window: last ${intent.filters.lastDays} days`);

    return { text: text.trim().slice(0, 300), intent, source: "gemini", notes, at: new Date().toISOString() };
  } catch {
    return rules; // offline, timeout or route missing: the demo keeps working
  } finally {
    clearTimeout(timer);
  }
}
