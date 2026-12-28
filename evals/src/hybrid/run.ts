/**
 * The v0.2 holdout run, once. It refuses to start without a valid frozen-v0.2.json.
 *
 *   a) the human profile into the current rules. No model.
 *   b) the model fills the ten-field profile, then the current rules
 *   c) baseline: the model picks one of the five approaches
 *   d) the model fills the nine-field profile (exact v0.1 prompt), then the npm 0.1.0 rules
 *
 *   node src/hybrid/run.ts
 *
 * Writes evals/holdout-v0.2/results/{a,b,c,d}.json: designs, profile values and counts only. Free text
 * that repeats 6 words from a post is replaced.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { recommend, type TaskProfile } from "@agent-fit/core";
import { core010 } from "../core-v010.ts";
import { V020_FROZEN, V020_RESULTS, liveProblems, readRepo, type Read } from "../frozen-archive.ts";
import { scrub, type Outcome, type ResultA, type RunB, type RunC } from "../holdout-run.ts";
import type { Labelled } from "../labels.ts";
import { sha256 } from "../llm-label.ts";
import { checkModel, complete as realComplete, config, type Completion } from "../llm.ts";
import { parseB, parseC, parseD, promptB, promptC, promptD, type Parsed } from "./prompts.ts";
import { firstLabels } from "./select.ts";
import { DIR, V02_LABELS, loadPassBar, loadSelection } from "./spec.ts";

type Complete = (prompt: string) => Promise<Completion>;
interface Answer {
  approach: Outcome;
  questions?: { field: string }[];
}

/** The profile a labeller wrote down. */
export function profileOf(l: Labelled): TaskProfile {
  const raw = Object.fromEntries(V02_LABELS.fields.map((f) => [f, f === "volumePerDay" && l.fields[f] !== "unknown" ? Number(l.fields[f]) : l.fields[f]]));
  const parsed = parseB(JSON.stringify(raw));
  if (!parsed.ok) throw new Error(`${l.id}: ${parsed.error}`);
  return parsed.value;
}

const outcome = (r: Answer) => ({ outcome: r.approach, asked: r.approach === "needs_info" ? r.questions?.map((q) => q.field) : undefined });

export const runA = (labels: readonly Labelled[]): ResultA[] =>
  labels.map((l) => {
    const profile = profileOf(l);
    return { caseId: l.id, profile, ...outcome(recommend(profile)) };
  });

/** Shared by b and d: one profile-filling call, then a rule set. */
async function profileRun<P>(complete: Complete, text: string, run: number, prompt: (t: string) => string, parse: (t: string) => Parsed<P>, rules: (p: P) => Answer): Promise<RunB> {
  const res = await complete(prompt(text));
  const base = { run, retries: res.retries, tokens: { input: res.inputTokens, output: res.outputTokens, thinking: res.thinkingTokens } };
  if (res.status !== "ok") return { ...base, outcome: null, status: res.status, detail: scrub(res.detail, text) };
  const parsed = parse(res.text);
  if (!parsed.ok) return { ...base, outcome: null, status: "unparseable", detail: scrub(parsed.error, text) };
  return { ...base, status: "ok", profile: parsed.value as TaskProfile, ...outcome(rules(parsed.value)) };
}
export const runB = (complete: Complete, text: string, run: number) => profileRun(complete, text, run, promptB, parseB, (p) => recommend(p));
export const runD = (complete: Complete, text: string, run: number) => profileRun(complete, text, run, promptD, parseD, (p) => core010.recommend(p));

export async function runC(complete: Complete, text: string, run: number): Promise<RunC> {
  const res = await complete(promptC(text));
  const base = { run, retries: res.retries, tokens: { input: res.inputTokens, output: res.outputTokens, thinking: res.thinkingTokens } };
  if (res.status !== "ok") return { ...base, outcome: null, status: res.status, detail: scrub(res.detail, text) };
  const parsed = parseC(res.text);
  if (!parsed.ok) return { ...base, outcome: null, status: "unparseable", detail: parsed.error };
  return { ...base, outcome: parsed.value.approach, status: "ok", reason: scrub(parsed.value.reason, text) ?? null };
}

/** Throws unless the freeze exists, every listed file still matches, the model is the frozen one and there is no result yet. */
export function checkStart(model: () => string, read: Read = readRepo): string {
  const text = read(V020_FROZEN);
  if (text === undefined) throw new Error(`${V020_FROZEN} does not exist. No model and no rules run on the holdout before the freeze.`);
  const problems = liveProblems(read);
  if (problems.length > 0) throw new Error(`The freeze does not hold: ${problems.join("; ")}. Stopped.`);
  const there = V020_RESULTS.filter((f) => read(f) !== undefined);
  if (there.length > 0) throw new Error(`Results exist: ${there.join(", ")}. The holdout runs once.`);
  const frozen = JSON.parse(String(text)) as { gemini_model: string };
  if (model() !== frozen.gemini_model) throw new Error(`GEMINI_MODEL is not the frozen model (${frozen.gemini_model}). Stopped.`);
  return sha256(String(text));
}

async function main() {
  const frozenSha = checkStart(() => config().model);
  // The freeze must be in history before the results are.
  const uncommitted = execFileSync("git", ["status", "--porcelain", "--", "."], { cwd: fileURLToPath(DIR), encoding: "utf8" }).trim();
  if (uncommitted !== "") throw new Error("Commit evals/holdout-v0.2 before the run.");
  const { runsPerCase } = loadPassBar();
  const ids = loadSelection().selected.map((s) => s.id);
  const labels = firstLabels().filter((l) => ids.includes(l.id));
  const hashes = JSON.parse(readFileSync(new URL("hashes.json", DIR), "utf8")) as { id: string; sha256: string }[];
  const inputs = ids.map((id) => {
    const file = new URL(`local/${id}.txt`, DIR);
    if (!existsSync(file)) throw new Error(`${id}: no local text.`);
    const text = readFileSync(file, "utf8");
    if (sha256(text) !== hashes.find((h) => h.id === id)?.sha256) throw new Error(`${id}: the local text does not match hashes.json. Stopped.`);
    return { id, text };
  });

  const meta = { model: config().model, date: new Date().toISOString(), runs_per_case: runsPerCase, frozen_json_sha256: frozenSha };
  const dir = fileURLToPath(new URL("results/", DIR));
  mkdirSync(dir, { recursive: true });
  const write = (name: string, results: unknown) => writeFileSync(`${dir}${name}.json`, JSON.stringify({ meta, results }, null, 2) + "\n");

  await checkModel();
  write("a", runA(labels));
  for (const [name, fn] of [["b", runB], ["c", runC], ["d", runD]] as const) {
    const results: { caseId: string; runs: (RunB | RunC)[] }[] = [];
    for (const i of inputs) {
      const runs: (RunB | RunC)[] = [];
      for (let r = 1; r <= runsPerCase; r++) runs.push(await fn(realComplete, i.text, r));
      results.push({ caseId: i.id, runs });
    }
    write(name, results);
    console.log(`${name}: done, ${results.length} cases`);
  }
  console.log("Score with: node src/hybrid/score.ts");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
