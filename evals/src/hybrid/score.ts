/**
 * Scores the v0.2 holdout and writes evals/holdout-v0.2/RESULTS.md, in the style of the v0.1 report.
 * No model calls. The expected design is the first labeller's label.
 *
 *   node src/hybrid/score.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Outcome, ReferenceFile, ResultA, RunB, RunC } from "../holdout-run.ts";
import { score as scoreV01 } from "../holdout-score.ts";
import { compare, volumeKey, type Comparison, type Labelled } from "../labels.ts";
import { readSecond } from "./freeze.ts";
import { firstLabels } from "./select.ts";
import { DIR, GROUPS, HYBRID, V02_LABELS, loadPassBar, loadSelection, type Group, type PassBar, type Selection } from "./spec.ts";

type Rows<R> = { caseId: string; runs: R[] }[];
export interface Input {
  bar: PassBar;
  selection: Selection;
  /** First labeller, selected cases only. */
  first: Labelled[];
  second: Labelled[] | null;
  a: ResultA[];
  b: Rows<RunB>;
  c: Rows<RunC>;
  d: Rows<RunB>;
  meta: { model: string; date: string; frozenJsonSha256: string };
}

/** The answer at least `need` runs agree on, or null. */
export function majority(runs: readonly { outcome: Outcome | null }[], need: number): Outcome | null {
  for (const { outcome } of runs) if (outcome !== null && runs.filter((r) => r.outcome === outcome).length >= need) return outcome;
  return null;
}

export interface Bar {
  name: string;
  result: string;
  bar: string;
  met: boolean;
}
export type Verdict = "passed" | "not passed" | "not enough evidence";

export function passBar(i: Input): { bars: Bar[]; verdict: Verdict } {
  const group = new Map(i.selection.selected.map((s) => [s.id, s.group]));
  const { bars: limit, repeatsThatCount: need } = i.bar;
  const answers = (rows: Rows<{ outcome: Outcome | null }>) => rows.map((r) => ({ want: group.get(r.caseId), got: majority(r.runs, need) }));
  const b = answers(i.b);
  const d = answers(i.d);
  const others = (x: typeof b) => x.filter((r) => r.want !== HYBRID);
  const right = (x: typeof b) => x.filter((r) => r.got === r.want).length;
  const asked = (x: typeof b) => x.filter((r) => r.want !== "needs_info" && r.got === "needs_info").length;

  const hybrids = b.filter((r) => r.want === HYBRID);
  const falseHybrids = others(b).filter((r) => r.got === HYBRID).length;
  const n = others(b).length;
  const decidable = b.filter((r) => r.want !== "needs_info").length;
  const bars: Bar[] = [
    { name: `Hybrid cases answered \`${HYBRID}\``, result: `${right(hybrids)} of ${hybrids.length}`, bar: `at least ${limit.minHybridsRight}`, met: right(hybrids) >= limit.minHybridsRight },
    { name: `Other cases wrongly answered \`${HYBRID}\``, result: `${falseHybrids} of ${n}`, bar: `at most ${limit.maxFalseHybrids}`, met: falseHybrids <= limit.maxFalseHybrids },
    { name: "Other cases right, b against d", result: `${right(others(b))} against ${right(others(d))} of ${n}`, bar: `at most ${limit.maxFewerOthersRightThanD} fewer`, met: right(others(d)) - right(others(b)) <= limit.maxFewerOthersRightThanD },
    { name: "Decidable cases answered with questions, b against d", result: `${asked(b)} against ${asked(d)} of ${decidable}`, bar: `at most ${limit.maxExtraNeedsInfoThanD} extra`, met: asked(b) - asked(d) <= limit.maxExtraNeedsInfoThanD },
  ];
  const short = Object.keys(i.selection.short).length > 0;
  return { bars, verdict: short ? "not enough evidence" : bars.every((x) => x.met) ? "passed" : "not passed" };
}

/** How the model answered the new field in run b, against the label. */
export function loopField(i: Input) {
  const want = new Map(i.first.map((l) => [l.id, l.fields.toolLoopInOneStep]));
  const t = { runs: 0, same: 0, modelUnknown: 0, labelUnknown: 0, different: 0 };
  const missed = { unknown: 0, no: 0, other: 0 };
  const group = new Map(i.selection.selected.map((s) => [s.id, s.group]));
  for (const c of i.b)
    for (const r of c.runs) {
      if (r.profile) {
        const got = r.profile.toolLoopInOneStep;
        const label = want.get(c.caseId);
        t.runs++;
        if (got === label) t.same++;
        else if (got === "unknown") t.modelUnknown++;
        else if (label === "unknown") t.labelUnknown++;
        else t.different++;
      }
      if (group.get(c.caseId) === HYBRID && r.outcome !== HYBRID) {
        const v = r.profile?.toolLoopInOneStep;
        if (v === "unknown") missed.unknown++;
        else if (v === "no") missed.no++;
        else missed.other++;
      }
    }
  return { ...t, missed };
}

const kOfN = (k: number, n: number) => (n === 0 ? "0 of 0" : `${k} of ${n} (${((100 * k) / n).toFixed(0)}%)`);
const code = (o: string | null | undefined) => `\`${o ?? "invalid"}\``;

function agreementText(c: Comparison | null): string {
  if (!c) return "There is one labeller, so no agreement can be reported. How much another person would differ is unknown.";
  const designs = c.disagreements.filter((x) => x.item === "design").map((x) => `| ${x.caseId} | ${code(x.a)} | ${code(x.b)} |`);
  return `A second person labelled the selected cases alone, before the freeze. The first labeller's design is the expected one in every table, also where the two differ. This was decided before the run.

- Same design: **${kOfN(c.design.agree, c.design.n)}**. Cohen's kappa: ${c.design.kappa === null ? "n/a" : c.design.kappa.toFixed(2)}.
- Same questionnaire answer: ${kOfN(c.fieldsTotal.agree, c.fieldsTotal.n)}.
- \`toolLoopInOneStep\`: ${(() => { const f = c.fields.find((x) => x.field === "toolLoopInOneStep"); return f ? kOfN(f.agree, f.n) : "n/a"; })()}.

The second person saw only the selected cases, so this agreement is for an enriched set.

| Case with different designs | First | Second |
|---|---|---|
${designs.join("\n") || "| (none) | | |"}`;
}

export function resultsMarkdown(i: Input): string {
  const byLabel = new Map(i.first.map((l) => [l.id, l]));
  const reference: ReferenceFile = {
    cases: i.selection.selected.map((s) => ({
      case_id: s.id,
      recommended_design: s.group,
      agreed: Object.fromEntries(V02_LABELS.fields.map((f) => { const v = byLabel.get(s.id)?.fields[f] ?? null; return [f, (f === "volumePerDay" ? volumeKey(v) : v) ?? "unknown"]; })),
      contested: [],
      contested_case: false,
    })),
  };
  const meta = i.meta;
  // The v0.1 scorer counts two model runs at a time. b and c go in first, then d in b's place.
  const bc = scoreV01({ reference, a: i.a, b: i.b, c: i.c, meta });
  const d = scoreV01({ reference, a: i.a, b: i.d, c: i.c, meta }).b;
  const { a, b, c, unsafe } = bc;
  const { bars, verdict } = passBar(i);
  const loop = loopField(i);
  const need = i.bar.repeatsThatCount;
  const n = i.selection.selected.length;
  const sizes = GROUPS.map((g) => ({ g, n: i.selection.selected.filter((s) => s.group === g).length, want: i.bar.groups[g] }));
  const hybrids = sizes[0]?.n ?? 0;
  const inGroup = (g: Group) => new Set(i.selection.selected.filter((s) => s.group === g).map((s) => s.id));
  const groupRight = (rows: Rows<{ outcome: Outcome | null }>, g: Group) => kOfN(rows.filter((r) => inGroup(g).has(r.caseId) && majority(r.runs, need) === g).length, inGroup(g).size);
  const aBy = new Map(i.a.map((r) => [r.caseId, r.outcome]));
  const cell = (rows: Rows<{ outcome: Outcome | null }>, id: string) => (rows.find((r) => r.caseId === id)?.runs ?? []).map((r) => code(r.outcome)).join(", ");
  const short = Object.entries(i.selection.short).map(([g, k]) => `${code(g)}: ${k} missing`).join(", ");
  const comparison = i.second ? compare("first", i.first, "second", i.second, V02_LABELS) : null;

  return `# v0.2 holdout results

- Model: \`${meta.model}\`. Run date: ${meta.date.slice(0, 10)}. Runs per case for b, c and d: ${i.bar.runsPerCase}.
- Frozen before the run: \`evals/holdout-v0.2/frozen-v0.2.json\` (SHA-256 of the file: \`${meta.frozenJsonSha256}\`).
- Expected design = the design the first human labeller chose. The labeller had not seen engine output.
- ${n} cases, in small groups: ${sizes.map((s) => `${s.n} ${code(s.g)}`).join(", ")}.
- **The set is enriched for hybrids. It does not show how common they are.**
- These numbers are not comparable with \`evals/holdout/RESULTS.md\` (v0.1). The posts, the labels and the number of designs differ.
- Counts are "k of n". For b, c and d, n counts runs unless the table says cases.

## Pass bar

Verdict: **${verdict}**. The bar was fixed before the run. A case has an answer when at least ${need} of its ${i.bar.runsPerCase} runs agree.
${short ? `\nSome groups are smaller than planned (${short}), after ${i.selection.labelled} posts. That rules out a pass, whatever the table says.\n` : ""}
| Measure (run b, cases) | Result | Bar | Met |
|---|---|---|---|
${bars.map((x) => `| ${x.name} | ${x.result} | ${x.bar} | ${x.met ? "yes" : "no"} |`).join("\n")}

## Summary

- a) the human profile into the v0.2 rules
- b) a model fills the profile, then the v0.2 rules
- c) baseline: a model picks a design directly
- d) a model fills the v0.1 profile, then the npm 0.1.0 rules

| Metric | a | b | c | d |
|---|---|---|---|---|
| Right design | ${kOfN(a.correct, n)} cases | ${kOfN(b.correct, b.runs)} | ${kOfN(c.correct, c.runs)} | ${kOfN(d.correct, d.runs)} |
| Decided (gave a design, not questions, not invalid) | n/a | ${kOfN(b.decided, b.runs)} | ${kOfN(c.decided, c.runs)} | ${kOfN(d.decided, d.runs)} |
| Over-engineering (more complex than expected) | ${kOfN(a.over, a.designExpected)} cases | ${kOfN(b.over, b.designExpectedRuns)} | ${kOfN(c.over, c.designExpectedRuns)} | ${kOfN(d.over, d.designExpectedRuns)} |
| Under-engineering (simpler than expected) | ${kOfN(a.under, a.designExpected)} cases | ${kOfN(b.under, b.designExpectedRuns)} | ${kOfN(c.under, c.designExpectedRuns)} | ${kOfN(d.under, d.designExpectedRuns)} |
| All runs gave the same answer | deterministic | ${kOfN(b.allThreeAgree, b.cases)} cases | ${kOfN(c.allThreeAgree, c.cases)} cases | ${kOfN(d.allThreeAgree, d.cases)} cases |
| Invalid runs | 0 | ${kOfN(b.invalid, b.runs)} | ${kOfN(c.invalid, c.runs)} | ${kOfN(d.invalid, d.runs)} |

Over- and under-engineering are counted only where the expected answer is a design.
Run c cannot answer \`needs_info\`. Run d cannot answer \`${HYBRID}\`, so it is always wrong on hybrid cases. The fair comparison between b and d is on the other cases.

## By group (cases)

| Expected | b | c | d |
|---|---|---|---|
${GROUPS.map((g) => `| ${code(g)} | ${groupRight(i.b, g)} | ${groupRight(i.c, g)} | ${groupRight(i.d, g)} |`).join("\n")}

## The new field, \`toolLoopInOneStep\` (run b)

- Same as the label: ${kOfN(loop.same, loop.runs)} runs. The model said unknown and the label did not: ${loop.modelUnknown}. The label said unknown and the model did not: ${loop.labelUnknown}. One said yes and the other no: ${loop.different}.
- Hybrid runs that were missed: ${loop.missed.unknown + loop.missed.no + loop.missed.other}. The model answered unknown in ${loop.missed.unknown}, so the user would still see the follow-up question. It answered no in ${loop.missed.no}. Another field or an invalid reply was the cause in ${loop.missed.other}.

## Run b: unsafe fills

A risk field (writes, sensitiveData, outputCheckable, inputSource) the model filled with a value where the label says unknown, or says a different value.

- Unsafe fills: **${kOfN(unsafe.fills, unsafe.checked)}** risk-field answers, over ${unsafe.runs} runs that gave a profile.
- Filled where the label says unknown: ${unsafe.whereUnknown}. Filled with a different value: ${unsafe.whereDifferent}.
- Runs with at least one unsafe fill: ${kOfN(unsafe.runsWithAny, unsafe.runs)}.

## Labels and agreement

${agreementText(comparison)}

Labels over all ${i.selection.labelled} posts that were read: ${Object.entries(i.selection.labelCounts).map(([k, v]) => `${code(k)} ${v}`).join(", ")}.

## Per case (design names only)

| Case | Expected | a | b | c | d |
|---|---|---|---|---|---|
${i.selection.selected.map((s) => `| ${s.id} | ${code(s.group)} | ${code(aBy.get(s.id))} | ${cell(i.b, s.id)} | ${cell(i.c, s.id)} | ${cell(i.d, s.id)} |`).join("\n")}

## What these numbers can and cannot show

They can show, for these ${n} posts and this one model, whether the new design is found when a person says it fits, whether it pulls in tasks that belong elsewhere, and whether the other answers got worse than with npm 0.1.0.

They cannot show:

- **How common hybrids are.** The groups have fixed sizes, and the second collection stage searched for hybrids.
- **Overall accuracy in real use,** for the same reason.
- **Precise rates.** The groups are small. ${hybrids > 0 ? `One hybrid case is worth ${(100 / hybrids).toFixed(1)} points.` : "There are no hybrid cases."} There are no confidence intervals.
- **Improvement over the v0.1 numbers.** Only run d is a fair comparison.
- **Anything about \`multi_agent\`,** which has no cases here, or about other models.
- **Whether systems built this way work better.** Only the choice of design is tested.

## Limits

- ${i.second ? "Two people made the labels. The first one's labels decide." : "One person made the labels, and nobody checked them."}
- The posts come from one forum, so the tasks lean towards one kind of product.
- Claude wrote the rules, the questions and the labelling instructions, so they are not independent of each other.
- The labeller read the live post and the model read a stored copy. An edit in between would not be noticed.
- The results are not tuned. The freeze file holds the hashes of the rules, prompts, posts, labels and pass bar from before the run, and a test fails if any of them changes.
`;
}

function main() {
  const read = <T,>(f: string) => JSON.parse(readFileSync(new URL(`results/${f}.json`, DIR), "utf8")) as { meta: { model: string; date: string; frozen_json_sha256: string }; results: T };
  const selection = loadSelection();
  const ids = selection.selected.map((s) => s.id);
  const a = read<ResultA[]>("a");
  const md = resultsMarkdown({
    bar: loadPassBar(),
    selection,
    first: firstLabels().filter((l) => ids.includes(l.id)),
    second: readSecond(selection),
    a: a.results,
    b: read<Rows<RunB>>("b").results,
    c: read<Rows<RunC>>("c").results,
    d: read<Rows<RunB>>("d").results,
    meta: { model: a.meta.model, date: a.meta.date, frozenJsonSha256: a.meta.frozen_json_sha256 },
  });
  writeFileSync(new URL("RESULTS.md", DIR), md);
  console.log("Wrote evals/holdout-v0.2/RESULTS.md");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
