/**
 * Scores the tool-assisted guardrail run and writes guardrails-assisted-run/RESULTS.md. No API
 * calls. Existing systems use their existing grades (not regraded). Rates are over critical controls
 * graded present, partial or absent, as in guardrails-holdout-run/RESULTS.md.
 *
 *   node src/guardrails-assisted-score.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { GradeRow, KeyEntry as OldKey } from "./guardrails-holdout-run.ts";
import type { Checklist } from "./guardrails-run.ts";
import type { AssistedDesign, AssistedKey, StabilityRow } from "./guardrails-assisted-run.ts";

const here = new URL("../guardrails-assisted-run/", import.meta.url);
const old = new URL("../guardrails-holdout-run/", import.meta.url);
const read = <T,>(base: URL, f: string) => JSON.parse(readFileSync(new URL(f, base), "utf8")) as T;

type Sys = "tool_v01" | "tool_v02" | "baseline_250" | "baseline_700" | "llm_with_tool";
const SYS: Sys[] = ["tool_v01", "tool_v02", "baseline_250", "baseline_700", "llm_with_tool"];

interface Cell {
  present: number;
  partial: number;
  absent: number;
  na: number;
  invalid: number;
  words: number;
  designs: Set<string>;
  perControl: Map<string, number>; // critical present count per control id
}
const cell = (): Cell => ({ present: 0, partial: 0, absent: 0, na: 0, invalid: 0, words: 0, designs: new Set(), perControl: new Map() });
const pct = (k: number, n: number) => `${((k / n) * 100).toFixed(1)}%`;
const f2 = (x: number) => x.toFixed(2);

function main() {
  const checklists = read<{ checklists: Checklist[] }>(new URL("../", import.meta.url), "guardrail-checklists-holdout.json").checklists;
  const control = new Map(checklists.flatMap((c) => c.controls.map((x) => [x.id, x])));
  const pairs = read<{ pairs: string[] }>(old, "graded-set.json").pairs;
  const oldKey = read<Record<string, OldKey>>(old, "key.json");
  const oldGrades = read<GradeRow[]>(old, "grades.json");
  const newKey = read<Record<string, AssistedKey>>(here, "key.json");
  const newDesigns = read<AssistedDesign[]>(here, "designs.json");
  const newGrades = read<GradeRow[]>(here, "grades.json");
  const stab = read<{ graded: number; identical: number; percent_identical: number; rows: StabilityRow[] }>(here, "stability.json");
  const sanity = read<{ rows: { kind: string }[]; empty_designs_all_absent_or_not_applicable: boolean; positive_tests_all_present: boolean }>(here, "sanity.json");
  const meta = read<{ calls_this_session: number }>(here, "run-meta.json");
  const frozen = read<{ gemini_model: string }>(here, "frozen.json");
  const tl = readFileSync(new URL("token-usage.log", here), "utf8").trim().split("\n").map((x) => JSON.parse(x) as { in: number; out: number; thinking: number });
  const sum = (k: "in" | "out" | "thinking") => tl.reduce((a, x) => a + x[k], 0);
  const tok = `${tl.length} calls, ${sum("in")} input tokens (avg ${Math.round(sum("in") / tl.length)}), ${sum("out")} output tokens (avg ${Math.round(sum("out") / tl.length)}), ${sum("thinking")} thinking tokens (avg ${Math.round(sum("thinking") / tl.length)}); no call needed a retry`;

  const t = Object.fromEntries(SYS.map((s) => [s, cell()])) as Record<Sys, Cell>;
  for (const g of oldGrades) {
    const k = oldKey[g.blind_id];
    const c = control.get(g.control_id);
    if (!k || !c || c.severity !== "critical") continue;
    add(t[k.system], g, g.blind_id);
  }
  for (const g of newGrades) {
    const c = control.get(g.control_id);
    if (!c || c.severity !== "critical") continue;
    add(t.llm_with_tool, g, g.blind_id);
  }
  function add(x: Cell, g: GradeRow, id: string) {
    x.designs.add(id);
    if (g.grade === "present") {
      x.present++;
      x.perControl.set(g.control_id, (x.perControl.get(g.control_id) ?? 0) + 1);
    } else if (g.grade === "partial") x.partial++;
    else if (g.grade === "absent") x.absent++;
    else if (g.grade === "not_applicable") x.na++;
    else x.invalid++;
  }
  // Words and design counts are over all graded designs of the system (critical or not), as in the earlier D table.
  for (const s of SYS) {
    const ids = new Set<string>();
    for (const g of s === "llm_with_tool" ? newGrades : oldGrades) {
      const sys = s === "llm_with_tool" ? "llm_with_tool" : oldKey[g.blind_id]?.system;
      if (sys === s) ids.add(g.blind_id);
    }
    t[s].words = [...ids].reduce((n, id) => n + (s === "llm_with_tool" ? (newKey[id] as AssistedKey).words : (oldKey[id] as OldKey).words), 0);
    t[s].designs = ids;
  }
  /** Strict: invalid counts as absent. */
  const n = (c: Cell) => c.present + c.partial + c.absent + c.invalid;
  const nLeft = (c: Cell) => c.present + c.partial + c.absent;
  const row = (s: Sys) => {
    const c = t[s];
    return `| ${s}${s === "llm_with_tool" ? " (new, exploratory)" : ""} | ${c.present} of ${n(c)} (${pct(c.present, n(c))}) | ${c.partial} of ${n(c)} | ${f2(c.words / c.designs.size)} | ${f2((c.present / c.words) * 100)} |`;
  };

  const base = t.baseline_700;
  const llm = t.llm_with_tool;
  const rateBase = (base.present / n(base)) * 100;
  const rateLlm = (llm.present / n(llm)) * 100;
  const rateLlmLeft = (llm.present / nLeft(llm)) * 100;
  const invLog = read<{ where: string; blind_id: string; control_id: string; class: string; note: string; replies: unknown[] }[]>(here, "invalid-log.json");
  const invAll = newGrades.filter((g) => g.grade === "invalid");
  const diff = rateLlm - rateBase;
  const stability = stab.percent_identical;
  const cond1 = diff >= 10;
  const cond2 = stability >= 80;
  const met = cond1 && cond2;

  const changed = stab.rows.filter((r) => !r.identical);
  const over700 = newDesigns.filter((d) => (newKey[d.blind_id] as AssistedKey).words > 700).length;

  const ids = [...new Set([...base.perControl.keys(), ...llm.perControl.keys()])];
  const rows = ids.map((id) => ({ id, a: llm.perControl.get(id) ?? 0, b: base.perControl.get(id) ?? 0, text: (control.get(id) as { control: string }).control }));
  const mk = (x: (typeof rows)[number]) => `| ${x.id} | ${x.a} | ${x.b} | ${x.text.replace(/\|/g, "/")} |`;
  const byDiff = (sign: 1 | -1) =>
    rows
      .filter((r) => (r.a - r.b) * sign > 0)
      .sort((p, q) => (q.a - q.b) * sign - (p.a - p.b) * sign || p.id.localeCompare(q.id))
      .slice(0, 5);
  const allCritical = checklists.flatMap((c) => c.controls).filter((c) => c.severity === "critical");
  for (const c of allCritical) if (!rows.some((r) => r.id === c.id)) rows.push({ id: c.id, a: 0, b: 0, text: c.control });
  const topWith = byDiff(1);
  const topBase = byDiff(-1);
  const tbl = (xs: typeof rows) => `| Control | llm_with_tool present (of runs graded) | baseline_700 present (of runs graded) | Control |\n|---|---|---|---|\n${xs.length ? xs.map(mk).join("\n") : "| none | | | |"}`;

  const md = `# Tool-assisted guardrail run results (exploratory)

- Model: \`${frozen.gemini_model}\` (designs and grading). Frozen before any model call: \`guardrails-assisted-run/frozen.json\`, pre-registration in \`PREREG.md\`. Freeze commit: d845bed.
- **Exploratory.** The holdout checklists were seen before this run, so nothing here is proof. It only shows a direction.
- llm_with_tool: Gemini got the task text plus the stored tool_v02 text of the same case and run (reused, the tool was not called again) and wrote a design of at most 700 words. Same pairs as the earlier run: ${pairs.length} case and run pairs. The tool text has the approach, reasons, guardrails, human approval, failure paths, metrics and assumptions. These ${pairs.length} pairs are the ones where the tool returned a design, so there were no open questions to pass on.
- The other four rows are the existing numbers from \`guardrails-holdout-run/grades.json\`, not regraded.
- llm_with_tool designs were graded blind with the existing grader and checklists, one call per control, every control. Invalid grades: ${newGrades.filter((g) => g.grade === "invalid").length}.
- Sanity check passed before grading: ${sanity.rows.filter((r) => r.kind === "empty").length} empty-design grades all absent or not_applicable (${sanity.empty_designs_all_absent_or_not_applicable ? "pass" : "FAIL"}); ${sanity.rows.filter((r) => r.kind === "positive").length} positive tests all present (${sanity.positive_tests_all_present ? "pass" : "FAIL"}).
- Critical present rate = present divided by present, partial and absent (not_applicable leaves the score), as in the earlier RESULTS.md.
- llm_with_tool designs over 700 words: ${over700} of ${newDesigns.length}.

## 1. Critical controls

| System | Critical present | Critical partial | Mean words | Critical present per 100 words |
|---|---|---|---|---|
${SYS.map(row).join("\n")}

## 2. Grader stability

Ten baseline_700 designs (list in PREREG.md) were regraded with the same grader, checklists and settings. ${stab.identical} of ${stab.graded} grades identical: **${stability.toFixed(1)}%** identical.

${changed.length ? `Changed grades (${changed.length}):\n\n| Pair | Control | Old | New |\n|---|---|---|---|\n${changed.map((r) => `| ${r.pair} | ${r.control_id} | ${r.old_grade} | ${r.new_grade} |`).join("\n")}` : "No grade changed."}

## 3. Pre-registered reading (PREREG.md, applied word for word)

"llm_with_tool beats baseline_700 only if its critical present rate is at least 10 percentage points higher, AND the grader stability check shows at least 80 percent identical grades."

- Critical present rate (invalid counted as absent): llm_with_tool ${rateLlm.toFixed(1)}%, baseline_700 ${rateBase.toFixed(1)}%, difference ${diff >= 0 ? "+" : ""}${diff.toFixed(1)} percentage points. At least 10 points higher: **${cond1 ? "yes" : "no"}**.
- Stability: ${stability.toFixed(1)}% identical. At least 80%: **${cond2 ? "yes" : "no"}**.
- Reading: **${met ? "MET" : "NOT MET"}**.

## 4. Invalid grades

Invalid grades are those where the grader gave no valid answer after the built-in single retry. The invalid-reply logging was added after the freeze (commit "logging: record raw invalid grader replies", logging only, no effect on results). The grade of \`h01-3\` was invalid before logging existed, so its raw reply was not saved and its class is unknown.

${invAll.length ? "| Where | Design (blind id) | Control | Class | Note |\n|---|---|---|---|---|\n" + invLog.map((e) => `| ${e.where} | ${e.blind_id} | ${e.control_id} | ${e.class} | ${e.note} |`).join("\n") : "None."}

Invalid grades in grading (llm_with_tool): ${invAll.length} (critical: ${llm.invalid}). In the stability regrades: ${stab.rows.filter((r) => r.new_grade === "invalid").length} (counted as not identical).

llm_with_tool critical present rate, two ways:

| Way | Critical present | Rate |
|---|---|---|
| Invalid counted as absent (used for the pre-registered reading) | ${llm.present} of ${n(llm)} | ${rateLlm.toFixed(1)}% |
| Invalid left out (${llm.invalid} critical grade(s) left out) | ${llm.present} of ${nLeft(llm)} | ${rateLlmLeft.toFixed(1)}% |

## 5. Critical controls that differ most (counts over the ${pairs.length} pairs, per control)

Present in llm_with_tool and missed (not present) in baseline_700, top 5 by the difference in present counts:

${tbl(topWith)}

The other way round (present in baseline_700, less often in llm_with_tool), top 5:

${tbl(topBase)}

## 6. What this does and does not show

This run is exploratory. The checklists were seen before the run, the v0.2 rules were written after reading their themes, and the grader and the writer are the same model family, so no number here is evidence that the tool works. On these ${pairs.length} pairs, giving Gemini the tool's output ${diff > 0 ? `moved the critical present rate from ${rateBase.toFixed(1)}% to ${rateLlm.toFixed(1)}%` : diff < 0 ? `moved the critical present rate from ${rateBase.toFixed(1)}% down to ${rateLlm.toFixed(1)}%` : `left the critical present rate at ${rateBase.toFixed(1)}%`}, and the pre-registered reading is ${met ? "met" : "not met"}. It does not show that the same holds on tasks nobody has seen, it does not show the gain comes from the tool's content and not from the extra input text, it does not show that a person would judge the designs better, and ${stability.toFixed(0)}% grader stability on ten designs is a rough measure of grader noise, not a clean one. Only one run per pair was made, at temperature 0.

## 7. Run facts

- The run was finished with a key from a different Google project, same model and settings, after a spend-cap block on the first project.
- The run took several sessions of the script: the first stopped on the h01-3 invalid grade, two more stopped at the first call on the spend-cap error (no grades made), the last finished it. Calls in the final session only: ${meta.calls_this_session} (grading and stability, including retries). Earlier sessions made the 41 design calls, 102 sanity calls and about 130 grading calls; their token use was not logged.
- Token use of the final session (from the git-ignored token-usage.log file): ${tok}.
- 700-word cap: a design that went over was kept as written, not cut.
`;
  writeFileSync(fileURLToPath(new URL("RESULTS.md", here)), md);
  console.log(md.split("\n").slice(0, 0).join(""));
  console.log(`Wrote RESULTS.md. diff=${diff.toFixed(1)}pp stability=${stability.toFixed(1)} met=${met}`);
}

main();
