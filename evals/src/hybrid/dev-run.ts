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
const TOKEN_CAP = 500_000;
const used = { input: 0, output: 0, thinking: 0 };
const total = () => used.input + used.output + used.thinking;
const cost = () => (used.input * 0.75 + (used.output + used.thinking) * 3.75) / 1e6;
const capped: typeof realComplete = async (prompt) => {
  if (total() >= TOKEN_CAP) throw new Error(`Token cap ${TOKEN_CAP} reached (${total()}). Stopped.`);
  const r = await realComplete(prompt);
  used.input += r.inputTokens;
  used.output += r.outputTokens;
  used.thinking += r.thinkingTokens;
  return r;
};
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
    const nine = Object.fromEntries(Object.entries(c.profile).filter(([field]) => field !== "toolLoopInOneStep"));
    const old = core010.recommend(nine as never);
    return { caseId: c.id, expected: c.expected, outcome: r.approach, asked: r.approach === "needs_info" ? r.questions?.map((q) => q.field) : undefined, outcome_v010: old.approach };
  }));
  try {
    for (const [name, fn] of [["b", runB], ["c", runC], ["d", runD]] as const) {
      const results: { caseId: string; expected: string; runs: unknown[] }[] = [];
      try {
        for (const c of cases) {
          const runs: unknown[] = [];
          results.push({ caseId: c.id, expected: c.expected, runs });
          for (let r = 1; r <= RUNS; r++) runs.push(await fn(capped, c.description, r));
        }
      } finally {
        write(name, results);
      }
      console.log(`${name}: done, ${results.length} cases, tokens so far ${total()}`);
    }
  } finally {
    writeFileSync(`${outDir}usage.json`, JSON.stringify({ ...used, total: total(), cost_usd: Number(cost().toFixed(4)), rates_per_M_usd: { input: 0.75, output_and_thinking: 3.75 } }, null, 2) + "\n");
    console.log(`usage ${JSON.stringify(used)} total ${total()} cost $${cost().toFixed(4)}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
