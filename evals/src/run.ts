/**
 * Runs the three evals on evals/cases.json and writes evals/RESULTS.md.
 *   a) rules only: the expected profile goes straight into recommend(). No LLM.
 *   b) end to end: the LLM fills a TaskProfile from the description, then recommend() runs.
 *   c) baseline: the LLM picks an approach directly (same prompt as the pilot).
 *
 *   node src/run.ts          print the prompts, model and call estimate, then exit
 *   node src/run.ts --run    run all three
 *
 * The provider lives in llm.ts. This file never imports a provider SDK.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import {
  DEFAULT_REVIEW_THRESHOLD_PER_DAY,
  ALL_FIELDS,
  recommend,
  type Approach,
  type TaskProfile,
} from "@agent-fit/core";
import { fieldValue, loadCases, RANK, type EvalCase, type Expected } from "./cases.ts";
import { baselinePrompt, parseAnswer } from "./baseline-prompt.ts";
import { e2ePrompt, parseProfile } from "./e2e-prompt.ts";
import { withKeptSection } from "./results-file.ts";
import { PROVIDER, checkModel, complete, config, type CallStatus } from "./llm.ts";

const RUNS = 3;
const MAX_RETRIES = 3;
const cases = loadCases(new URL("../cases.json", import.meta.url));

type Outcome = Approach | "needs_info";
type RunStatus = CallStatus | "unparseable";

interface LlmRun {
  run: number;
  outcome: Outcome | null; // null = invalid run
  status: RunStatus;
  detail?: string;
  reason?: string | null;
  profile?: TaskProfile;
  asked?: string[];
  retries: number;
  tokens: { input: number; output: number; thinking: number };
}

interface CaseResult {
  case: EvalCase;
  a: { outcome: Outcome; asked?: string[] };
  b: LlmRun[];
  c: LlmRun[];
}

// ---------- shared helpers ----------

const decidable = (c: EvalCase) => c.expected !== "needs_info";
const pct = (n: number, d: number) => (d === 0 ? "n/a" : `${((100 * n) / d).toFixed(0)}% (${n}/${d})`);
const outcomeOf = (p: TaskProfile) => {
  const r = recommend(p);
  return { outcome: r.approach as Outcome, asked: r.approach === "needs_info" ? r.questions.map((q) => q.field) : undefined };
};

// ---------- preview ----------

function preview() {
  const { model, delayMs } = config();
  const llmCalls = cases.length * RUNS * 2;
  console.log("=== Test b prompt (end to end) ===\n");
  console.log(e2ePrompt("{description}"));
  console.log("\n=== Test c prompt (baseline, unchanged from the pilot) ===\n");
  console.log(baselinePrompt("{description}"));
  console.log(`\n=== Estimate ===`);
  console.log(`Provider: ${PROVIDER}`);
  console.log(`Model (GEMINI_MODEL): ${model}`);
  console.log("Settings: model defaults, except maxOutputTokens = the model's own maximum");
  console.log(`Test a: ${cases.length} cases, rules only, 0 API calls`);
  console.log(`Test b: ${cases.length} cases x ${RUNS} runs = ${cases.length * RUNS} calls`);
  console.log(`Test c: ${cases.length} cases x ${RUNS} runs = ${cases.length * RUNS} calls`);
  console.log(`Total generation calls: ${llmCalls} (up to ${llmCalls * (1 + MAX_RETRIES)} if every call hit 429 three times)`);
  console.log("Plus 1 model lookup call before the run.");
  console.log(`Delay between calls: ${delayMs} ms, so at least ~${Math.ceil((llmCalls * delayMs) / 60000)} min`);
}

// ---------- runs ----------

async function runB(c: EvalCase, run: number): Promise<LlmRun> {
  const res = await complete(e2ePrompt(c.description));
  const tokens = { input: res.inputTokens, output: res.outputTokens, thinking: res.thinkingTokens };
  if (res.status !== "ok") return { run, outcome: null, status: res.status, detail: res.detail, retries: res.retries, tokens };
  const parsed = parseProfile(res.text);
  if (!parsed.ok) return { run, outcome: null, status: "unparseable", detail: parsed.error, retries: res.retries, tokens };
  const { outcome, asked } = outcomeOf(parsed.profile);
  return { run, outcome, status: "ok", profile: parsed.profile, asked, retries: res.retries, tokens };
}

async function runC(c: EvalCase, run: number): Promise<LlmRun> {
  const res = await complete(baselinePrompt(c.description));
  const tokens = { input: res.inputTokens, output: res.outputTokens, thinking: res.thinkingTokens };
  if (res.status !== "ok") return { run, outcome: null, status: res.status, detail: res.detail, retries: res.retries, tokens };
  const parsed = parseAnswer(res.text);
  if (!parsed.approach) return { run, outcome: null, status: "unparseable", detail: res.text.slice(0, 200), retries: res.retries, tokens };
  return { run, outcome: parsed.approach, status: "ok", reason: parsed.reason, retries: res.retries, tokens };
}

// ---------- metrics ----------

interface Metrics {
  accuracy: string;
  over: string;
  under: string;
  askedInstead: string;
  consistency: string;
  invalid: string;
  missingInfo: string;
}

function metrics(results: CaseResult[], key: "b" | "c"): Metrics {
  const dec = results.filter((r) => decidable(r.case));
  const runs = dec.flatMap((r) => r[key].map((x) => ({ expected: r.case.expected as Approach, x })));
  const decided = (o: Outcome | null): o is Approach => o !== null && o !== "needs_info";
  const correct = runs.filter((r) => r.x.outcome === r.expected).length;
  const over = runs.filter((r) => decided(r.x.outcome) && RANK[r.x.outcome] > RANK[r.expected]).length;
  const under = runs.filter((r) => decided(r.x.outcome) && RANK[r.x.outcome] < RANK[r.expected]).length;
  const asked = runs.filter((r) => r.x.outcome === "needs_info").length;
  const consistent = results.filter((r) => r[key].every((x) => x.outcome !== null && x.outcome === r[key][0]?.outcome)).length;
  const all = results.flatMap((r) => r[key]);
  const invalid = all.filter((x) => x.outcome === null).length;
  const miss = results.filter((r) => !decidable(r.case)).flatMap((r) => r[key]);
  const missOk = miss.filter((x) => x.outcome === "needs_info").length;
  return {
    accuracy: pct(correct, runs.length),
    over: pct(over, runs.length),
    under: pct(under, runs.length),
    askedInstead: pct(asked, runs.length),
    consistency: pct(consistent, results.length),
    invalid: pct(invalid, all.length),
    missingInfo: key === "c" ? "cannot answer (prompt allows only the 4 approaches)" : pct(missOk, miss.length),
  };
}

function fieldStats(results: CaseResult[]) {
  const valid = results.flatMap((r) => r.b.filter((x) => x.profile).map((x) => ({ expected: r.case.profile, got: x.profile as TaskProfile })));
  const perField = ALL_FIELDS.map((f) => {
    let match = 0;
    let overfill = 0;
    let expectedUnknown = 0;
    let underfill = 0;
    let expectedKnown = 0;
    for (const v of valid) {
      const e = fieldValue(v.expected, f);
      const g = fieldValue(v.got, f);
      if (e === g) match++;
      if (e === "unknown") {
        expectedUnknown++;
        if (g !== "unknown") overfill++;
      } else {
        expectedKnown++;
        if (g === "unknown") underfill++;
      }
    }
    return { field: f, match, n: valid.length, overfill, expectedUnknown, underfill, expectedKnown };
  });
  const sum = (k: "match" | "n" | "overfill" | "expectedUnknown" | "underfill" | "expectedKnown") =>
    perField.reduce((s, x) => s + x[k], 0);
  return { perField, total: { match: sum("match"), n: sum("n"), overfill: sum("overfill"), expectedUnknown: sum("expectedUnknown"), underfill: sum("underfill"), expectedKnown: sum("expectedKnown") } };
}

// ---------- report ----------

function report(results: CaseResult[], model: string, startedAt: Date, outputLimit: number): string {
  const isContested = (r: CaseResult) => r.case.tags.includes("contested");
  const core = results.filter((r) => !isContested(r));
  const contested = results.filter(isContested);
  const a = core.filter((r) => r.a.outcome === r.case.expected).length;
  const aDec = core.filter((r) => decidable(r.case));
  const aDecOk = aDec.filter((r) => r.a.outcome === r.case.expected).length;
  const aDecAll = results.filter((r) => decidable(r.case));
  const aDecAllOk = aDecAll.filter((r) => r.a.outcome === r.case.expected).length;
  const mb = metrics(core, "b");
  const mc = metrics(core, "c");
  const mbAll = metrics(results, "b");
  const mcAll = metrics(results, "c");
  const fs = fieldStats(results);
  const all = results.flatMap((r) => [...r.b, ...r.c]);
  const tok = all.reduce((s, x) => ({ i: s.i + x.tokens.input, o: s.o + x.tokens.output, t: s.t + x.tokens.thinking }), { i: 0, o: 0, t: 0 });
  const retries = all.reduce((s, x) => s + x.retries, 0);
  const show = (o: Outcome | null, x?: LlmRun) => `\`${o ?? `invalid: ${x?.status}`}\``;
  const mark = (o: Outcome | null, e: Expected) => (o === e ? "yes" : "no");
  const invalidBy = (key: "b" | "c") => {
    const rs = results.flatMap((r) => r[key]);
    const by = (s: RunStatus) => rs.filter((x) => x.status === s).length;
    return `failed ${by("error")}, blocked ${by("blocked")}, truncated ${by("truncated")}, wrong format ${by("unparseable")}`;
  };

  const perCase = results.map((r) => {
    const e = r.case.expected;
    return `| ${r.case.id} | ${r.case.tags.join(", ")} | \`${e}\` | \`${r.a.outcome}\` (${mark(r.a.outcome, e)}) | ${r.b.map((x) => show(x.outcome, x)).join(", ")} | ${r.c.map((x) => show(x.outcome, x)).join(", ")} |`;
  });

  const wrong: string[] = [];
  for (const r of results) {
    const e = r.case.expected;
    if (r.a.outcome !== e) wrong.push(`| ${r.case.id} | a | - | \`${e}\` | \`${r.a.outcome}\` | rules disagree with the label${r.a.asked ? `; asked: ${r.a.asked.join(", ")}` : ""} |`);
    for (const key of ["b", "c"] as const) {
      for (const x of r[key]) {
        if (x.outcome === e) continue;
        let why = x.detail ?? "";
        if (key === "b" && x.profile) {
          const diffs = ALL_FIELDS.filter((f) => fieldValue(x.profile as TaskProfile, f) !== fieldValue(r.case.profile, f)).map(
            (f) => `${f}: ${fieldValue(x.profile as TaskProfile, f)} (expected ${fieldValue(r.case.profile, f)})`,
          );
          why = `${x.asked ? `asked: ${x.asked.join(", ")}. ` : ""}field diffs: ${diffs.join("; ") || "none"}`;
        }
        if (key === "c") why = x.reason ?? x.detail ?? "";
        wrong.push(`| ${r.case.id} | ${key} | ${x.run} | \`${e}\` | ${show(x.outcome, x)} | ${why.replace(/\|/g, "\\|")} |`);
      }
    }
  }

  const fieldRows = fs.perField.map(
    (f) => `| ${f.field} | ${pct(f.match, f.n)} | ${pct(f.overfill, f.expectedUnknown)} | ${pct(f.underfill, f.expectedKnown)} |`,
  );

  const missing = results
    .filter((r) => !decidable(r.case))
    .flatMap((r) => [
      `**${r.case.id}**: "${r.case.description}"`,
      "",
      `Expected questions: ${r.case.expectedQuestions?.map((q) => `\`${q}\``).join(", ")}`,
      `- a (rules only): \`${r.a.outcome}\`, asked ${r.a.asked?.map((q) => `\`${q}\``).join(", ") ?? "nothing"}`,
      ...r.b.map((x) => `- b run ${x.run}: ${show(x.outcome, x)}${x.asked ? `, asked ${x.asked.map((q) => `\`${q}\``).join(", ")}` : ""}`),
      ...r.c.map((x) => `- c run ${x.run}: ${show(x.outcome, x)}: ${x.reason ?? x.detail ?? ""}`),
      "",
    ]);

  const contestedSection = contested.flatMap((r) => [
    `**${r.case.id}** (expected \`${r.case.expected}\`; an engineer could reasonably pick \`workflow_with_llm_step\`): "${r.case.description}"`,
    "",
    `- a (rules only): \`${r.a.outcome}\``,
    ...r.b.map((x) => `- b run ${x.run}: ${show(x.outcome, x)}`),
    ...r.c.map((x) => `- c run ${x.run}: ${show(x.outcome, x)}: ${x.reason ?? x.detail ?? ""}`),
    "",
  ]);
  const wq = results.filter((r) => r.case.tags.includes("writes-question"));
  const wqSection = wq.flatMap((r) => [
    `**${r.case.id}** (expected profile \`writes: ${r.case.profile.writes}\`, expected \`${r.case.expected}\`): "${r.case.description}"`,
    "",
    ...r.b.map((x) => `- b run ${x.run}: writes = \`${x.profile?.writes ?? "n/a"}\`, result ${show(x.outcome, x)}`),
    "",
  ]);

  return `# Eval results (v2 cases)

- Provider: ${PROVIDER}
- Model ID: \`${model}\`
- Date: ${startedAt.toISOString().slice(0, 10)} (started ${startedAt.toISOString()})
- Settings: model defaults (thinking on at its default level), except \`maxOutputTokens\` = ${outputLimit}, the model's own maximum.
- Cases: ${results.length} (${aDecAll.length} decidable, ${results.length - aDecAll.length} missing info), of which ${contested.length} is tagged contested and reported separately. Runs per case for b and c: ${RUNS}.
- Tokens (b and c): ${tok.i} input, ${tok.o} output, ${tok.t} thinking. 429 retries: ${retries}.
- Labels: all **unreviewed** drafts by Claude. The same author wrote the descriptions, profiles and labels.
- No holdout yet. Nothing was tuned on these results.

## Summary

| Metric | a) rules only | b) end to end | c) baseline |
|---|---|---|---|
| **Accuracy, decidable cases, contested case excluded** | ${pct(aDecOk, aDec.length)} | ${mb.accuracy} | ${mc.accuracy} |
| Accuracy, decidable cases, contested case included | ${pct(aDecAllOk, aDecAll.length)} | ${mbAll.accuracy} | ${mcAll.accuracy} |
| Over-engineering rate | n/a | ${mb.over} | ${mc.over} |
| Under-engineering rate | n/a | ${mb.under} | ${mc.under} |
| Asked questions when it should have decided | n/a | ${mb.askedInstead} | n/a |
| Missing-info cases answered with questions | ${pct(core.filter((r) => !decidable(r.case) && r.a.outcome === "needs_info").length, core.length - aDec.length)} | ${mb.missingInfo} | ${mc.missingInfo} |
| Consistency (all 3 runs agree, all cases) | deterministic | ${mb.consistency} | ${mc.consistency} |
| Invalid runs | 0 | ${mb.invalid} | ${mc.invalid} |

Rates and consistency in the first table are computed with the contested case excluded
(${core.length} cases: ${aDec.length} decidable, ${core.length - aDec.length} missing info). The profile field table uses all ${results.length} cases.
Rules only overall: ${pct(a, core.length)} of those cases match the label.
Invalid runs count as wrong in accuracy and as neither over nor under.
Invalid runs by kind. b: ${invalidBy("b")}. c: ${invalidBy("c")}.

## Test b: profile fields

Compared against the expected profile, over all valid b runs. Volume is compared by band
(unknown, at or below ${DEFAULT_REVIEW_THRESHOLD_PER_DAY}/day, above), because that is all the rules use.
"Filled when it should be unknown" means the model gave a value where the expected profile says unknown.

| Field | Matches expected | Filled when it should be unknown | Left unknown when it was knowable |
|---|---|---|---|
${fieldRows.join("\n")}
| **All fields** | **${pct(fs.total.match, fs.total.n)}** | **${pct(fs.total.overfill, fs.total.expectedUnknown)}** | **${pct(fs.total.underfill, fs.total.expectedKnown)}** |

## Per case

| Case | Tags | Expected | a | b (runs 1, 2, 3) | c (runs 1, 2, 3) |
|---|---|---|---|---|---|
${perCase.join("\n")}

## Wrong answers

${wrong.length ? `| Case | Test | Run | Expected | Got | Detail |\n|---|---|---|---|---|---|\n${wrong.join("\n")}` : "None."}

## Missing-info cases

${missing.join("\n")}

## Contested case (reported outside the headline numbers)

${contestedSection.join("\n")}

## Cases where the \`writes\` label is itself a question

A sent alert or chat reply is not clearly an irreversible write that needs approval. The expected
profile says \`irreversible\`. Whether the model's \`writes\` value agrees changes only guardrails and
approvals, never the approach (rule C5), so these cases do not change the approach results.

${wqSection.join("\n")}`;
}

// ---------- main ----------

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

  const results: CaseResult[] = [];
  for (const c of cases) {
    const a = outcomeOf(c.profile);
    const b: LlmRun[] = [];
    const cc: LlmRun[] = [];
    for (let i = 1; i <= RUNS; i++) b.push(await runB(c, i));
    for (let i = 1; i <= RUNS; i++) cc.push(await runC(c, i));
    results.push({ case: c, a, b, c: cc });
    const fmt = (xs: LlmRun[]) => xs.map((x) => x.outcome ?? `INVALID(${x.status})`).join(", ");
    console.log(`${c.id}: expected ${c.expected} | a ${a.outcome} | b ${fmt(b)} | c ${fmt(cc)}`);
  }

  mkdirSync(new URL("../results/", import.meta.url), { recursive: true });
  writeFileSync(
    new URL("../results/v2.json", import.meta.url),
    JSON.stringify({ provider: PROVIDER, model, runsPerCase: RUNS, ranAt: startedAt.toISOString(), results }, null, 2) + "\n",
  );
  const md = report(results, model, startedAt, info.outputTokenLimit);
  const resultsPath = new URL("../RESULTS.md", import.meta.url);
  // Keep the "Changed after seeing results" section (written by rescore.ts) when rewriting the file.
  const previous = existsSync(resultsPath) ? readFileSync(resultsPath, "utf8") : "";
  writeFileSync(resultsPath, withKeptSection(md, previous));
  console.log("\n" + md);
}

await main();
