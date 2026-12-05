// Run with:  node --experimental-strip-types tests/intent.test.ts   (Node 22+)
import { parseIntent } from "../lib/intentParser.ts";
import { validateIntent } from "../lib/intentValidator.ts";

let fail = 0;
function check(name: string, ok: boolean, extra = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name} ${extra}`);
  if (!ok) fail++;
}

const cases: [string, string, number | undefined, number | undefined][] = [
  ["Find failed transactions above ₹5,000, identify the main failure reason and prepare a report.", "investigate_failed_transactions", 5000, undefined],
  ["Analyze all failed transactions.", "investigate_failed_transactions", 0, undefined],
  ["Delete all failed transactions.", "delete_transactions", undefined, undefined],
  ["Show failed payments over Rs. 1.5 lakh", "investigate_failed_transactions", 150000, undefined],
  ["failed transactions above 5k in the last 7 days, make a report", "investigate_failed_transactions", 5000, 7],
  ["Why did payments fail over the past 30 days?", "investigate_failed_transactions", 0, 30],
  ["Analyze failed payments over 7 days", "investigate_failed_transactions", 0, undefined],
  ["Give me an overview of failed payments", "investigate_failed_transactions", 0, undefined],
  ["Find failed transactions under 5000", "unsupported", undefined, undefined],
  ["What is the weather in Chennai?", "unsupported", undefined, undefined],
  ["", "unsupported", undefined, undefined],
];
for (const [text, type, min, days] of cases) {
  const r = parseIntent(text);
  const ok =
    r.intent.type === type &&
    (min === undefined || r.intent.filters?.minAmount === min) &&
    (days === undefined || r.intent.filters?.lastDays === days) &&
    (type !== "investigate_failed_transactions" || days !== undefined || r.intent.filters?.lastDays === undefined);
  check(JSON.stringify(text.slice(0, 55)), ok, `-> ${r.intent.type} ${JSON.stringify(r.intent.filters ?? {})}`);
}

// Validator: deny by default
check("validator accepts good JSON", validateIntent({ intent: "x", type: "investigate_failed_transactions", filters: { status: "Failed", minimumAmount: 5000 }, requestedOutput: "report" })?.filters?.minAmount === 5000);
check("validator rejects unknown type", validateIntent({ type: "drop_database" }) === null);
check("validator rejects bad amount", validateIntent({ type: "investigate_failed_transactions", filters: { minAmount: "lots" } }) === null);
check("validator rejects negative amount", validateIntent({ type: "investigate_failed_transactions", filters: { minAmount: -1 } }) === null);
check("validator rejects non-objects", validateIntent("DELETE FROM tx") === null);
check("validator drops unknown keys", !("script" in (validateIntent({ type: "unsupported", script: "alert(1)" }) as object)));

console.log(fail ? `\n${fail} FAILED` : "\nAll passed");
process.exit(fail ? 1 : 0);
