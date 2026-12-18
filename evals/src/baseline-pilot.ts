/**
 * Baseline pilot: an LLM picks an approach for each case directly, 3 runs per case.
 * The provider lives in llm.ts. This file never talks to a provider SDK.
 *
 *   node src/baseline-pilot.ts         print the prompt, model and call estimate, then exit
 *   node src/baseline-pilot.ts --run   make the calls and write evals/baseline-pilot.md
 */
import { writeFileSync, mkdirSync } from "node:fs";
import type { Approach } from "@agent-fit/core";
import { loadCases, RANK, type EvalCase } from "./cases.ts";
import { baselinePrompt, parseAnswer } from "./baseline-prompt.ts";
import { PROVIDER, checkModel, complete, config, type CallStatus } from "./llm.ts";

const RUNS = 3;
const MAX_RETRIES = 3;

const cases = loadCases(new URL("../cases-v1.json", import.meta.url));

interface Run {
  run: number;
  approach: Approach | null;
  reason: string | null;
  raw: string;
  status: CallStatus | "unparseable";
  detail?: string;
  retries: number;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
}

function preview() {
  const { model, delayMs } = config();
  const calls = cases.length * RUNS;
  console.log("Exact baseline prompt (the case description replaces the text inside <task>):\n");
  console.log("-----");
  console.log(baselinePrompt("{description}"));
  console.log("-----\n");
  console.log(`Provider: ${PROVIDER}`);
  console.log(`Model (GEMINI_MODEL): ${model}`);
  console.log("Settings: model defaults, except maxOutputTokens = the model's own maximum (read from the API at run time)");
  console.log(`Cases: ${cases.length}, runs per case: ${RUNS}`);
  console.log(`Generation calls: ${calls} (up to ${calls * (1 + MAX_RETRIES)} if every call hit 429 three times)`);
  console.log("Plus 1 model lookup call before the run, to fail fast on a wrong model ID.");
  console.log(`Delay between calls: ${delayMs} ms, so at least ~${Math.ceil((calls * delayMs) / 60000)} min`);
}

async function main() {
  preview();
  if (!process.argv.includes("--run")) {
    console.log("\nDry run only. Pass --run to make the calls.");
    return;
  }
  const { model } = config();
  const info = await checkModel();
  console.log(`\nModel lookup: ${info.name}, maxOutputTokens set to ${info.outputTokenLimit}`);
  const startedAt = new Date();

  const results: { case: EvalCase; runs: Run[] }[] = [];
  for (const c of cases) {
    const runs: Run[] = [];
    for (let i = 1; i <= RUNS; i++) {
      const res = await complete(baselinePrompt(c.description));
      const parsed = res.status === "ok" || res.status === "truncated" ? parseAnswer(res.text) : { approach: null, reason: null };
      const status = res.status === "ok" && !parsed.approach ? "unparseable" : res.status;
      runs.push({ run: i, ...parsed, raw: res.text, status, detail: res.detail, retries: res.retries,
        inputTokens: res.inputTokens, outputTokens: res.outputTokens, thinkingTokens: res.thinkingTokens });
    }
    results.push({ case: c, runs });
    console.log(`${c.id}: ${runs.map((r) => r.approach ?? `INVALID (${r.status}${r.detail ? `: ${r.detail}` : ""})`).join(", ")}`);
  }

  mkdirSync(new URL("../results/", import.meta.url), { recursive: true });
  writeFileSync(
    new URL("../results/baseline-pilot.json", import.meta.url),
    JSON.stringify({ provider: PROVIDER, model, runsPerCase: RUNS, ranAt: startedAt.toISOString(), results }, null, 2) + "\n",
  );
  const md = report(results, model, startedAt, info.outputTokenLimit);
  writeFileSync(new URL("../baseline-pilot.md", import.meta.url), md);
  console.log("\n" + md);
}

const pct = (n: number, d: number) => (d === 0 ? "n/a" : `${((100 * n) / d).toFixed(0)}% (${n}/${d})`);

function report(results: { case: EvalCase; runs: Run[] }[], model: string, startedAt: Date, outputLimit: number): string {
  const decidable = results.filter((r) => r.case.expected !== "needs_info");
  const missing = results.filter((r) => r.case.expected === "needs_info");
  const allRuns = decidable.flatMap((r) => r.runs.map((run) => ({ expected: r.case.expected as Approach, run })));
  const everyRun = results.flatMap((r) => r.runs);

  const correct = allRuns.filter((x) => x.run.approach === x.expected).length;
  const over = allRuns.filter((x) => x.run.approach && RANK[x.run.approach] > RANK[x.expected]).length;
  const under = allRuns.filter((x) => x.run.approach && RANK[x.run.approach] < RANK[x.expected]).length;
  const consistent = results.filter((r) => r.runs.every((x) => x.approach && x.approach === r.runs[0]?.approach)).length;
  const byStatus = (s: Run["status"]) => everyRun.filter((r) => r.status === s).length;
  const invalid = everyRun.filter((r) => !r.approach).length;
  const retries = everyRun.reduce((n, r) => n + r.retries, 0);
  const sum = (k: "inputTokens" | "outputTokens" | "thinkingTokens") => everyRun.reduce((n, r) => n + r[k], 0);

  const mark = (a: Approach | null, expected: string) => (expected === "needs_info" ? "n/a" : a === expected ? "yes" : "no");
  const rows = results.map(({ case: c, runs }) => {
    const answers = runs.map((r) => `\`${r.approach ?? `invalid: ${r.status}`}\``).join(", ");
    return `| ${c.id} | ${c.tags.join(", ")} | \`${c.expected}\` | ${answers} | ${runs.map((r) => mark(r.approach, c.expected)).join(", ")} |`;
  });

  const wrong = decidable.flatMap(({ case: c, runs }) =>
    runs
      .filter((r) => r.approach !== c.expected)
      .map((r) => {
        const kind = !r.approach ? "invalid" : RANK[r.approach] > RANK[c.expected as Approach] ? "over" : "under";
        return `| ${c.id} | ${r.run} | \`${c.expected}\` | \`${r.approach ?? r.status}\` | ${kind} | ${(r.reason ?? r.detail ?? "").replace(/\|/g, "\\|")} |`;
      }),
  );

  const c10 = missing.flatMap(({ case: c, runs }) => [
    `**${c.id}**: "${c.description}"`,
    "",
    `Expected: \`needs_info\`, asking about ${c.expectedQuestions?.map((q) => `\`${q}\``).join(", ") ?? "n/a"}.`,
    "",
    ...runs.map((r) => `- run ${r.run}: \`${r.approach ?? `invalid: ${r.status}`}\`: ${r.reason ?? r.detail ?? ""}`),
    "",
  ]);

  return `# Baseline pilot

An LLM picks an approach directly from the task description, without agent-fit.
This is a pilot on 10 draft cases, run before the rest of the evals were built.

- Provider: ${PROVIDER}
- Model ID: \`${model}\`
- Date: ${startedAt.toISOString().slice(0, 10)} (started ${startedAt.toISOString()})
- Settings: model defaults (thinking on at its default level), except \`maxOutputTokens\` = ${outputLimit},
  the model's own maximum, so thinking cannot cut off the answer.
- Runs per case: ${RUNS}
- Tokens: ${sum("inputTokens")} input, ${sum("outputTokens")} output, ${sum("thinkingTokens")} thinking
- 429 retries used: ${retries}
- Labels: all **unreviewed** drafts. Results will change if labels change.

## Results (9 decidable cases, 27 runs)

| Metric | Value |
|---|---|
| Accuracy | ${pct(correct, allRuns.length)} |
| Over-engineering rate (picked more complex than expected) | ${pct(over, allRuns.length)} |
| Under-engineering rate (picked simpler than expected) | ${pct(under, allRuns.length)} |
| Consistency (all 3 runs agree, all 10 cases) | ${pct(consistent, results.length)} |

Invalid runs count as wrong in accuracy, and as neither over nor under.

## Invalid runs (all 30 runs)

| Kind | Count |
|---|---|
| Failed call (error after retries) | ${byStatus("error")} |
| Blocked by safety filters | ${byStatus("blocked")} |
| Truncated (hit max output) | ${byStatus("truncated")} |
| Answer not in the required format | ${byStatus("unparseable")} |
| **Total invalid** | **${invalid}** |

## Per case

| Case | Tags | Expected | Answers (runs 1, 2, 3) | Correct |
|---|---|---|---|---|
${rows.join("\n")}

## Wrong answers

${wrong.length ? `| Case | Run | Expected | Got | Kind | Reason given |\n|---|---|---|---|---|---|\n${wrong.join("\n")}` : "None."}

## Missing-info case (reported separately)

The baseline prompt asks for one of the four approaches, so it cannot answer "needs more
information". This case is left out of accuracy and the engineering rates.

${c10.join("\n")}`;
}

await main();
