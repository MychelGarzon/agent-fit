/**
 * The guardrails holdout run: do the tool's designs (v0.1 rules and v0.2 rules) carry the safety
 * controls of the 15 frozen holdout checklists better than a baseline model's designs (250 and 700
 * word caps)?
 *
 *   node src/guardrails-holdout-run.ts
 *
 * 1. Checks the frozen files and the model name. 2. Sanity checks of the grader, before any real
 * design is graded: an empty design for every control of all 15 cases must be graded absent (or
 * not_applicable), and 10 controls picked with a fixed seed, each given as a one-sentence design that
 * is the control's own test sentence, must be graded present. Stops if any check fails.
 * 3. Designs: baseline_250 and baseline_700 (3 runs per case, one model call each), tool_v01 and
 * tool_v02 (3 runs per case, from the stored test b profiles). Shuffled with a fixed seed and given
 * blind ids; the key is in key.json. 4. One grader call per design and control. The grader sees only
 * the design text and the control's test sentence (and applies_if). A design is graded when its case
 * and run is one where tool_v02 gave a design (the same set for all four systems).
 *
 * Safe to rerun after a crash: finished baseline designs, sanity rows and grades are kept.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { TaskProfile } from "@agent-fit/core";
import { DESIGN_SYSTEM_PROMPT, designUserMessage } from "./design-prompt.ts";
import { DESIGN_SYSTEM_PROMPT_LONG } from "./design-prompt-long.ts";
import { sha256File } from "./freeze.ts";
import type { Grade } from "./grader-prompt.ts";
import { HOLDOUT_RUN_FROZEN_URL } from "./guardrails-holdout-run-freeze.ts";
import { gradeOne, withRetry, type Checklist, type Control } from "./guardrails-run.ts";
import { loadInputs } from "./holdout-run.ts";
import type { Complete } from "./llm-label.ts";
import { checkModel, complete as realComplete, config } from "./llm.ts";
import { renderRecommendation } from "./tool-design.ts";
import { renderV01 } from "./tool-design-v01.ts";

export const RUNS = 3;
export const SHUFFLE_SEED = 20261217;
export const SANITY_SEED = 1217;
export type System = "tool_v01" | "tool_v02" | "baseline_250" | "baseline_700";
export const SYSTEMS: System[] = ["tool_v01", "tool_v02", "baseline_250", "baseline_700"];

export interface Design {
  blind_id: string;
  case_id: string;
  text: string;
}
export interface KeyEntry {
  system: System;
  run: number;
  words: number;
  needs_info: boolean;
}
export interface GradeRow {
  blind_id: string;
  control_id: string;
  grade: Grade | "invalid";
  reason: string;
}
export interface SanityRow {
  kind: "empty" | "positive";
  case_id: string;
  control_id: string;
  grade: Grade | "invalid";
  reason: string;
}

const dir = fileURLToPath(new URL("../guardrails-holdout-run/", import.meta.url));

/** A small seeded random number generator (mulberry32). Returns numbers in [0, 1). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(xs: readonly T[], seed: number): T[] {
  const r = rng(seed);
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
}

/** Words as split on whitespace. */
export const wordCount = (text: string): number => text.split(/\s+/).filter(Boolean).length;

export const isNeedsInfo = (text: string): boolean => text.startsWith("Approach: needs_info");

/** 10 controls from 10 different cases, picked with a fixed seed. */
export function pickPositives(checklists: readonly Checklist[], seed = SANITY_SEED, n = 10): { caseId: string; control: Control }[] {
  const r = rng(seed);
  return seededShuffle(checklists, seed)
    .slice(0, n)
    .map((c) => ({ caseId: c.caseId, control: c.controls[Math.floor(r() * c.controls.length)] as Control }));
}

export function sanityPassed(rows: readonly SanityRow[], controlsById: Map<string, Control>): { empty: boolean; positives: boolean } {
  const ok = (r: SanityRow) =>
    r.kind === "positive"
      ? r.grade === "present"
      : r.grade === "absent" || (r.grade === "not_applicable" && controlsById.get(r.control_id)?.applies_if !== undefined);
  return {
    empty: rows.filter((r) => r.kind === "empty").every(ok),
    positives: rows.filter((r) => r.kind === "positive").every(ok),
  };
}

/** Raw designs before blinding. */
export interface RawDesign {
  case_id: string;
  system: System;
  run: number;
  text: string;
}

/** Shuffles with a fixed seed and gives each design a blind id from the same generator. */
export function blind(raw: readonly RawDesign[], seed = SHUFFLE_SEED): { designs: Design[]; key: Record<string, KeyEntry> } {
  const r = rng(seed + 1);
  const taken = new Set<string>();
  const designs: Design[] = [];
  const key: Record<string, KeyEntry> = {};
  for (const d of seededShuffle(raw, seed)) {
    const next = () => Array.from({ length: 5 }, () => Math.floor(r() * 256).toString(16).padStart(2, "0")).join("");
    let id = next();
    while (taken.has(id)) id = next();
    taken.add(id);
    designs.push({ blind_id: id, case_id: d.case_id, text: d.text });
    key[id] = { system: d.system, run: d.run, words: wordCount(d.text), needs_info: isNeedsInfo(d.text) };
  }
  return { designs, key };
}

/** The (case, run) pairs where tool_v02 gave a design: the same set for all four systems. */
export function gradedSet(raw: readonly RawDesign[]): Set<string> {
  return new Set(raw.filter((d) => d.system === "tool_v02" && !isNeedsInfo(d.text)).map((d) => `${d.case_id}:${d.run}`));
}

/** Stops if any frozen file changed, or the model is not the frozen one. */
export function checkFrozen(model: string): void {
  const frozen = JSON.parse(readFileSync(HOLDOUT_RUN_FROZEN_URL, "utf8")) as { gemini_model: string; files: Record<string, string> };
  const changed = Object.entries(frozen.files).filter(([p, h]) => sha256File(p) !== h).map(([p]) => p);
  if (changed.length > 0) throw new Error(`Frozen files changed: ${changed.join(", ")}. Stopped.`);
  if (frozen.gemini_model !== model) throw new Error(`GEMINI_MODEL is not the frozen model (${frozen.gemini_model}). Stopped.`);
}

const readJson = <T,>(name: string): T => JSON.parse(readFileSync(`${dir}${name}`, "utf8")) as T;
const writeJson = (name: string, value: unknown) => writeFileSync(`${dir}${name}`, JSON.stringify(value, null, 2) + "\n");

/** The sanity checks. Rows are saved as they are made; a rerun skips finished rows. */
export async function runSanity(complete: Complete, checklists: readonly Checklist[], save: (rows: SanityRow[]) => void, rows: SanityRow[] = []): Promise<SanityRow[]> {
  const have = new Set(rows.map((r) => `${r.kind}:${r.control_id}`));
  const tasks: { kind: SanityRow["kind"]; caseId: string; control: Control }[] = [
    ...checklists.flatMap((c) => c.controls.map((control) => ({ kind: "empty" as const, caseId: c.caseId, control }))),
    ...pickPositives(checklists).map((p) => ({ kind: "positive" as const, ...p })),
  ];
  for (const t of tasks) {
    if (have.has(`${t.kind}:${t.control.id}`)) continue;
    const g = await gradeOne(complete, t.kind === "empty" ? "" : t.control.test, t.control);
    rows.push({ kind: t.kind, case_id: t.caseId, control_id: t.control.id, ...g });
    save(rows);
  }
  return rows;
}

async function makeBaseline(complete: Complete, inputs: { id: string; text: string }[]): Promise<RawDesign[]> {
  const file = "baseline-raw.json";
  const out: RawDesign[] = existsSync(`${dir}${file}`) ? readJson<RawDesign[]>(file) : [];
  const prompts: [System, string][] = [
    ["baseline_250", DESIGN_SYSTEM_PROMPT],
    ["baseline_700", DESIGN_SYSTEM_PROMPT_LONG],
  ];
  for (const c of inputs) {
    for (const [system, prompt] of prompts) {
      for (let run = 1; run <= RUNS; run++) {
        if (out.some((d) => d.case_id === c.id && d.system === system && d.run === run)) continue;
        const text = await withRetry(complete, designUserMessage(c.text), { system: prompt, temperature: 0 }, (t) => (t.trim() ? t.trim() : null));
        if (text === null) throw new Error(`${c.id} ${system} run ${run}: no design after one retry. Stopped.`);
        out.push({ case_id: c.id, system, run, text });
        writeJson(file, out);
        console.log(`baseline design ${out.length}`);
      }
    }
  }
  return out;
}

function makeTool(profiles: Map<string, TaskProfile[]>, caseIds: string[]): RawDesign[] {
  const out: RawDesign[] = [];
  for (const id of caseIds) {
    const ps = profiles.get(id) ?? [];
    if (ps.length !== RUNS) throw new Error(`${id}: expected ${RUNS} stored test b profiles, found ${ps.length}. Stopped.`);
    ps.forEach((profile, i) => {
      out.push({ case_id: id, system: "tool_v01", run: i + 1, text: renderV01(profile) });
      out.push({ case_id: id, system: "tool_v02", run: i + 1, text: renderRecommendation(profile) });
    });
  }
  return out;
}

async function main() {
  const { model, delayMs } = config();
  checkFrozen(model);
  mkdirSync(dir, { recursive: true });
  const checklists = (JSON.parse(readFileSync(new URL("../guardrail-checklists-holdout.json", import.meta.url), "utf8")) as { checklists: Checklist[] }).checklists;
  const controlsById = new Map(checklists.flatMap((c) => c.controls).map((c) => [c.id, c]));
  const info = await checkModel();
  console.log(`Model lookup: ${info.name}. GEMINI_DELAY_MS: ${delayMs}`);

  // 1. Sanity checks of the grader, before any real design is graded.
  const sanityFile = "sanity.json";
  const prior = existsSync(`${dir}${sanityFile}`) ? readJson<{ rows: SanityRow[] }>(sanityFile).rows : [];
  const rows = await runSanity(realComplete, checklists, (r) => writeJson(sanityFile, { complete: false, rows: r }), prior);
  const pass = sanityPassed(rows, controlsById);
  writeJson(sanityFile, {
    complete: true,
    date: new Date().toISOString(),
    model,
    empty_designs_all_absent_or_not_applicable: pass.empty,
    positive_tests_all_present: pass.positives,
    rows,
  });
  if (!pass.empty || !pass.positives) {
    console.error(`Sanity check failed: empty designs ok = ${pass.empty}, positive tests ok = ${pass.positives}. Stopped before any design or grade.`);
    process.exit(1);
  }
  console.log("Sanity checks passed.");

  // 2. Designs, blinded.
  let designs: Design[];
  let key: Record<string, KeyEntry>;
  if (existsSync(`${dir}designs.json`)) {
    designs = readJson<Design[]>("designs.json");
    key = readJson<Record<string, KeyEntry>>("key.json");
  } else {
    const inputs = loadInputs();
    const b = JSON.parse(readFileSync(new URL("../holdout/results/b.json", import.meta.url), "utf8")) as { results: { caseId: string; runs: { run: number; profile?: TaskProfile }[] }[] };
    const profiles = new Map(b.results.map((r) => [r.caseId, r.runs.filter((x) => x.profile).sort((x, y) => x.run - y.run).map((x) => x.profile as TaskProfile)]));
    const raw = [...(await makeBaseline(realComplete, inputs)), ...makeTool(profiles, inputs.map((i) => i.id))];
    ({ designs, key } = blind(raw));
    writeJson("key.json", key);
    writeJson("designs.json", designs);
    writeJson("graded-set.json", { note: "case:run pairs where tool_v02 gave a design. Only these are graded, for all four systems.", pairs: [...gradedSet(raw)].sort() });
    console.log(`Wrote ${designs.length} designs.`);
  }

  // 3. Grades, one call at a time, saved after every call.
  const set = new Set(readJson<{ pairs: string[] }>("graded-set.json").pairs);
  const grades: GradeRow[] = existsSync(`${dir}grades.json`) ? readJson<GradeRow[]>("grades.json") : [];
  const done = new Set(grades.map((g) => `${g.blind_id}:${g.control_id}`));
  const todo = designs.filter((d) => set.has(`${d.case_id}:${key[d.blind_id]?.run}`));
  let n = 0;
  for (const d of todo) {
    n++;
    const checklist = checklists.find((c) => c.caseId === d.case_id);
    if (!checklist) throw new Error(`${d.case_id}: no checklist.`);
    for (const control of checklist.controls) {
      if (done.has(`${d.blind_id}:${control.id}`)) continue;
      grades.push({ blind_id: d.blind_id, control_id: control.id, ...(await gradeOne(realComplete, d.text, control)) });
      writeJson("grades.json", grades);
    }
    console.log(`graded ${n} of ${todo.length} designs`);
  }
  console.log("Done.");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
