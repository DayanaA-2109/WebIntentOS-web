import type { Intent, ParsedIntent } from "@/types/workflow";

/**
 * Deterministic intent parser. No network, no model: same sentence => same result.
 * This is the path the demo depends on. Gemini (optional) is only asked about
 * sentences this parser does not understand.
 */

const MAX_LEN = 300;

const FAIL_WORDS = /\b(fail(?:ed|ure|ures|ing|s)?|unsuccessful|didn'?t go through)\b/i;
const ACTION_WORDS =
  /\b(report|analy[sz]e|analysis|investigate|investigation|find|identify|why|reasons?|causes?|summari[sz]e|review|show|list|check|prepare|diagnose)\b/i;
const TXN_WORDS = /\b(transactions?|payments?|txns?|records?|rows?|data|entries)\b/i;
const DELETE_WORDS = /\b(delete|remove|erase|purge|wipe|destroy)\b/i;

// An amount like "5000", "5,000", "₹5,000", "Rs. 5k", "1.5 lakh".
// The lookahead stops "over 7 days" from being read as an amount.
const NUM = String.raw`(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|lakhs?|lacs?)?(?![\d,]|\.\d|\s*(?:days?|weeks?|months?|hours?)\b)`;
const ABOVE = new RegExp(
  String.raw`(?:\b(?:above|over|greater than|more than|higher than|exceeding|exceeds|at least|minimum of|minimum|min)\b|>=|≥|>)\s*${NUM}`,
  "i"
);
const BELOW = new RegExp(
  String.raw`(?:\b(?:below|under|less than|lower than|beneath)\b|<=|≤|<)\s*${NUM}`,
  "i"
);

export const SUPPORTED_HINT =
  'Try: "Find failed transactions above ₹5,000, identify the main failure reason and prepare a report."';

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

function toAmount(num: string, unit?: string): number | null {
  const base = parseFloat(num.replace(/,/g, ""));
  if (!Number.isFinite(base)) return null;
  const u = (unit ?? "").toLowerCase();
  const mult = u === "k" || u === "thousand" ? 1_000 : u.startsWith("lakh") || u.startsWith("lac") ? 100_000 : 1;
  const value = Math.round(base * mult);
  return value >= 0 && value <= 100_000_000 ? value : null;
}

function extractLastDays(text: string): number | null {
  const n = text.match(/\b(?:last|past|previous)\s+(\d{1,3})\s+days?\b/i);
  if (n) {
    const d = Number(n[1]);
    return d >= 1 && d <= 365 ? d : null;
  }
  if (/\b(?:last|past|this)\s+week\b/i.test(text)) return 7;
  if (/\b(?:last|past|this)\s+month\b/i.test(text)) return 30;
  if (/\btoday\b/i.test(text)) return 1;
  return null;
}

function result(text: string, intent: Intent, notes: string[]): ParsedIntent {
  return { text, intent, source: "rules", notes, at: new Date().toISOString() };
}

function unsupported(text: string, message: string): ParsedIntent {
  return result(text, { type: "unsupported", message }, []);
}

export function parseIntent(input: string): ParsedIntent {
  const text = input.trim().slice(0, MAX_LEN);
  if (!text) return unsupported(text, `Type a goal first. ${SUPPORTED_HINT}`);

  const mentionsFail = FAIL_WORDS.test(text);
  const mentionsTxn = TXN_WORDS.test(text);

  // 1. Destructive requests are recognised first so they can never be mistaken for analysis.
  if (DELETE_WORDS.test(text) && (mentionsTxn || mentionsFail)) {
    const status = mentionsFail ? ("Failed" as const) : undefined;
    return result(
      text,
      {
        type: "delete_transactions",
        filters: status ? { status } : {},
        message: "Deleting transactions is a restricted action.",
      },
      [
        "Goal: delete transactions",
        status ? "Scope: failed transactions" : "Scope: all transactions",
        "This is a destructive action and is not on the allowed list.",
      ]
    );
  }

  // 2. Failed-payment investigation (the main supported intent).
  if (mentionsFail && (ACTION_WORDS.test(text) || mentionsTxn)) {
    const below = text.match(BELOW);
    if (below) {
      return unsupported(
        text,
        'Only minimum amounts are supported for now, such as "above ₹5,000". Maximum amounts are not.'
      );
    }

    const notes = ["Goal: investigate failed payments", "Status filter: Failed"];
    const filters: NonNullable<Intent["filters"]> = { status: "Failed", minAmount: 0 };

    const above = text.match(ABOVE);
    if (above) {
      const amount = toAmount(above[1], above[2]);
      if (amount !== null) {
        filters.minAmount = amount;
        notes.push(`Amount filter: ${rupees(amount)} or more`);
      }
    }
    if (filters.minAmount === 0) notes.push("Amount filter: none (all amounts)");

    const days = extractLastDays(text);
    if (days !== null) {
      filters.lastDays = days;
      notes.push(`Date window: last ${days} day${days === 1 ? "" : "s"}`);
    }

    notes.push("Output: report with the main failure reason");
    return result(text, { type: "investigate_failed_transactions", filters, output: "report" }, notes);
  }

  // 3. Anything else: ask the user to rephrase. Never guess.
  return unsupported(
    text,
    `I can investigate failed payments and prepare a report, but I did not understand that request. ${SUPPORTED_HINT}`
  );
}
