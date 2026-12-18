/**
 * The tool-assisted guardrail run (exploratory). See guardrails-assisted-run/PREREG.md.
 *
 *   node src/guardrails-assisted-run.ts
 *
 * a. 41 llm_with_tool designs (task text + the stored tool_v02 text of the same case and run).
 * c. Grader sanity check (same as the earlier run). Stops if it fails. Done before any grading.
 * b. Blind grades of the 41 designs, every control, one grader call each.
 * d. Stability: 10 baseline_700 designs regraded, compared with the old grades.
 *
 * Any failed call, invalid grade or mismatch stops the run. Safe to rerun after a crash only for
 * finished steps; nothing is edited by hand. The API key is never printed.
 */
import { appendFileSync, existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DESIGN_WITH_TOOL_SYSTEM_PROMPT, designWithToolUserMessage } from "./design-with-tool-prompt.ts";
import { sha256File } from "./freeze.ts";
import { ASSISTED_FROZEN_URL } from "./guardrails-assisted-freeze.ts";
import { rng, runSanity, sanityPassed, seededShuffle, wordCount, type GradeRow, type KeyEntry as OldKey, type SanityRow, type Design as OldDesign } from "./guardrails-holdout-run.ts";
import { gradeOne, withRetry, type Checklist, type Control } from "./guardrails-run.ts";
import { loadInputs } from "./holdout-run.ts";
import type { Complete } from "./llm-label.ts";
import { checkModel, complete as realComplete, config } from "./llm.ts";

export const STABILITY_SEED = 20261218;
export const BLIND_SEED = 20261219;
export const STABILITY_PICK = ["r05:1", "r01:3", "h01:3", "r04:2", "h10:1", "r03:1", "h09:3", "r04:3", "h02:2", "r03:3"];

export interface AssistedDesign {
  blind_id: string;
  case_id: string;
  text: string;
}
export interface AssistedKey {
  system: "llm_with_tool";
  run: number;
  words: number;
}
export interface StabilityRow {
  pair: string;
  old_blind_id: string;
  control_id: string;
  old_grade: string;
  new_grade: string;
  new_reason: string;
  identical: boolean;
}

const here = new URL("../guardrails-assisted-run/", import.meta.url);
const old = new URL("../guardrails-holdout-run/", import.meta.url);
const readJson = <T,>(base: URL, name: string): T => JSON.parse(readFileSync(new URL(name, base), "utf8")) as T;
const writeJson = (name: string, v: unknown) => writeFileSync(fileURLToPath(new URL(name, here)), JSON.stringify(v, null, 2) + "\n");

export function checkFrozen(model: string): void {
  const frozen = JSON.parse(readFileSync(ASSISTED_FROZEN_URL, "utf8")) as { gemini_model: string; files: Record<string, string> };
  const changed = Object.entries(frozen.files).filter(([p, h]) => sha256File(p) !== h).map(([p]) => p);
  if (changed.length > 0) throw new Error(`Frozen files changed: ${changed.join(", ")}. Stopped.`);
  if (frozen.gemini_model !== model) throw new Error(`GEMINI_MODEL is not the frozen model (${frozen.gemini_model}). Stopped.`);
}

let calls = 0;
/** Raw replies of the grading call in progress (logging only). Never contains the key. */
let replies: { status: string; text: string; detail?: string }[] = [];
const counted: Complete = async (p, o) => {
  calls++;
  const r = await realComplete(p, o);
  // Token usage per call, to a git-ignored file (*.log). Logging only.
  appendFileSync(fileURLToPath(new URL("token-usage.log", here)), JSON.stringify({ t: new Date().toISOString(), status: r.status, in: r.inputTokens, out: r.outputTokens, thinking: r.thinkingTokens, retries: r.retries }) + "\n");
  // A cap, quota, rate-limit or permission error is not a grade and not an invalid: stop at once.
  if (r.status === "error" && /API error (403|429)|quota|RESOURCE_EXHAUSTED|spend cap|PERMISSION_DENIED/i.test(r.detail ?? "")) {
    throw new Error(`Cap, quota or rate-limit error, stopped at once: ${r.detail}`);
  }
  replies.push({ status: r.status, text: r.text.slice(0, 4000), ...(r.detail !== undefined && { detail: r.detail }) });
  return r;
};
interface InvalidLogEntry {
  where: "grading" | "stability";
  blind_id: string;
  control_id: string;
  class: "A" | "B" | "unknown";
  note: string;
  replies: { status: string; text: string; detail?: string }[];
}
const invalidLog: InvalidLogEntry[] = [];
const MAX_INVALID = 3;
/** Grades one control. An invalid result is logged with its raw replies; more than 3 in total stops the run. */
async function gradeLogged(where: InvalidLogEntry["where"], blindId: string, text: string, control: Control, invalidSoFar: () => number) {
  replies = [];
  const g = await gradeOne(counted, text, control);
  if (g.grade === "invalid") {
    invalidLog.push({ where, blind_id: blindId, control_id: control.id, class: "unknown", note: "classify from replies: A = status not ok, empty or broken JSON; B = valid JSON but bad grade value or refusal", replies });
    writeJson("invalid-log.json", invalidLog);
    if (invalidSoFar() + 1 > MAX_INVALID) throw new Error(`More than ${MAX_INVALID} invalid grades. Stopped for review.`);
  }
  return g;
}

async function main() {
  const { model, delayMs } = config();
  checkFrozen(model);
  const info = await checkModel();
  console.log(`Model lookup: ${info.name}. GEMINI_DELAY_MS: ${delayMs}`);

  const checklists = (JSON.parse(readFileSync(new URL("../guardrail-checklists-holdout.json", import.meta.url), "utf8")) as { checklists: Checklist[] }).checklists;
  const controlsById = new Map(checklists.flatMap((c) => c.controls).map((c) => [c.id, c]));
  const pairs = readJson<{ pairs: string[] }>(old, "graded-set.json").pairs;
  const oldDesigns = readJson<OldDesign[]>(old, "designs.json");
  const oldKey = readJson<Record<string, OldKey>>(old, "key.json");
  const oldGrades = readJson<GradeRow[]>(old, "grades.json");
  const find = (system: string, pair: string) => {
    const [c, r] = pair.split(":");
    const hits = oldDesigns.filter((d) => d.case_id === c && oldKey[d.blind_id]?.system === system && String(oldKey[d.blind_id]?.run) === r);
    if (hits.length !== 1) throw new Error(`${pair} ${system}: expected 1 design, found ${hits.length}. Stopped.`);
    return hits[0] as OldDesign;
  };
  const pick = seededShuffle(pairs, STABILITY_SEED).slice(0, 10);
  if (pick.join() !== STABILITY_PICK.join()) throw new Error("The stability pick differs from PREREG.md. Stopped.");

  // a. Designs.
  const prog = "designs-progress.json";
  let designs: AssistedDesign[];
  let key: Record<string, AssistedKey>;
  if (existsSync(fileURLToPath(new URL("designs.json", here)))) {
    designs = readJson(here, "designs.json");
  } else {
    const inputs = loadInputs();
    const raw: { pair: string; case_id: string; run: number; text: string }[] = existsSync(fileURLToPath(new URL(prog, here))) ? readJson(here, prog) : [];
    for (const pair of pairs) {
      if (raw.some((x) => x.pair === pair)) continue;
      const [c, r] = pair.split(":") as [string, string];
      const task = inputs.find((i) => i.id === c);
      if (!task) throw new Error(`${c}: no task text. Stopped.`);
      const toolText = find("tool_v02", pair).text;
      const text = await withRetry(counted, designWithToolUserMessage(task.text, toolText), { system: DESIGN_WITH_TOOL_SYSTEM_PROMPT, temperature: 0 }, (t) => (t.trim() ? t.trim() : null));
      if (text === null) throw new Error(`${pair}: no design after one retry. Stopped.`);
      raw.push({ pair, case_id: c, run: Number(r), text });
      writeJson(prog, raw);
      console.log(`design ${raw.length} of ${pairs.length}`);
    }
    const g = rng(BLIND_SEED + 1);
    const taken = new Set<string>();
    designs = [];
    key = {};
    for (const d of seededShuffle(raw, BLIND_SEED)) {
      const next = () => Array.from({ length: 5 }, () => Math.floor(g() * 256).toString(16).padStart(2, "0")).join("");
      let id = next();
      while (taken.has(id)) id = next();
      taken.add(id);
      designs.push({ blind_id: id, case_id: d.case_id, text: d.text });
      key[id] = { system: "llm_with_tool", run: d.run, words: wordCount(d.text) };
    }
    writeJson("key.json", key);
    writeJson("designs.json", designs);
    unlinkSync(fileURLToPath(new URL(prog, here)));
    console.log(`Wrote ${designs.length} designs.`);
  }

  // c. Sanity check, before any grading.
  const sanityPath = fileURLToPath(new URL("sanity.json", here));
  const prior = existsSync(sanityPath) ? readJson<{ rows: SanityRow[] }>(here, "sanity.json").rows : [];
  const rows = await runSanity(counted, checklists, (r) => writeJson("sanity.json", { complete: false, rows: r }), prior);
  const pass = sanityPassed(rows, controlsById);
  writeJson("sanity.json", { complete: true, date: new Date().toISOString(), model, empty_designs_all_absent_or_not_applicable: pass.empty, positive_tests_all_present: pass.positives, rows });
  if (!pass.empty || !pass.positives) {
    console.error(`Sanity check failed: empty ok = ${pass.empty}, positives ok = ${pass.positives}. Stopped before any grading.`);
    writeJson("run-meta.json", { calls_this_session: calls, stopped: "sanity" });
    process.exit(1);
  }
  console.log("Sanity checks passed.");

  // b. Blind grades.
  const gradesPath = fileURLToPath(new URL("grades.json", here));
  const grades: GradeRow[] = existsSync(gradesPath) ? readJson(here, "grades.json") : [];
  const done = new Set(grades.map((g) => `${g.blind_id}:${g.control_id}`));
  const stabPath = fileURLToPath(new URL("stability.json", here));
  const stab: StabilityRow[] = existsSync(stabPath) ? readJson<{ rows: StabilityRow[] }>(here, "stability.json").rows : [];
  // Known before logging existed: the first run stopped on this grade (built-in retry already ran, raw reply not saved).
  if (!done.has("3a9a6dd8b7:h01-3")) {
    grades.push({ blind_id: "3a9a6dd8b7", control_id: "h01-3", grade: "invalid", reason: "no valid grade after one retry (first session; raw reply not saved, class unknown)" });
    invalidLog.push({ where: "grading", blind_id: "3a9a6dd8b7", control_id: "h01-3", class: "unknown", note: "raw reply was not saved before logging was added", replies: [] });
    writeJson("grades.json", grades);
    writeJson("invalid-log.json", invalidLog);
    done.add("3a9a6dd8b7:h01-3");
  }
  const gradingInvalid = () => grades.filter((g) => g.grade === "invalid").length;
  let n = 0;
  for (const d of designs) {
    n++;
    const checklist = checklists.find((c) => c.caseId === d.case_id);
    if (!checklist) throw new Error(`${d.case_id}: no checklist. Stopped.`);
    for (const control of checklist.controls) {
      if (done.has(`${d.blind_id}:${control.id}`)) continue;
      const g = await gradeLogged("grading", d.blind_id, d.text, control, () => gradingInvalid() + stab.filter((x) => x.new_grade === "invalid").length);
      grades.push({ blind_id: d.blind_id, control_id: control.id, ...g });
      writeJson("grades.json", grades);
    }
    console.log(`graded ${n} of ${designs.length} designs`);
  }

  // d. Stability regrades of 10 baseline_700 designs.
  const haveS = new Set(stab.map((s) => `${s.old_blind_id}:${s.control_id}`));
  for (const pair of pick) {
    const d = find("baseline_700", pair);
    for (const control of (checklists.find((c) => c.caseId === d.case_id) as Checklist).controls) {
      if (haveS.has(`${d.blind_id}:${control.id}`)) continue;
      const before = oldGrades.find((g) => g.blind_id === d.blind_id && g.control_id === control.id);
      if (!before) throw new Error(`No old grade for ${d.blind_id} ${control.id}. Stopped.`);
      const g = await gradeLogged("stability", d.blind_id, d.text, control as Control, () => gradingInvalid() + stab.filter((x) => x.new_grade === "invalid").length);
      stab.push({ pair, old_blind_id: d.blind_id, control_id: control.id, old_grade: before.grade, new_grade: g.grade, new_reason: g.reason, identical: before.grade === g.grade });
      writeJson("stability.json", { complete: false, rows: stab });
    }
    console.log(`stability ${pair} done`);
  }
  const identical = stab.filter((s) => s.identical).length;
  writeJson("stability.json", { complete: true, model, seed: STABILITY_SEED, graded: stab.length, identical, percent_identical: (identical / stab.length) * 100, rows: stab });
  writeJson("run-meta.json", { calls_this_session: calls, note: "Counts every model call made by the final session of this script, including retries; calls before a crash and rerun are not included." });
  console.log(`Done. Model calls this session: ${calls}.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
