/**
 * Dev-only run on the 12 dev cases in evals/cases-v0.2.json, before the freeze.
 * It never reads holdout-v0.2/ (no posts, no labels, no local/). It writes to evals/results/v0.2-dev/ only.
 *
 *   node src/hybrid/dev-run.ts            prints the plan (calls, no model) and stops
 *   node src/hybrid/dev-run.ts --go       runs it (needs GEMINI_API_KEY and GEMINI_MODEL in .env)
 *
 * Arms, as in the holdout run: a = hand-written profile into the current rules (no model),
 * b = model fills ten fields then current rules, c = model picks an approach, d = nine fields then npm 0.1.0 rules.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { recommend, type TaskProfile } from "@agent-fit/core";
import { core010 } from "../core-v010.ts";
import { checkModel, complete as realComplete, config } from "../llm.ts";
import { runB, runC, runD } from "./run.ts";

const RUNS = 3;
const casesUrl = new URL("../../cases-v0.2.json", import.meta.url);
const outDir = fileURLToPath(new URL("../../results/v0.2-dev/", import.meta.url));

interface DevCase {
  id: string;
  description: string;
  profile: TaskProfile;
  expected: string;
}
export const loadDevCases = (): DevCase[] => JSON.parse(readFileSync(casesUrl, "utf8")) as DevCase[];

export const plan = (cases: readonly DevCase[]) => ({ cases: cases.length, runsPerCase: RUNS, modelCalls: cases.length * RUNS * 3, arms: ["b", "c", "d"] });

async function main() {
  const cases = loadDevCases();
  console.log(JSON.stringify(plan(cases)));
  if (!process.argv.includes("--go")) return;
  const meta = { model: config().model, date: new Date().toISOString(), runs_per_case: RUNS, note: "dev cases only, before the freeze" };
  mkdirSync(outDir, { recursive: true });
  const write = (name: string, results: unknown) => writeFileSync(`${outDir}${name}.json`, JSON.stringify({ meta, results }, null, 2) + "\n");
  await checkModel();
  write("a", cases.map((c) => {
    const r = recommend(c.profile);
    const { toolLoopInOneStep: _dropped, ...nine } = c.profile;
    const old = core010.recommend(nine as never);
    return { caseId: c.id, expected: c.expected, outcome: r.approach, asked: r.approach === "needs_info" ? r.questions?.map((q) => q.field) : undefined, outcome_v010: old.approach };
  }));
  for (const [name, fn] of [["b", runB], ["c", runC], ["d", runD]] as const) {
    const results = [];
    for (const c of cases) {
      const runs = [];
      for (let r = 1; r <= RUNS; r++) runs.push(await fn(realComplete, c.description, r));
      results.push({ caseId: c.id, expected: c.expected, runs });
    }
    write(name, results);
    console.log(`${name}: done, ${results.length} cases`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
