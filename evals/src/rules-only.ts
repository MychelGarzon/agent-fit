/**
 * Test a, rules only: the expected profile of each case goes straight into recommend().
 * No LLM, no network, no API key, no .env. Safe to run in CI.
 *
 *   node src/rules-only.ts
 *
 * Exits 1 if any case disagrees with its label, or if the cases file is invalid.
 * For needs_info cases it also checks that the questions asked are the expected ones.
 * Labels are still "unreviewed" drafts, so a failure here means the rules and a draft label
 * disagree. It does not say which one is wrong.
 */
import { recommend } from "@agent-fit/core";
import { loadCases } from "./cases.ts";

const cases = loadCases(new URL("../cases.json", import.meta.url));

interface Row { id: string; expected: string; got: string; ok: boolean; note: string }
const rows: Row[] = cases.map((c) => {
  const r = recommend(c.profile);
  const got = r.approach;
  const asked = r.approach === "needs_info" ? r.questions.map((q) => q.field).sort() : [];
  const wanted = [...(c.expectedQuestions ?? [])].sort();
  const questionsOk = c.expected !== "needs_info" || JSON.stringify(asked) === JSON.stringify(wanted);
  const note = c.expected === "needs_info" && !questionsOk ? `asked [${asked.join(", ")}], expected [${wanted.join(", ")}]` : "";
  return { id: c.id, expected: c.expected, got, ok: got === c.expected && questionsOk, note };
});

const w = Math.max(...rows.map((r) => r.id.length));
console.log("Test a: rules only (expected profile in, approach out)\n");
for (const r of rows) {
  console.log(`${r.ok ? "ok  " : "FAIL"} ${r.id.padEnd(w)}  expected ${r.expected.padEnd(22)} got ${r.got}${r.note ? `  (${r.note})` : ""}`);
}
const passed = rows.filter((r) => r.ok).length;
const decidable = rows.filter((r) => r.expected !== "needs_info");
const decidableOk = decidable.filter((r) => r.ok).length;
const unreviewed = cases.filter((c) => c.label.status === "unreviewed").length;
console.log(`\n${passed}/${rows.length} cases match their label (decidable cases: ${decidableOk}/${decidable.length}).`);
console.log(`${unreviewed}/${cases.length} labels are still unreviewed drafts.`);
if (passed !== rows.length) process.exit(1);
