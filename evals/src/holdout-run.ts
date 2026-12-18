/**
 * The holdout run, once, on h01 to h10 and r01 to r05. Same prompts, parsers, adapter and rules as the
 * dev-set runs (run.ts). Nothing here is tuned.
 *
 *   a) rules only: the reference's agreed profile goes into recommend(). Contested fields are unknown.
 *   b) end to end: the Gemini profile-filling step (e2ePrompt), then recommend(). 3 runs per case.
 *   c) baseline: Gemini picks a design directly (baselinePrompt). 3 runs per case.
 *
 *   pnpm eval:holdout-run
 *
 * Inputs: the full local post for h01 to h10 (evals/holdout/local/<id>.txt) and the text in
 * evals/real/cases.json for r01 to r05. Reference: evals/holdout/labels/reference.json.
 * Writes evals/holdout/results/{a,b,c}.json: labels, designs and profile values only. Any free text
 * that repeats 6 words from the post or task is replaced, so no post or task text is stored.
 * Stops before the run if a frozen file or the model name changed, and will not overwrite results.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ALL_FIELDS, DEFAULT_REVIEW_THRESHOLD_PER_DAY, TaskProfileSchema, recommend, type Approach, type TaskProfile } from "@agent-fit/core";
import { baselinePrompt, parseAnswer } from "./baseline-prompt.ts";
import { e2ePrompt, parseProfile } from "./e2e-prompt.ts";
import { FROZEN_URL, changedFrozenFiles } from "./freeze.ts";
import { loadHoldout } from "./holdout.ts";
import { quotesPost, sha256 } from "./llm-label.ts";
import { checkModel, complete as realComplete, config, type CallStatus, type Completion } from "./llm.ts";
import { loadReal } from "./real.ts";

export const RUNS = 3;
export type Outcome = Approach | "needs_info";
export type RunStatus = CallStatus | "unparseable";
type Complete = (prompt: string) => Promise<Completion>;

export interface RunB {
  run: number;
  outcome: Outcome | null;
  status: RunStatus;
  detail?: string;
  profile?: TaskProfile;
  asked?: string[];
  retries: number;
  tokens: { input: number; output: number; thinking: number };
}
export interface RunC {
  run: number;
  outcome: Outcome | null;
  status: RunStatus;
  detail?: string;
  reason?: string | null;
  retries: number;
  tokens: { input: number; output: number; thinking: number };
}
export interface ResultA {
  caseId: string;
  outcome: Outcome;
  asked?: string[];
  profile: TaskProfile;
}
export interface ReferenceFile {
  cases: { case_id: string; recommended_design: Outcome | null; agreed: Record<string, string>; contested: string[]; contested_case: boolean }[];
}

/** Free text goes into a results file only if it does not repeat a run of 6 words from the post or task. */
export function scrub(text: string | null | undefined, source: string): string | undefined {
  if (!text) return undefined;
  return quotesPost(text, source, "") ? "[removed: repeated post or task text]" : text.slice(0, 300);
}

/** The reference's agreed profile. Contested fields are unknown. volumePerDay is stored as a band, so it becomes a number in that band. */
export function profileFromReference(agreed: Record<string, string>): TaskProfile {
  const raw: Record<string, string | number> = {};
  for (const f of ALL_FIELDS) {
    const v = agreed[f] ?? "unknown";
    raw[f] = f !== "volumePerDay" ? v : v === "above_threshold" ? DEFAULT_REVIEW_THRESHOLD_PER_DAY + 1 : v === "at_or_below_threshold" ? 1 : "unknown";
  }
  return TaskProfileSchema.parse(raw);
}

const outcomeOf = (p: TaskProfile) => {
  const r = recommend(p);
  return { outcome: r.approach as Outcome, asked: r.approach === "needs_info" ? r.questions.map((q) => q.field) : undefined };
};

export function runA(ref: ReferenceFile): ResultA[] {
  return ref.cases.map((c) => {
    const profile = profileFromReference(c.agreed);
    return { caseId: c.case_id, profile, ...outcomeOf(profile) };
  });
}

export async function runB(complete: Complete, text: string, run: number): Promise<RunB> {
  const res = await complete(e2ePrompt(text));
  const tokens = { input: res.inputTokens, output: res.outputTokens, thinking: res.thinkingTokens };
  if (res.status !== "ok") return { run, outcome: null, status: res.status, detail: scrub(res.detail, text), retries: res.retries, tokens };
  const parsed = parseProfile(res.text);
  if (!parsed.ok) return { run, outcome: null, status: "unparseable", detail: scrub(parsed.error, text), retries: res.retries, tokens };
  const { outcome, asked } = outcomeOf(parsed.profile);
  return { run, outcome, status: "ok", profile: parsed.profile, asked, retries: res.retries, tokens };
}

export async function runC(complete: Complete, text: string, run: number): Promise<RunC> {
  const res = await complete(baselinePrompt(text));
  const tokens = { input: res.inputTokens, output: res.outputTokens, thinking: res.thinkingTokens };
  if (res.status !== "ok") return { run, outcome: null, status: res.status, detail: scrub(res.detail, text), retries: res.retries, tokens };
  const parsed = parseAnswer(res.text);
  if (!parsed.approach) return { run, outcome: null, status: "unparseable", detail: "reply did not name one of the four approaches", retries: res.retries, tokens };
  return { run, outcome: parsed.approach, status: "ok", reason: scrub(parsed.reason, text) ?? null, retries: res.retries, tokens };
}

/** The text each case is run on. Posts come from the local folder and must match hashes.json. */
export function loadInputs(): { id: string; text: string }[] {
  const hashes = JSON.parse(readFileSync(new URL("../holdout/hashes.json", import.meta.url), "utf8")) as { id: string; sha256: string }[];
  const inputs: { id: string; text: string }[] = [];
  for (const c of loadHoldout()) {
    const file = new URL(`../holdout/local/${c.id}.txt`, import.meta.url);
    if (!existsSync(file)) throw new Error(`${c.id}: no local text. Run pnpm eval:fetch-holdout first.`);
    const text = readFileSync(file, "utf8");
    if (sha256(text) !== hashes.find((h) => h.id === c.id)?.sha256) throw new Error(`${c.id}: the local text does not match hashes.json. Stopped.`);
    inputs.push({ id: c.id, text });
  }
  for (const c of loadReal()) inputs.push({ id: c.id, text: c.text });
  return inputs;
}

/** Stops if any frozen file changed, or the model name is not the frozen one. */
export function checkFrozen(model: string): string {
  const frozen = JSON.parse(readFileSync(FROZEN_URL, "utf8")) as { gemini_model: string; files: Record<string, string> };
  const changed = changedFrozenFiles(frozen.files);
  if (changed.length > 0) throw new Error(`Frozen files changed: ${changed.join(", ")}. Stopped.`);
  if (frozen.gemini_model !== model) throw new Error(`GEMINI_MODEL is not the frozen model (${frozen.gemini_model}). Stopped.`);
  return sha256(readFileSync(FROZEN_URL, "utf8"));
}

async function main() {
  const dir = fileURLToPath(new URL("../holdout/results/", import.meta.url));
  for (const f of ["a", "b", "c"]) if (existsSync(`${dir}${f}.json`)) throw new Error(`${dir}${f}.json exists. The holdout runs once; nothing was overwritten.`);
  const { model } = config();
  const frozenSha = checkFrozen(model);
  const ref = JSON.parse(readFileSync(new URL("../holdout/labels/reference.json", import.meta.url), "utf8")) as ReferenceFile;
  const inputs = loadInputs();
  if (inputs.length !== ref.cases.length || inputs.some((c, i) => c.id !== ref.cases[i]?.case_id)) throw new Error("The inputs and reference.json do not list the same cases in the same order.");
  const meta = { model, date: new Date().toISOString(), runs_per_case: RUNS, frozen_json_sha256: frozenSha };
  mkdirSync(dir, { recursive: true });

  writeFileSync(`${dir}a.json`, JSON.stringify({ meta, results: runA(ref) }, null, 2) + "\n");
  console.log("a: done (rules only, no API calls)");

  const info = await checkModel();
  console.log(`Model lookup: ${info.name}`);
  const b: { caseId: string; runs: RunB[] }[] = [];
  for (const c of inputs) {
    const runs: RunB[] = [];
    for (let r = 1; r <= RUNS; r++) runs.push(await runB(realComplete, c.text, r));
    b.push({ caseId: c.id, runs });
    console.log(`b: ${c.id} done`);
  }
  writeFileSync(`${dir}b.json`, JSON.stringify({ meta, results: b }, null, 2) + "\n");

  const c: { caseId: string; runs: RunC[] }[] = [];
  for (const i of inputs) {
    const runs: RunC[] = [];
    for (let r = 1; r <= RUNS; r++) runs.push(await runC(realComplete, i.text, r));
    c.push({ caseId: i.id, runs });
    console.log(`c: ${i.id} done`);
  }
  writeFileSync(`${dir}c.json`, JSON.stringify({ meta, results: c }, null, 2) + "\n");
  console.log("Wrote results/a.json, b.json, c.json. Score them with pnpm eval:holdout-score.");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
