import { readFileSync } from "node:fs";
import { recommend, type TaskProfile } from "@agent-fit/core";
import { describe, expect, it } from "vitest";
import { DESIGN_SYSTEM_PROMPT } from "../src/design-prompt.ts";
import { DESIGN_SYSTEM_PROMPT_LONG } from "../src/design-prompt-long.ts";
import { changedFrozenFiles } from "../src/freeze.ts";
import { HOLDOUT_RUN_FROZEN_URL, holdoutRunFrozenPaths } from "../src/guardrails-holdout-run-freeze.ts";
import { blind, gradedSet, pickPositives, runSanity, sanityPassed, seededShuffle, wordCount, type RawDesign, type SanityRow } from "../src/guardrails-holdout-run.ts";
import { resultsMarkdown } from "../src/guardrails-holdout-score.ts";
import type { Checklist } from "../src/guardrails-run.ts";
import type { Complete } from "../src/llm-label.ts";
import { renderRecommendation } from "../src/tool-design.ts";
import { renderV01, renderWith } from "../src/tool-design-v01.ts";

const checklists = (JSON.parse(readFileSync(new URL("../guardrail-checklists-holdout.json", import.meta.url), "utf8")) as { checklists: Checklist[] }).checklists;
const b = JSON.parse(readFileSync(new URL("../holdout/results/b.json", import.meta.url), "utf8")) as { results: { runs: { profile: TaskProfile }[] }[] };
const profiles = b.results.flatMap((r) => r.runs.map((x) => x.profile));

const reply = (grade: string): Complete => async () => ({ status: "ok", text: JSON.stringify({ grade, reason: "r" }), inputTokens: 0, outputTokens: 0, thinkingTokens: 0, retries: 0 });

describe("tool design text", () => {
  it("renderWith, given the current rules, is exactly renderRecommendation", () => {
    for (const p of profiles) expect(renderWith(recommend, p)).toBe(renderRecommendation(p));
  });

  it("the v0.1 renderer loads the fixture and writes the same format", () => {
    const texts = profiles.map(renderV01);
    expect(texts.every((t) => t.startsWith("Approach: "))).toBe(true);
    expect(texts.some((t, i) => t !== renderRecommendation(profiles[i] as TaskProfile))).toBe(true);
  });
});

describe("design prompts", () => {
  it("the long prompt is the 250 word prompt with only the cap changed", () => {
    expect(DESIGN_SYSTEM_PROMPT_LONG).toBe(DESIGN_SYSTEM_PROMPT.replace("250 words", "700 words"));
    expect(DESIGN_SYSTEM_PROMPT_LONG).toContain("at most 700 words");
  });
});

describe("blinding", () => {
  const raw: RawDesign[] = ["tool_v01", "tool_v02", "baseline_250", "baseline_700"].flatMap((system) =>
    ["h01", "h02"].flatMap((case_id) => [1, 2, 3].map((run) => ({ case_id, system: system as RawDesign["system"], run, text: `one two three ${system} ${run}` }))),
  );

  it("is repeatable with a fixed seed, with unique ids and a word count for every design", () => {
    const a = blind(raw);
    expect(blind(raw)).toEqual(a);
    expect(new Set(a.designs.map((d) => d.blind_id)).size).toBe(raw.length);
    for (const d of a.designs) expect(a.key[d.blind_id]?.words).toBe(wordCount(d.text));
    expect(a.designs.map((d) => d.case_id + d.text)).not.toEqual(raw.map((d) => d.case_id + d.text));
  });

  it("designs.json rows carry no system, run or word count", () => {
    for (const d of blind(raw).designs) expect(Object.keys(d).sort()).toEqual(["blind_id", "case_id", "text"]);
  });

  it("grades the same case and run pairs for every system: those where tool_v02 gave a design", () => {
    const withNi = raw.map((d) => (d.system === "tool_v02" && d.case_id === "h02" && d.run === 3 ? { ...d, text: "Approach: needs_info\n\nQuestions" } : d));
    expect([...gradedSet(withNi)].sort()).toEqual(["h01:1", "h01:2", "h01:3", "h02:1", "h02:2"]);
  });

  it("shuffles repeatably", () => {
    expect(seededShuffle([1, 2, 3, 4, 5, 6], 7)).toEqual(seededShuffle([1, 2, 3, 4, 5, 6], 7));
  });
});

describe("sanity checks", () => {
  it("picks 10 controls from 10 different cases, the same ones every time", () => {
    const p = pickPositives(checklists);
    expect(p).toHaveLength(10);
    expect(new Set(p.map((x) => x.caseId)).size).toBe(10);
    expect(pickPositives(checklists).map((x) => x.control.id)).toEqual(p.map((x) => x.control.id));
  });

  it("grades an empty design for every control of all 15 cases, plus 10 positives", async () => {
    const saved: SanityRow[][] = [];
    const rows = await runSanity(reply("absent"), checklists, (r) => saved.push([...r]));
    const n = checklists.reduce((s, c) => s + c.controls.length, 0);
    expect(rows.filter((r) => r.kind === "empty")).toHaveLength(n);
    expect(rows.filter((r) => r.kind === "positive")).toHaveLength(10);
    expect(saved).toHaveLength(n + 10);
    const byId = new Map(checklists.flatMap((c) => c.controls).map((c) => [c.id, c]));
    expect(sanityPassed(rows, byId)).toEqual({ empty: true, positives: false });
  });

  it("passes when empties are absent and positives are present, fails on a present empty", async () => {
    const byId = new Map(checklists.flatMap((c) => c.controls).map((c) => [c.id, c]));
    const mk = (kind: SanityRow["kind"], grade: SanityRow["grade"]): SanityRow => ({ kind, case_id: "h01", control_id: "h01-1", grade, reason: "" });
    expect(sanityPassed([mk("empty", "absent"), mk("positive", "present")], byId)).toEqual({ empty: true, positives: true });
    expect(sanityPassed([mk("empty", "present")], byId).empty).toBe(false);
    expect(sanityPassed([mk("empty", "invalid")], byId).empty).toBe(false);
  });
});

describe("freeze before the guardrails holdout run", () => {
  const frozen = JSON.parse(readFileSync(HOLDOUT_RUN_FROZEN_URL, "utf8")) as { gemini_model: string; files: Record<string, string> };

  it("lists the checklists, prompts, tool-design, llm.ts, the v0.1 fixture and core's sources", () => {
    expect(Object.keys(frozen.files).sort()).toEqual([...holdoutRunFrozenPaths()].sort());
    for (const p of ["evals/guardrail-checklists-holdout.json", "evals/src/grader-prompt.ts", "evals/src/design-prompt.ts", "evals/src/design-prompt-long.ts", "evals/src/tool-design.ts", "evals/src/llm.ts", "packages/core/test/fixtures/v0.1/rules.ts", "packages/core/src/rules.ts"]) {
      expect(Object.keys(frozen.files), p).toContain(p);
    }
  });

  it("records the model name and no key", () => {
    expect(frozen.gemini_model.length).toBeGreaterThan(0);
    expect(readFileSync(HOLDOUT_RUN_FROZEN_URL, "utf8")).not.toMatch(/api[_-]?key|AIza/i);
  });

  it("fails if any frozen file changed after the freeze commit", () => {
    expect(changedFrozenFiles(frozen.files), "these frozen files changed").toEqual([]);
  });
});

describe("scorer", () => {
  it("counts per system on the graded set, with words per 100", () => {
    const cl: Checklist[] = [{ caseId: "h01", controls: [
      { id: "h01-1", severity: "critical", control: "c", test: "t" },
      { id: "h01-2", severity: "advisory", control: "c", test: "t" },
    ] }];
    const raw: RawDesign[] = (["tool_v01", "tool_v02", "baseline_250", "baseline_700"] as const).map((system) => ({ case_id: "h01", system, run: 1, text: "a b c d e f g h i j" }));
    const { designs, key } = blind(raw);
    const grades = designs.flatMap((d) => [
      { blind_id: d.blind_id, control_id: "h01-1", grade: (key[d.blind_id]?.system === "tool_v02" ? "present" : "absent") as "present" | "absent", reason: "" },
      { blind_id: d.blind_id, control_id: "h01-2", grade: "present" as const, reason: "" },
    ]);
    const md = resultsMarkdown({ checklists: cl, designs, key, grades, pairs: ["h01:1"], sanity: { empty: true, positives: true, emptyCount: 2, positiveCount: 1 }, meta: { model: "m", frozenSha256: "x" } });
    expect(md).toContain("| tool_v02 | 1 of 1 | 0 of 1 | 0 of 1 | 0 of 1 | 0 |");
    expect(md).toContain("| tool_v01 | 0 of 1 | 0 of 1 | 1 of 1 | 0 of 1 | 0 |");
    expect(md).toContain("| tool_v02 | 1 | 10.00 | 10.00 | 20.00 |");
    for (const s of ["## A.", "## B.", "## C.", "## D.", "## E.", "## F."]) expect(md).toContain(s);
  });
});
