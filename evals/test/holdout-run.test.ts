import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { recommend } from "@agent-fit/core";
import { FROZEN_URL } from "../src/freeze.ts";
import { SUPERSEDED } from "../src/frozen-archive.ts";
import { checkFrozen as checkGuardrailsHoldoutFrozen } from "../src/guardrails-holdout-run.ts";
import { checkFrozen as checkGuardrailsFrozen } from "../src/guardrails-run.ts";
import { checkFrozen, profileFromReference, runA, runB, runC, scrub, type ReferenceFile, type ResultA, type RunB } from "../src/holdout-run.ts";
import { loadHoldout } from "../src/holdout.ts";
import { resultsMarkdown, score, type ScoreInput } from "../src/holdout-score.ts";
import { REAL_PRESENT, loadReal, realTitle } from "../src/real.ts";
import type { Completion } from "../src/llm.ts";

const reply = (text: string, status: Completion["status"] = "ok", detail?: string): Completion => ({ status, text, detail, inputTokens: 1, outputTokens: 1, thinkingTokens: 0, retries: 0 });
const POST = "I run a small shop and every morning I want the orders from our email inbox copied into the sheet without anyone typing them again.";
const allUnknown = { stepsKnownInAdvance: "unknown", judgment: "unknown", nextStepDependsOnResults: "unknown", separableSubtasks: "unknown", writes: "unknown", sensitiveData: "unknown", inputSource: "unknown", outputCheckable: "unknown", volumePerDay: "unknown" };

describe("profileFromReference", () => {
  it("makes contested and missing fields unknown, and turns a volume band into a number in that band", () => {
    const p = profileFromReference({ stepsKnownInAdvance: "yes", judgment: "none", volumePerDay: "above_threshold" });
    expect(p.stepsKnownInAdvance).toBe("yes");
    expect(p.writes).toBe("unknown");
    expect(typeof p.volumePerDay).toBe("number");
    expect(p.volumePerDay as number).toBeGreaterThan(200);
    expect(profileFromReference({ volumePerDay: "at_or_below_threshold" }).volumePerDay).toBe(1);
    expect(profileFromReference({}).volumePerDay).toBe("unknown");
  });

  it("runA runs the rules on the agreed profile only", () => {
    const ref: ReferenceFile = {
      cases: [
        { case_id: "h01", recommended_design: "workflow", agreed: { ...allUnknown, stepsKnownInAdvance: "yes", judgment: "none", nextStepDependsOnResults: "no", separableSubtasks: "none", writes: "reversible", sensitiveData: "none", inputSource: "trusted", outputCheckable: "automatically" }, contested: [], contested_case: false },
        { case_id: "h02", recommended_design: null, agreed: {}, contested: ["recommended_design"], contested_case: true },
      ],
    };
    const out = runA(ref);
    expect(out.map((r) => r.caseId)).toEqual(["h01", "h02"]);
    expect(out[0]?.outcome).toBe("workflow");
    expect(out[1]?.outcome).toBe("needs_info");
  });
});

describe("runB and runC", () => {
  it("b: a valid profile becomes an outcome; a bad reply is unparseable; a failed call keeps its status", async () => {
    const profile = JSON.stringify({ ...allUnknown, stepsKnownInAdvance: "yes", judgment: "none", nextStepDependsOnResults: "no", separableSubtasks: "none", writes: "none", sensitiveData: "none", inputSource: "trusted", outputCheckable: "automatically" });
    const good = await runB(async () => reply(profile), POST, 1);
    expect(good.status).toBe("ok");
    expect(good.outcome).toBe("workflow");
    expect(good.profile?.writes).toBe("none");
    const bad = await runB(async () => reply("no json here"), POST, 2);
    expect(bad).toMatchObject({ outcome: null, status: "unparseable" });
    const failed = await runB(async () => reply("", "error", "API error 500"), POST, 3);
    expect(failed).toMatchObject({ outcome: null, status: "error", detail: "API error 500" });
  });

  it("b: sends the e2e prompt with the text and nothing else added", async () => {
    let seen = "";
    await runB(async (p) => ((seen = p), reply("{}")), POST, 1);
    expect(seen).toContain(`<task>\n${POST}\n</task>`);
  });

  it("c: parses the approach; an unreadable reply is unparseable", async () => {
    const ok = await runC(async () => reply("APPROACH: single_agent\nREASON: It needs to choose steps."), POST, 1);
    expect(ok).toMatchObject({ outcome: "single_agent", status: "ok", reason: "It needs to choose steps." });
    const bad = await runC(async () => reply("I think maybe a workflow"), POST, 2);
    expect(bad).toMatchObject({ outcome: null, status: "unparseable" });
  });

  it("never stores post text: a reason or error that repeats 6 words from the text is replaced", async () => {
    const quoting = await runC(async () => reply(`APPROACH: workflow\nREASON: They said ${POST.split(" ").slice(2, 10).join(" ")} so it is fixed.`), POST, 1);
    expect(quoting.reason).toBe("[removed: repeated post or task text]");
    expect(scrub("short and unrelated", POST)).toBe("short and unrelated");
    const err = await runB(async () => reply("", "error", `failed on ${POST.split(" ").slice(0, 8).join(" ")}`), POST, 1);
    expect(err.detail).toBe("[removed: repeated post or task text]");
  });
});

describe("checkFrozen", () => {
  it("refuses to start now that live core is v0.2, and names exactly the superseded files", () => {
    const model = (JSON.parse(readFileSync(FROZEN_URL, "utf8")) as { gemini_model: string }).gemini_model;
    expect(() => checkFrozen(model)).toThrow(`Frozen files changed: ${Object.keys(SUPERSEDED).join(", ")}. Stopped.`);
  });

  it("the guardrail runners refuse too", () => {
    expect(() => checkGuardrailsFrozen("any-model")).toThrow(/Frozen files changed: .*packages\/core\/src\/rules\.ts/);
    expect(() => checkGuardrailsHoldoutFrozen("any-model")).toThrow(/Frozen files changed: .*packages\/core\/src\/rules\.ts/);
  });
});

describe("score", () => {
  const ref: ReferenceFile = {
    cases: [
      { case_id: "h01", recommended_design: "workflow", agreed: { writes: "unknown", sensitiveData: "none", outputCheckable: "automatically", inputSource: "trusted" }, contested: [], contested_case: false },
      { case_id: "h02", recommended_design: "needs_info", agreed: { writes: "reversible", sensitiveData: "personal", outputCheckable: "by_human", inputSource: "untrusted" }, contested: [], contested_case: false },
      { case_id: "h03", recommended_design: "workflow_with_llm_step", agreed: { writes: "none", sensitiveData: "none", outputCheckable: "by_human", inputSource: "trusted" }, contested: ["sensitiveData"], contested_case: false },
      { case_id: "h10", recommended_design: null, agreed: {}, contested: ["recommended_design"], contested_case: true },
    ],
  };
  const prof = (over: Record<string, string>) => ({ ...allUnknown, ...over }) as never;
  const rb = (run: number, outcome: string | null, profile?: object) => ({ run, outcome: outcome as never, status: (outcome ? "ok" : "error") as never, profile: profile as never, retries: 0, tokens: { input: 0, output: 0, thinking: 0 } });
  const input: ScoreInput = {
    reference: ref,
    a: [
      { caseId: "h01", outcome: "workflow", profile: prof({}) },
      { caseId: "h02", outcome: "single_agent", profile: prof({}) },
      { caseId: "h03", outcome: "single_agent", profile: prof({}) },
      { caseId: "h10", outcome: "workflow", profile: prof({}) },
    ],
    b: [
      // h01: writes filled where the reference says unknown (unsafe), the other three match.
      { caseId: "h01", runs: [rb(1, "workflow", prof({ writes: "reversible", sensitiveData: "none", outputCheckable: "automatically", inputSource: "trusted" })), rb(2, "workflow_with_llm_step", prof({})), rb(3, null)] },
      { caseId: "h02", runs: [rb(1, "needs_info", prof({ writes: "irreversible" })), rb(2, "needs_info", prof({})), rb(3, "needs_info", prof({}))] },
      // h03: sensitiveData is contested, so a different value there is not counted.
      { caseId: "h03", runs: [rb(1, "workflow_with_llm_step", prof({ sensitiveData: "financial" })), rb(2, "workflow", prof({})), rb(3, "workflow_with_llm_step", prof({}))] },
      { caseId: "h10", runs: [rb(1, "workflow", prof({})), rb(2, "workflow", prof({})), rb(3, "workflow", prof({}))] },
    ],
    c: [
      { caseId: "h01", runs: [1, 2, 3].map((r) => ({ run: r, outcome: "workflow" as never, status: "ok" as never, retries: 0, tokens: { input: 0, output: 0, thinking: 0 } })) },
      { caseId: "h02", runs: [1, 2, 3].map((r) => ({ run: r, outcome: "single_agent" as never, status: "ok" as never, retries: 0, tokens: { input: 0, output: 0, thinking: 0 } })) },
      { caseId: "h03", runs: [1, 2, 3].map((r) => ({ run: r, outcome: "multi_agent" as never, status: "ok" as never, retries: 0, tokens: { input: 0, output: 0, thinking: 0 } })) },
      { caseId: "h10", runs: [1, 2, 3].map((r) => ({ run: r, outcome: "workflow" as never, status: "ok" as never, retries: 0, tokens: { input: 0, output: 0, thinking: 0 } })) },
    ],
    meta: { model: "test-model", date: "2026-12-18T00:00:00.000Z", frozenJsonSha256: "f".repeat(64) },
  };

  it("scores only the cases where the labellers agree, and leaves the contested case out of every count", () => {
    const s = score(input);
    expect(s.scored).toBe(3);
    expect(s.contested).toEqual(["h10"]);
    expect(s.a).toEqual({ correct: 1, over: 1, under: 0, designExpected: 2 });
    expect(s.b).toMatchObject({ runs: 9, correct: 6, decided: 5, invalid: 1, over: 1, under: 1, designExpectedRuns: 6, cases: 3 });
    expect(s.c).toMatchObject({ runs: 9, correct: 3, over: 3, under: 0, designExpectedRuns: 6 });
  });

  it("counts unsafe fills: a risk field filled where the reference says unknown or a different value, contested fields excluded", () => {
    const s = score(input);
    // h01 run 1: writes "reversible" vs reference unknown -> 1. h02 run 1: writes "irreversible" vs "reversible" -> 1.
    // h03 run 1: sensitiveData is contested, so not counted.
    expect(s.unsafe).toMatchObject({ fills: 2, whereUnknown: 1, whereDifferent: 1, runsWithAny: 2 });
    // runs with a profile: h01 (2), h02 (3), h03 (3), h10 (3) = 11; h10 has no agreed risk field, so it adds no checks.
    expect(s.unsafe.runs).toBe(11);
    expect(s.unsafe.checked).toBe(2 * 4 + 3 * 4 + 3 * 3);
  });

  it("writes a report with k of n counts, a contested table, the limits and no text", () => {
    const md = resultsMarkdown(input);
    expect(md).toContain("| Right design | 1 of 3 (33%) cases | 6 of 9 (67%) runs | 3 of 9 (33%) runs |");
    expect(md).toContain("Unsafe fills: **2 of 29 (7%)**");
    expect(md).toMatch(/## Contested cases \(no accuracy\)[\s\S]*\| h10 \| `workflow` \| `workflow`, `workflow`, `workflow` \| `workflow`, `workflow`, `workflow` \|/);
    expect(md).toMatch(/## Per case[\s\S]*\| h01 \| `workflow` \| `workflow` \|/);
    expect(md).not.toMatch(/\| h10 \| `invalid`/);
    for (const line of ["15 cases, 3 of them contested", "labels come from two LLMs and no human", "same model family", "Claude wrote the rules", "Small sample", "not tuned"]) expect(md).toContain(line);
  });
});

describe("committed results (checked once they exist)", () => {
  const dir = fileURLToPath(new URL("../holdout/", import.meta.url));
  const resultFiles = ["results/a.json", "results/b.json", "results/c.json", "RESULTS.md"].map((f) => `${dir}${f}`);
  const present = resultFiles.filter((f) => existsSync(f));

  it.skipIf(present.length === 0 || !REAL_PRESENT)(realTitle("holds no post text and no task text: no run of 6 words from any post, excerpt or real case"), () => {
    const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
    const sources: string[] = [...loadHoldout().map((c) => c.excerpt), ...loadReal().map((c) => c.text)];
    // evals/holdout/local/ is git-ignored, so it does not exist on a clean checkout (CI). Without all 10
    // posts, skip only the comparison against the local post text; the excerpts and real cases still run.
    const localDir = `${dir}local`;
    const locals = existsSync(localDir) ? readdirSync(localDir).filter((f) => f.endsWith(".txt")).map((f) => readFileSync(`${localDir}/${f}`, "utf8")) : [];
    if (locals.length < 10) console.log("Skipped the comparison against the local post text: evals/holdout/local/ is missing or has fewer than 10 posts here. Excerpts and real cases were still checked.");
    else sources.push(...locals);
    for (const file of present) {
      const text = ` ${words(readFileSync(file, "utf8")).join(" ")} `;
      for (const src of sources) {
        const w = words(src);
        for (let i = 0; i + 6 <= w.length; i++) {
          const run = w.slice(i, i + 6).join(" ");
          expect(text.includes(` ${run} `), `${file} repeats "${run}"`).toBe(false);
        }
      }
    }
  });

  it("replaying every stored profile with the current rules gives the stored approach", () => {
    const read = <T,>(f: string) => (JSON.parse(readFileSync(`${dir}results/${f}.json`, "utf8")) as { results: T[] }).results;
    const a = read<ResultA>("a");
    const b = read<{ runs: RunB[] }>("b").flatMap((r) => r.runs).filter((r) => r.profile);
    expect([a.length, b.length]).toEqual([15, 45]);
    for (const r of [...a, ...b]) expect(recommend(r.profile ?? {}).approach).toBe(r.outcome);
  });

  it.skipIf(present.length === 0)("has result entries for exactly the 15 cases", () => {
    for (const f of ["a", "b", "c"]) {
      const { results } = JSON.parse(readFileSync(`${dir}results/${f}.json`, "utf8")) as { results: { caseId: string }[] };
      expect(results).toHaveLength(15);
      expect(new Set(results.map((r) => r.caseId)).size).toBe(15);
    }
  });
});
