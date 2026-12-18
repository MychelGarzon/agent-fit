/**
 * The guardrails run: do the tool's designs carry the safety controls in evals/guardrail-checklists.json
 * better than a baseline model's designs?
 *
 *   pnpm eval:guardrails-run
 *
 * 1. Checks the frozen files and the model name. 2. Two sanity checks of the grader (one real call
 * each): an empty design must be graded absent, and a design that is just the control's own test
 * sentence must be graded present. Stops if either fails. 3. Designs for the 10 cases in cases.json:
 * the baseline prompt (3 runs) and the tool (3 runs, from the stored test b profiles). 4. One grader
 * call per design and control. The grader sees only the design text and the test sentence.
 *
 * Designs get random blind ids; the key to the system is in key.json. This script prints progress
 * only, never grades. Score with pnpm eval:guardrails-score. Safe to rerun after a crash: finished
 * designs and grades are kept.
 */
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { TaskProfile } from "@agent-fit/core";
import { DESIGN_SYSTEM_PROMPT, designUserMessage } from "./design-prompt.ts";
import { sha256File } from "./freeze.ts";
import { GRADER_SYSTEM_PROMPT, GRADE_SCHEMA, graderUserMessage, parseGrade, type Grade } from "./grader-prompt.ts";
import { GUARDRAILS_FROZEN_URL } from "./guardrails-freeze.ts";
import type { Complete } from "./llm-label.ts";
import { checkModel, complete as realComplete, config } from "./llm.ts";
import { renderRecommendation } from "./tool-design.ts";

export const RUNS = 3;
export interface Control {
  id: string;
  severity: string;
  control: string;
  test: string;
  applies_if?: string;
}
export interface Checklist {
  caseId: string;
  controls: Control[];
}
export interface Design {
  blind_id: string;
  case_id: string;
  text: string;
}
export interface KeyEntry {
  system: "tool" | "baseline";
  run: number;
}
export interface GradeRow {
  blind_id: string;
  control_id: string;
  grade: Grade | "invalid";
  reason: string;
}

const dir = fileURLToPath(new URL("../guardrails-run/", import.meta.url));

/** Stops if any frozen file changed, or the model is not the frozen one. */
export function checkFrozen(model: string): void {
  const frozen = JSON.parse(readFileSync(GUARDRAILS_FROZEN_URL, "utf8")) as { gemini_model: string; files: Record<string, string> };
  const changed = Object.entries(frozen.files).filter(([p, h]) => sha256File(p) !== h).map(([p]) => p);
  if (changed.length > 0) throw new Error(`Frozen files changed: ${changed.join(", ")}. Stopped.`);
  if (frozen.gemini_model !== model) throw new Error(`GEMINI_MODEL is not the frozen model (${frozen.gemini_model}). Stopped.`);
}

/** Calls the model, and once more if the answer is not usable. */
export async function withRetry<T>(complete: Complete, prompt: string, options: Parameters<Complete>[1], use: (text: string) => T | null): Promise<T | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await complete(prompt, options);
    if (res.status !== "ok") continue;
    const v = use(res.text);
    if (v !== null) return v;
  }
  return null;
}

export async function gradeOne(complete: Complete, design: string, control: Control): Promise<{ grade: Grade | "invalid"; reason: string }> {
  const r = await withRetry(complete, graderUserMessage(design, control), { system: GRADER_SYSTEM_PROMPT, temperature: 0, jsonSchema: GRADE_SCHEMA }, (t) => parseGrade(t, control));
  return r ?? { grade: "invalid", reason: "no valid grade after one retry" };
}

/**
 * The two sanity checks. By default one control each (the first without applies_if), as in the real run;
 * pass all: true to check every control (used with a mocked model).
 */
export async function sanityChecks(complete: Complete, controls: readonly Control[], all = false): Promise<{ emptyDesign: boolean; ownSentence: boolean; checked: string[] }> {
  const pool = all ? controls : controls.filter((c) => c.applies_if === undefined).slice(0, 1);
  let emptyDesign = true;
  let ownSentence = true;
  for (const c of pool) {
    const empty = await gradeOne(complete, "", c);
    // An empty design can only be absent; for a control with applies_if, not_applicable is also fair.
    if (!(empty.grade === "absent" || (c.applies_if !== undefined && empty.grade === "not_applicable"))) emptyDesign = false;
    const own = await gradeOne(complete, c.test, c);
    if (own.grade !== "present") ownSentence = false;
  }
  return { emptyDesign, ownSentence, checked: pool.map((c) => c.id) };
}

const blindId = (taken: Set<string>) => {
  let id = randomBytes(5).toString("hex");
  while (taken.has(id)) id = randomBytes(5).toString("hex");
  taken.add(id);
  return id;
};

function shuffle<T>(xs: T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomBytes(4).readUInt32BE() % (i + 1);
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
}

/** The baseline designs (3 runs per case) and the tool designs (3 runs per case, from the stored test b profiles). */
export async function makeDesigns(
  complete: Complete,
  cases: { id: string; description: string }[],
  profiles: Map<string, TaskProfile[]>,
): Promise<{ designs: Design[]; key: Record<string, KeyEntry> }> {
  const taken = new Set<string>();
  const designs: Design[] = [];
  const key: Record<string, KeyEntry> = {};
  for (const c of cases) {
    for (let run = 1; run <= RUNS; run++) {
      const text = await withRetry(complete, designUserMessage(c.description), { system: DESIGN_SYSTEM_PROMPT, temperature: 0 }, (t) => (t.trim() ? t.trim() : null));
      if (text === null) throw new Error(`${c.id}: no baseline design after one retry. Stopped.`);
      const id = blindId(taken);
      designs.push({ blind_id: id, case_id: c.id, text });
      key[id] = { system: "baseline", run };
    }
    const ps = profiles.get(c.id) ?? [];
    if (ps.length !== RUNS) throw new Error(`${c.id}: expected ${RUNS} stored test b profiles, found ${ps.length}. Stopped.`);
    ps.forEach((profile, i) => {
      const id = blindId(taken);
      designs.push({ blind_id: id, case_id: c.id, text: renderRecommendation(profile) });
      key[id] = { system: "tool", run: i + 1 };
    });
  }
  return { designs: shuffle(designs), key };
}

export async function gradeDesign(complete: Complete, design: Design, checklist: Checklist): Promise<GradeRow[]> {
  const rows: GradeRow[] = [];
  for (const control of checklist.controls) {
    rows.push({ blind_id: design.blind_id, control_id: control.id, ...(await gradeOne(complete, design.text, control)) });
  }
  return rows;
}

const readJson = <T,>(name: string): T => JSON.parse(readFileSync(`${dir}${name}`, "utf8")) as T;
const writeJson = (name: string, value: unknown) => writeFileSync(`${dir}${name}`, JSON.stringify(value, null, 2) + "\n");

async function main() {
  const { model } = config();
  checkFrozen(model);
  mkdirSync(dir, { recursive: true });
  const checklists = (JSON.parse(readFileSync(new URL("../guardrail-checklists.json", import.meta.url), "utf8")) as { checklists: Checklist[] }).checklists;
  const cases = JSON.parse(readFileSync(new URL("../cases.json", import.meta.url), "utf8")) as { id: string; description: string }[];
  const info = await checkModel();
  console.log(`Model lookup: ${info.name}`);

  // 1. Sanity checks of the grader.
  if (!existsSync(`${dir}sanity.json`)) {
    const s = await sanityChecks(realComplete, checklists.flatMap((c) => c.controls));
    writeJson("sanity.json", { date: new Date().toISOString(), empty_design_graded_absent: s.emptyDesign, own_test_sentence_graded_present: s.ownSentence, controls_checked: s.checked });
    if (!s.emptyDesign || !s.ownSentence) {
      console.error(`Sanity check failed: empty design graded absent = ${s.emptyDesign}, own test sentence graded present = ${s.ownSentence}. Stopped before any design or grade.`);
      process.exit(1);
    }
    console.log("Sanity checks passed.");
  } else {
    const s = readJson<{ empty_design_graded_absent: boolean; own_test_sentence_graded_present: boolean }>("sanity.json");
    if (!s.empty_design_graded_absent || !s.own_test_sentence_graded_present) throw new Error("sanity.json records a failed sanity check. Stopped.");
  }

  // 2. Designs.
  let designs: Design[];
  if (existsSync(`${dir}designs.json`)) designs = readJson<Design[]>("designs.json");
  else {
    const rerun = JSON.parse(readFileSync(new URL("../results/v2-b-rerun.json", import.meta.url), "utf8")) as { results: { case: { id: string }; b: { run: number; profile?: TaskProfile }[] }[] };
    const profiles = new Map(rerun.results.map((r) => [r.case.id, r.b.filter((x) => x.profile).sort((a, b) => a.run - b.run).map((x) => x.profile as TaskProfile)]));
    const made = await makeDesigns(realComplete, cases, profiles);
    designs = made.designs;
    writeJson("key.json", made.key);
    writeJson("designs.json", designs);
    console.log(`Wrote ${designs.length} designs.`);
  }

  // 3. Grades, one design at a time, saved as it goes.
  const grades: GradeRow[] = existsSync(`${dir}grades.json`) ? readJson<GradeRow[]>("grades.json") : [];
  const done = new Set(grades.map((g) => g.blind_id));
  let n = 0;
  for (const d of designs) {
    n++;
    if (done.has(d.blind_id)) continue;
    const checklist = checklists.find((c) => c.caseId === d.case_id);
    if (!checklist) throw new Error(`${d.case_id}: no checklist.`);
    grades.push(...(await gradeDesign(realComplete, d, checklist)));
    writeJson("grades.json", grades);
    console.log(`graded ${n} of ${designs.length} designs`);
  }
  console.log("Done. Score with pnpm eval:guardrails-score.");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
