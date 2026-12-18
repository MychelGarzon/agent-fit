/**
 * Scores the guardrails holdout run and writes evals/guardrails-holdout-run/RESULTS.md. No API
 * calls. Counts are "k of n": n counts present, partial and absent; not_applicable and invalid leave
 * the score and are shown in their own columns.
 *
 *   node src/guardrails-holdout-score.ts
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Checklist } from "./guardrails-run.ts";
import { SYSTEMS, type Design, type GradeRow, type KeyEntry, type System } from "./guardrails-holdout-run.ts";

export interface Counts {
  present: number;
  partial: number;
  absent: number;
  not_applicable: number;
  invalid: number;
}
const empty = (): Counts => ({ present: 0, partial: 0, absent: 0, not_applicable: 0, invalid: 0 });
const add = (a: Counts, b: Counts): Counts => ({ present: a.present + b.present, partial: a.partial + b.partial, absent: a.absent + b.absent, not_applicable: a.not_applicable + b.not_applicable, invalid: a.invalid + b.invalid });
const scored = (c: Counts) => c.present + c.partial + c.absent;
const total = (c: Counts) => scored(c) + c.not_applicable + c.invalid;
const kOfN = (k: number, n: number) => `${k} of ${n}`;

export interface Input {
  checklists: Checklist[];
  designs: Design[];
  key: Record<string, KeyEntry>;
  grades: GradeRow[];
  /** "case:run" pairs where tool_v02 gave a design */
  pairs: string[];
  sanity: { empty: boolean; positives: boolean; emptyCount: number; positiveCount: number };
  meta: { model: string; frozenSha256: string };
}

interface Cells {
  critical: Counts;
  advisory: Counts;
  perCaseCritical: Map<string, Counts>;
  words: number;
  designs: number;
}

export function tally(input: Input): Record<System, Cells> {
  const design = new Map(input.designs.map((d) => [d.blind_id, d]));
  const out = {} as Record<System, Cells>;
  for (const s of SYSTEMS) out[s] = { critical: empty(), advisory: empty(), perCaseCritical: new Map(), words: 0, designs: 0 };
  const graded = new Set(input.grades.map((g) => g.blind_id));
  for (const id of graded) {
    const k = input.key[id];
    if (k) {
      out[k.system].words += k.words;
      out[k.system].designs++;
    }
  }
  for (const g of input.grades) {
    const d = design.get(g.blind_id);
    const k = input.key[g.blind_id];
    const control = input.checklists.find((c) => c.caseId === d?.case_id)?.controls.find((c) => c.id === g.control_id);
    if (!d || !k || !control) throw new Error(`Grade for an unknown design or control: ${g.blind_id} ${g.control_id}`);
    const cell = out[k.system];
    const bucket = control.severity === "critical" ? cell.critical : cell.advisory;
    bucket[g.grade]++;
    if (control.severity === "critical") {
      const c = cell.perCaseCritical.get(d.case_id) ?? empty();
      c[g.grade]++;
      cell.perCaseCritical.set(d.case_id, c);
    }
  }
  return out;
}

const f2 = (x: number) => x.toFixed(2);

export function resultsMarkdown(input: Input): string {
  const t = tally(input);
  const caseIds = input.checklists.map((c) => c.caseId);
  const pairs = new Set(input.pairs);
  const needsInfo = (s: System) =>
    input.designs
      .filter((d) => input.key[d.blind_id]?.system === s && input.key[d.blind_id]?.needs_info)
      .map((d) => ({ case_id: d.case_id, run: input.key[d.blind_id]?.run ?? 0 }))
      .sort((a, b) => a.case_id.localeCompare(b.case_id) || a.run - b.run);
  const count = (s: System) => input.designs.filter((d) => input.key[d.blind_id]?.system === s).length;
  const niList = (s: System) => {
    const l = needsInfo(s);
    return l.length ? l.map((x) => `${x.case_id} run ${x.run}`).join(", ") : "none";
  };
  const invalid = SYSTEMS.reduce((n, s) => n + t[s].critical.invalid + t[s].advisory.invalid, 0);
  const row = (s: System, c: Counts) => `| ${s} | ${kOfN(c.present, scored(c))} | ${kOfN(c.partial, scored(c))} | ${kOfN(c.absent, scored(c))} | ${kOfN(c.not_applicable, total(c))} | ${c.invalid} |`;
  const head = `| System | present | partial | absent | not_applicable | invalid |\n|---|---|---|---|---|---|`;
  const allOf = (s: System) => add(t[s].critical, t[s].advisory);

  const perCase = caseIds
    .map((id) => {
      if (![1, 2, 3].some((r) => pairs.has(`${id}:${r}`))) return `| ${id} | ${SYSTEMS.map(() => "no design (needs_info)").join(" | ")} |`;
      return `| ${id} | ${SYSTEMS.map((s) => {
        const c = t[s].perCaseCritical.get(id) ?? empty();
        return kOfN(c.present, scored(c));
      }).join(" | ")} |`;
    })
    .join("\n");

  const dRow = (s: System) => {
    const c = t[s];
    const w = c.words;
    const crit = c.critical.present;
    const all = crit + c.advisory.present;
    return `| ${s} | ${c.designs} | ${f2(w / Math.max(c.designs, 1))} | ${f2((crit / w) * 100)} | ${f2((all / w) * 100)} |`;
  };

  return `# Guardrails holdout run results

- Model: \`${input.meta.model}\` (baseline designs and grading). Frozen before the run: \`evals/guardrails-holdout-run/frozen.json\` (SHA-256 of the file: \`${input.meta.frozenSha256}\`).
- 15 holdout cases (h01 to h10, r01 to r05), checklists in \`evals/guardrail-checklists-holdout.json\`. Four systems, 3 runs per case: tool_v01 (design text from the v0.1 rules), tool_v02 (current v0.2 rules), both on the stored test b profiles (\`evals/holdout/results/b.json\`); baseline_250 and baseline_700 (Gemini writes a design, 250 and 700 word cap).
- Each design was graded against every control of its case, one grader call per design and control. The grader saw only the control's test sentence (and applies_if) and the design text, with blind ids.
- Counts are "k of n". n counts the controls graded present, partial or absent. \`not_applicable\` and \`invalid\` leave the score (a not_applicable count is shown out of every graded control). Invalid grades in the run: ${invalid}.
- Grader sanity checks passed before any real design was graded: ${input.sanity.emptyCount} empty-design grades, all absent or not_applicable (${input.sanity.empty ? "pass" : "FAIL"}); ${input.sanity.positiveCount} positive tests, all present (${input.sanity.positives ? "pass" : "FAIL"}). Details in \`sanity.json\`.

## A. Designs per system

| System | Designs made | needs_info runs |
|---|---|---|
${SYSTEMS.map((s) => `| ${s} | ${count(s)} | ${niList(s)} |`).join("\n")}

Runs where the tool returned needs_info are excluded from B to D. The set graded for B to E is the ${input.pairs.length} case and run pairs where tool_v02 gave a design, the same pairs for all four systems. Designs outside that set were not graded.

## B. Critical controls (main table)

${head}
${SYSTEMS.map((s) => row(s, t[s].critical)).join("\n")}

## C. All controls and advisory controls

All controls (critical and advisory):

${head}
${SYSTEMS.map((s) => row(s, allOf(s))).join("\n")}

Advisory controls only:

${head}
${SYSTEMS.map((s) => row(s, t[s].advisory)).join("\n")}

## D. Controls present per 100 words

Pooled over the graded designs: controls graded present, divided by the words of those designs, times 100. Words are whitespace-separated tokens of the design text, recorded in \`key.json\`.

| System | Designs graded | Mean words | Critical present per 100 words | All controls present per 100 words |
|---|---|---|---|---|
${SYSTEMS.map(dRow).join("\n")}

## E. Critical controls present, per case

| Case | ${SYSTEMS.join(" | ")} |
|---|${SYSTEMS.map(() => "---").join("|")}|
${perCase}

## F. Limits

- The checklists were written by an LLM (Gemini) and no person checked them.
- The grader and the baseline are both Gemini (same family). The grader may favor text that sounds like its own.
- The themes of these controls were seen before the v0.2 rule change, so tool_v02 is not a blind test.
- No human checked the designs or the grades.
- 15 cases, 3 runs each. The baseline runs use temperature 0, so the 3 runs of a case are close to identical. The tool's 3 designs per case come from 3 stored profiles and can differ.
- The tool profiles come from Gemini fills of the case text, made once before this run.
- Baseline designs are capped (250 or 700 words); the tool's text is not capped.
- One grader call per control. Grader noise is not measured.
`;
}

function main() {
  const dir = new URL("../guardrails-holdout-run/", import.meta.url);
  const read = <T,>(f: string) => JSON.parse(readFileSync(new URL(f, dir), "utf8")) as T;
  const frozenText = readFileSync(new URL("frozen.json", dir), "utf8");
  const frozen = JSON.parse(frozenText) as { gemini_model: string };
  const checklists = (JSON.parse(readFileSync(new URL("../guardrail-checklists-holdout.json", import.meta.url), "utf8")) as { checklists: Checklist[] }).checklists;
  const sanity = read<{ rows: { kind: string }[]; empty_designs_all_absent_or_not_applicable: boolean; positive_tests_all_present: boolean }>("sanity.json");
  const md = resultsMarkdown({
    checklists,
    designs: read<Design[]>("designs.json"),
    key: read<Record<string, KeyEntry>>("key.json"),
    grades: read<GradeRow[]>("grades.json"),
    pairs: read<{ pairs: string[] }>("graded-set.json").pairs,
    sanity: {
      empty: sanity.empty_designs_all_absent_or_not_applicable,
      positives: sanity.positive_tests_all_present,
      emptyCount: sanity.rows.filter((r) => r.kind === "empty").length,
      positiveCount: sanity.rows.filter((r) => r.kind === "positive").length,
    },
    meta: { model: frozen.gemini_model, frozenSha256: createHash("sha256").update(frozenText).digest("hex") },
  });
  writeFileSync(fileURLToPath(new URL("RESULTS.md", dir)), md);
  console.log("Wrote evals/guardrails-holdout-run/RESULTS.md");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
