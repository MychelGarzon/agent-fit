/**
 * Re-runs test b only (end to end: the model fills a TaskProfile, then the rules run), using the
 * current questionnaire text, which now tells the model to answer a risk field only if the user
 * stated it. Same 10 dev cases, same model, same delay, 3 runs each.
 * Writes evals/results/v2-b-rerun.json. Does not touch RESULTS.md (see rerun-section.ts).
 *
 *   node src/run-b.ts          print the changed prompt lines, model and call estimate, then exit
 *   node src/run-b.ts --run    make the calls
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { QUESTIONNAIRE, RISK_FIELDS, recommend, type TaskProfile } from "@agent-fit/core";
import { loadCases, type EvalCase } from "./cases.ts";
import { e2ePrompt, parseProfile } from "./e2e-prompt.ts";
import { PROVIDER, checkModel, complete, config, type CallStatus } from "./llm.ts";

const RUNS = 3;
const MAX_RETRIES = 3;
const cases = loadCases(new URL("../cases.json", import.meta.url));

type Outcome = ReturnType<typeof recommend>["approach"];
interface StoredRun {
  run: number;
  outcome: Outcome | null;
  status: CallStatus | "unparseable";
  detail?: string;
  profile?: TaskProfile;
  asked?: string[];
  retries: number;
  tokens: { input: number; output: number; thinking: number };
}

function preview() {
  const { model, delayMs } = config();
  const calls = cases.length * RUNS;
  console.log("The test b prompt is built from the questionnaire. Changed guidance lines (risk fields):\n");
  for (const g of QUESTIONNAIRE.filter((x) => (RISK_FIELDS as readonly string[]).includes(x.field))) {
    console.log(`- ${g.field}\n  Guidance: ${g.guidance}\n`);
  }
  const prompt = e2ePrompt("{description}");
  console.log(`Rest of the prompt is unchanged (${prompt.length} characters in total).\n`);
  console.log(`Provider: ${PROVIDER}`);
  console.log(`Model (GEMINI_MODEL): ${model}`);
  console.log("Settings: model defaults, except maxOutputTokens = the model's own maximum (same as before)");
  console.log(`Test b only: ${cases.length} cases x ${RUNS} runs = ${calls} generation calls`);
  console.log(`(up to ${calls * (1 + MAX_RETRIES)} if every call hit 429 three times)`);
  console.log("Plus 1 model lookup call.");
  console.log(`Delay between calls: ${delayMs} ms, so at least ~${Math.ceil((calls * delayMs) / 60000)} min`);
}

async function runOnce(c: EvalCase, run: number): Promise<StoredRun> {
  const res = await complete(e2ePrompt(c.description));
  const tokens = { input: res.inputTokens, output: res.outputTokens, thinking: res.thinkingTokens };
  if (res.status !== "ok") return { run, outcome: null, status: res.status, detail: res.detail, retries: res.retries, tokens };
  const parsed = parseProfile(res.text);
  if (!parsed.ok) return { run, outcome: null, status: "unparseable", detail: parsed.error, retries: res.retries, tokens };
  const rec = recommend(parsed.profile);
  const asked = rec.approach === "needs_info" ? rec.questions.map((q) => q.field) : undefined;
  return { run, outcome: rec.approach, status: "ok", profile: parsed.profile, asked, retries: res.retries, tokens };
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
  const results: { case: { id: string }; b: StoredRun[] }[] = [];
  for (const c of cases) {
    const b: StoredRun[] = [];
    for (let i = 1; i <= RUNS; i++) b.push(await runOnce(c, i));
    results.push({ case: { id: c.id }, b });
    console.log(`${c.id}: ${b.map((x) => x.outcome ?? `INVALID(${x.status})`).join(", ")}`);
  }
  mkdirSync(new URL("../results/", import.meta.url), { recursive: true });
  writeFileSync(
    new URL("../results/v2-b-rerun.json", import.meta.url),
    JSON.stringify(
      { provider: PROVIDER, model, outputTokenLimit: info.outputTokenLimit, runsPerCase: RUNS, ranAt: startedAt.toISOString(), results },
      null,
      2,
    ) + "\n",
  );
  console.log("\nSaved evals/results/v2-b-rerun.json. Run `node src/rerun-section.ts` to write the RESULTS.md section.");
}

await main();
