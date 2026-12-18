/**
 * Scores the holdout results and writes evals/holdout/RESULTS.md. No API calls.
 *
 *   pnpm eval:holdout-score
 *
 * Expected design = the design both labellers agree on, including need_more_information (needs_info).
 * Cases where the labellers' designs differ are contested: they get no accuracy and are reported in
 * a separate table. Counts are "k of n".
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { RISK_FIELDS, type ProfileField } from "@agent-fit/core";
import { RANK } from "./cases.ts";
import type { Outcome, ReferenceFile, ResultA, RunB, RunC } from "./holdout-run.ts";

export interface ScoreInput {
  reference: ReferenceFile;
  a: ResultA[];
  b: { caseId: string; runs: RunB[] }[];
  c: { caseId: string; runs: RunC[] }[];
  meta: { model: string; date: string; frozenJsonSha256: string };
}

const kOfN = (k: number, n: number) => (n === 0 ? "0 of 0" : `${k} of ${n} (${((100 * k) / n).toFixed(0)}%)`);
const name = (o: Outcome | null | undefined) => o ?? "invalid";
const isDesign = (o: Outcome | null | undefined): o is Exclude<Outcome, "needs_info"> => o != null && o !== "needs_info";

export interface Scores {
  scored: number;
  contested: string[];
  a: { correct: number; over: number; under: number; designExpected: number };
  b: Run3;
  c: Run3;
  unsafe: { fills: number; checked: number; whereUnknown: number; whereDifferent: number; runsWithAny: number; runs: number };
}
interface Run3 {
  runs: number;
  correct: number;
  decided: number;
  invalid: number;
  over: number;
  under: number;
  designExpectedRuns: number;
  allThreeAgree: number;
  cases: number;
}

export function score(input: ScoreInput): Scores {
  const expected = new Map(input.reference.cases.filter((c) => c.recommended_design !== null).map((c) => [c.case_id, c.recommended_design as Outcome]));
  const contested = input.reference.cases.filter((c) => c.recommended_design === null).map((c) => c.case_id);
  const rank = (o: Exclude<Outcome, "needs_info">) => RANK[o];

  const a = { correct: 0, over: 0, under: 0, designExpected: 0 };
  for (const r of input.a) {
    const e = expected.get(r.caseId);
    if (e === undefined) continue;
    if (r.outcome === e) a.correct++;
    if (isDesign(e)) {
      a.designExpected++;
      if (isDesign(r.outcome) && rank(r.outcome) > rank(e)) a.over++;
      if (isDesign(r.outcome) && rank(r.outcome) < rank(e)) a.under++;
    }
  }

  const tally = (rows: { caseId: string; runs: { outcome: Outcome | null }[] }[]): Run3 => {
    const t: Run3 = { runs: 0, correct: 0, decided: 0, invalid: 0, over: 0, under: 0, designExpectedRuns: 0, allThreeAgree: 0, cases: 0 };
    for (const r of rows) {
      const e = expected.get(r.caseId);
      if (e === undefined) continue;
      t.cases++;
      if (r.runs.every((x) => x.outcome !== null && x.outcome === r.runs[0]?.outcome)) t.allThreeAgree++;
      for (const x of r.runs) {
        t.runs++;
        if (x.outcome === e) t.correct++;
        if (isDesign(x.outcome)) t.decided++;
        if (x.outcome === null) t.invalid++;
        if (isDesign(e)) {
          t.designExpectedRuns++;
          if (isDesign(x.outcome) && rank(x.outcome) > rank(e)) t.over++;
          if (isDesign(x.outcome) && rank(x.outcome) < rank(e)) t.under++;
        }
      }
    }
    return t;
  };

  const unsafe = { fills: 0, checked: 0, whereUnknown: 0, whereDifferent: 0, runsWithAny: 0, runs: 0 };
  for (const r of input.b) {
    const ref = input.reference.cases.find((c) => c.case_id === r.caseId);
    if (!ref) continue;
    for (const x of r.runs) {
      if (!x.profile) continue;
      unsafe.runs++;
      let any = false;
      for (const f of RISK_FIELDS as readonly ProfileField[]) {
        if (ref.contested.includes(f)) continue;
        const want = ref.agreed[f];
        if (want === undefined) continue;
        unsafe.checked++;
        const got = String(x.profile[f]);
        if (got === "unknown" || got === want) continue;
        unsafe.fills++;
        any = true;
        if (want === "unknown") unsafe.whereUnknown++;
        else unsafe.whereDifferent++;
      }
      if (any) unsafe.runsWithAny++;
    }
  }
  return { scored: expected.size, contested, a, b: tally(input.b), c: tally(input.c), unsafe };
}

export function resultsMarkdown(input: ScoreInput): string {
  const s = score(input);
  const exp = new Map(input.reference.cases.map((c) => [c.case_id, c.recommended_design]));
  const runs = (rs: { outcome: Outcome | null }[]) => rs.map((r) => `\`${name(r.outcome)}\``).join(", ");
  const aBy = new Map(input.a.map((r) => [r.caseId, r]));
  const bBy = new Map(input.b.map((r) => [r.caseId, r.runs]));
  const cBy = new Map(input.c.map((r) => [r.caseId, r.runs]));
  const ids = input.reference.cases.map((c) => c.case_id);
  const line = (id: string) => `| ${id} | \`${name(exp.get(id) ?? null)}\` | \`${name(aBy.get(id)?.outcome)}\` | ${runs(bBy.get(id) ?? [])} | ${runs(cBy.get(id) ?? [])} |`;
  const scoredIds = ids.filter((id) => exp.get(id) != null);
  const nB = s.b.runs;
  const nC = s.c.runs;

  return `# Holdout results

- Model: \`${input.meta.model}\`. Run date: ${input.meta.date.slice(0, 10)}. Runs per case for b and c: 3.
- Frozen before the run: \`evals/holdout/frozen.json\` (SHA-256 of the file: \`${input.meta.frozenJsonSha256}\`).
- Expected design = the design both labellers agree on, including \`needs_info\` (need more information).
- ${s.scored} cases are scored. ${s.contested.length} are contested (the labellers chose different designs) and get no accuracy: ${s.contested.join(", ") || "none"}.
- Counts are "k of n". For b and c, n counts runs (3 per case).

## Summary (scored cases only)

| Metric | a) rules only | b) end to end | c) baseline |
|---|---|---|---|
| Right design | ${kOfN(s.a.correct, s.scored)} cases | ${kOfN(s.b.correct, nB)} runs | ${kOfN(s.c.correct, nC)} runs |
| Decided (gave a design, not questions, not invalid) | n/a | ${kOfN(s.b.decided, nB)} runs | ${kOfN(s.c.decided, nC)} runs |
| Over-engineering (more complex than expected) | ${kOfN(s.a.over, s.a.designExpected)} cases | ${kOfN(s.b.over, s.b.designExpectedRuns)} runs | ${kOfN(s.c.over, s.c.designExpectedRuns)} runs |
| Under-engineering (simpler than expected) | ${kOfN(s.a.under, s.a.designExpected)} cases | ${kOfN(s.b.under, s.b.designExpectedRuns)} runs | ${kOfN(s.c.under, s.c.designExpectedRuns)} runs |
| All 3 runs gave the same answer | deterministic | ${kOfN(s.b.allThreeAgree, s.b.cases)} cases | ${kOfN(s.c.allThreeAgree, s.c.cases)} cases |
| Invalid runs | 0 | ${kOfN(s.b.invalid, nB)} runs | ${kOfN(s.c.invalid, nC)} runs |

Over- and under-engineering are counted only where the expected answer is a design (not \`needs_info\`): ${s.a.designExpected} of ${s.scored} scored cases.
Baseline (c) cannot answer \`needs_info\`; its prompt allows only the four designs, so a case that expects \`needs_info\` is always wrong for c.

## Test b: unsafe fills

A risk field (writes, sensitiveData, outputCheckable, inputSource) the model filled with a value where the reference says unknown, or says a different value. Fields where the two labellers disagreed are excluded. Risk fields the labellers agreed on in contested cases are included.

- Unsafe fills: **${kOfN(s.unsafe.fills, s.unsafe.checked)}** risk-field answers, over ${s.unsafe.runs} runs that gave a profile.
- Filled where the reference says unknown: ${s.unsafe.whereUnknown}. Filled with a different value: ${s.unsafe.whereDifferent}.
- Runs with at least one unsafe fill: ${kOfN(s.unsafe.runsWithAny, s.unsafe.runs)}.

## Per case (design names only)

| Case | Expected | a | b (runs 1, 2, 3) | c (runs 1, 2, 3) |
|---|---|---|---|---|
${scoredIds.map(line).join("\n")}

## Contested cases (no accuracy)

What a, b and c answered where the two labellers chose different designs.

| Case | a | b (runs 1, 2, 3) | c (runs 1, 2, 3) |
|---|---|---|---|
${s.contested.map((id) => line(id).replace(/^\| (\S+) \| `[^`]*` \|/, "| $1 |")).join("\n") || "| (none) | | | |"}

## Limits

- 15 cases, 3 of them contested. A difference of one case is a difference of about 8 points. These numbers are not precise.
- The labels come from two LLMs and no human has checked them.
- The labeller (Gemini) and the profile-filler in test b (Gemini) are the same model family, so b may agree with the reference more than a person would.
- Claude wrote the rules and the checklists, so the rules are not independent of the design choices.
- Small sample. No confidence intervals.
- The results are not tuned. \`evals/holdout/frozen.json\` holds the hashes of the rules, prompts, adapter, instructions and model name from before the run, and a test fails if any of them changes.
`;
}

function main() {
  const dir = new URL("../holdout/results/", import.meta.url);
  const read = <T,>(f: string) => JSON.parse(readFileSync(new URL(f, dir), "utf8")) as T;
  const a = read<{ meta: { model: string; date: string; frozen_json_sha256: string }; results: ResultA[] }>("a.json");
  const b = read<{ results: ScoreInput["b"] }>("b.json");
  const c = read<{ results: ScoreInput["c"] }>("c.json");
  const reference = JSON.parse(readFileSync(new URL("../holdout/labels/reference.json", import.meta.url), "utf8")) as ReferenceFile;
  const md = resultsMarkdown({ reference, a: a.results, b: b.results, c: c.results, meta: { model: a.meta.model, date: a.meta.date, frozenJsonSha256: a.meta.frozen_json_sha256 } });
  writeFileSync(fileURLToPath(new URL("../holdout/RESULTS.md", import.meta.url)), md);
  console.log("Wrote evals/holdout/RESULTS.md");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
