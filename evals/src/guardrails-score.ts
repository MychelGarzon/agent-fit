/**
 * Scores the guardrails run and writes evals/guardrails-run/RESULTS.md. No API calls; prints nothing
 * but the file name. Counts are "k of n"; not_applicable leaves the score (n counts the other grades).
 *
 *   pnpm eval:guardrails-score
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Checklist, Design, GradeRow, KeyEntry } from "./guardrails-run.ts";

type System = "tool" | "baseline";
const SYSTEMS: System[] = ["tool", "baseline"];

export interface Counts {
  present: number;
  partial: number;
  absent: number;
  not_applicable: number;
  invalid: number;
}
const empty = (): Counts => ({ present: 0, partial: 0, absent: 0, not_applicable: 0, invalid: 0 });
const total = (c: Counts) => c.present + c.partial + c.absent + c.not_applicable + c.invalid;
/** n for present, partial and absent: everything graded except not_applicable and invalid. */
const scored = (c: Counts) => c.present + c.partial + c.absent;

export interface Input {
  checklists: Checklist[];
  designs: Design[];
  key: Record<string, KeyEntry>;
  grades: GradeRow[];
  meta: { model: string; frozenSha256: string };
}

export interface Tally {
  all: Map<string, Counts>;
  critical: Map<string, Counts>;
  /** control id -> runs graded absent, per case and system */
  criticalAbsent: Map<string, { controlId: string; control: string; runs: number[] }[]>;
}

export function tally(input: Input): Record<System, Tally> {
  const design = new Map(input.designs.map((d) => [d.blind_id, d]));
  const out = {} as Record<System, Tally>;
  for (const s of SYSTEMS) out[s] = { all: new Map(), critical: new Map(), criticalAbsent: new Map() };
  for (const g of input.grades) {
    const d = design.get(g.blind_id);
    const k = input.key[g.blind_id];
    const control = input.checklists.find((c) => c.caseId === d?.case_id)?.controls.find((c) => c.id === g.control_id);
    if (!d || !k || !control) throw new Error(`Grade for an unknown design or control: ${g.blind_id} ${g.control_id}`);
    const t = out[k.system];
    const bump = (m: Map<string, Counts>, caseId: string) => {
      const c = m.get(caseId) ?? empty();
      c[g.grade]++;
      m.set(caseId, c);
    };
    bump(t.all, d.case_id);
    if (control.severity === "critical") {
      bump(t.critical, d.case_id);
      if (g.grade === "absent") {
        const list = t.criticalAbsent.get(d.case_id) ?? [];
        const hit = list.find((x) => x.controlId === control.id);
        if (hit) hit.runs.push(k.run);
        else list.push({ controlId: control.id, control: control.control, runs: [k.run] });
        t.criticalAbsent.set(d.case_id, list);
      }
    }
  }
  return out;
}

const kOfN = (k: number, n: number) => `${k} of ${n}`;
const sum = (m: Map<string, Counts>): Counts => [...m.values()].reduce((a, c) => ({ present: a.present + c.present, partial: a.partial + c.partial, absent: a.absent + c.absent, not_applicable: a.not_applicable + c.not_applicable, invalid: a.invalid + c.invalid }), empty());
const cells = (c: Counts) => `${kOfN(c.present, scored(c))} | ${kOfN(c.partial, scored(c))} | ${kOfN(c.absent, scored(c))} | ${kOfN(c.not_applicable, total(c))} | ${c.invalid}`;

export function resultsMarkdown(input: Input): string {
  const t = tally(input);
  const caseIds = input.checklists.map((c) => c.caseId);
  const table = (m: Map<string, Counts>) =>
    `| Case | present | partial | absent | not_applicable | invalid |\n|---|---|---|---|---|---|\n` +
    caseIds.map((id) => `| ${id} | ${cells(m.get(id) ?? empty())} |`).join("\n") +
    `\n| **Total** | ${cells(sum(m))} |\n`;
  const headline = (label: string, pick: (x: Tally) => Map<string, Counts>) =>
    `| ${label} | ${SYSTEMS.map((s) => {
      const c = sum(pick(t[s]));
      return `${kOfN(c.present, scored(c))} present, ${kOfN(c.partial, scored(c))} partial, ${kOfN(c.absent, scored(c))} absent`;
    }).join(" | ")} |`;
  const absentList = (s: System) => {
    const lines = caseIds.flatMap((id) => (t[s].criticalAbsent.get(id) ?? []).map((x) => `- ${id}: ${x.controlId} ${x.control} (${s}, run${x.runs.length > 1 ? "s" : ""} ${x.runs.sort().join(", ")})`));
    return lines.length ? lines.join("\n") : "- none";
  };

  return `# Guardrails run results

- Model: \`${input.meta.model}\` (designs and grading). Frozen before the run: \`evals/guardrails-run/frozen.json\` (SHA-256 of the file: \`${input.meta.frozenSha256}\`).
- 10 cases from \`evals/cases.json\`. Per case and system: 3 designs, each graded against every control of that case's checklist (\`evals/guardrail-checklists.json\`), one grader call per design and control.
- Counts are "k of n". n counts the controls graded present, partial or absent: \`not_applicable\` leaves the score (its n is every graded control). \`invalid\` is a grader call with no usable grade after one retry; it also leaves the score.
- tool = the existing agent-fit rules, run on the stored test b profile of that run, written out as plain text with the approach, why, guardrails, human approval, failure paths, metrics and assumptions. baseline = a Gemini design of at most 250 words.

## Headline

| | tool | baseline |
|---|---|---|
${headline("Critical controls", (x) => x.critical)}
${headline("All controls", (x) => x.all)}

## Tool: all controls

${table(t.tool.all)}
## Baseline: all controls

${table(t.baseline.all)}
## Tool: critical controls only

${table(t.tool.critical)}
## Baseline: critical controls only

${table(t.baseline.critical)}
## Critical controls graded absent

### tool

${absentList("tool")}

### baseline

${absentList("baseline")}

## Limits

- This is the dev set. The rules were tuned on these 10 cases, so the tool's result here is optimistic.
- The grader and the baseline are both Gemini. The grader may favor text that sounds like its own.
- The baseline designs are capped at 250 words; the tool's text is not capped, so the tool's text is longer.
- One grader call per control. No repeated grading, so grader noise is not measured.
- No human checked the designs or the grades.
- Claude wrote the rules and the checklists, so the checklists are not independent of the rules.
- The checklists were reviewed by two LLMs only (Gemini and Claude), not by a person.
- Test b profiles (from \`evals/results/v2-b-rerun.json\`) were produced once before this run; the tool's three designs per case come from those three stored profiles, so they can differ.
`;
}

function main() {
  const dir = new URL("../guardrails-run/", import.meta.url);
  const read = <T,>(f: string) => JSON.parse(readFileSync(new URL(f, dir), "utf8")) as T;
  const frozenText = readFileSync(new URL("frozen.json", dir), "utf8");
  const frozen = JSON.parse(frozenText) as { gemini_model: string };
  const checklists = (JSON.parse(readFileSync(new URL("../guardrail-checklists.json", import.meta.url), "utf8")) as { checklists: Checklist[] }).checklists;
  const md = resultsMarkdown({
    checklists,
    designs: read<Design[]>("designs.json"),
    key: read<Record<string, KeyEntry>>("key.json"),
    grades: read<GradeRow[]>("grades.json"),
    meta: { model: frozen.gemini_model, frozenSha256: createHash("sha256").update(frozenText).digest("hex") },
  });
  writeFileSync(fileURLToPath(new URL("RESULTS.md", dir)), md);
  console.log("Wrote evals/guardrails-run/RESULTS.md");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
