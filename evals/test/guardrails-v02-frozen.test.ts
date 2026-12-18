import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { V02_FROZEN_URL, sha256File } from "../src/freeze.ts";
import { v02FrozenPaths } from "../src/guardrails-v02-freeze.ts";

const raw = readFileSync(V02_FROZEN_URL, "utf8");
const frozen = JSON.parse(raw) as { gemini_model: string; baseline_tag: string; files: Record<string, string> };

describe("freeze for the v0.2 rules", () => {
  it("lists the checklist file, grader prompt, design prompt, llm.ts and every core source file", () => {
    expect(Object.keys(frozen.files).sort()).toEqual([...v02FrozenPaths()].sort());
    for (const p of ["evals/guardrail-checklists-holdout.json", "evals/src/grader-prompt.ts", "evals/src/design-prompt.ts", "evals/src/llm.ts", "packages/core/src/rules.ts"]) {
      expect(Object.keys(frozen.files), p).toContain(p);
    }
    expect(frozen.baseline_tag).toBe("v0.1");
  });

  it("records the model name and no key", () => {
    expect(frozen.gemini_model.length).toBeGreaterThan(0);
    expect(raw).not.toMatch(/api[_-]?key|AIza/i);
  });

  it("fails if any frozen file changed after the v0.2 freeze", () => {
    const changed = Object.entries(frozen.files).filter(([p, h]) => sha256File(p) !== h).map(([p]) => p);
    expect(changed, "these frozen files changed").toEqual([]);
  });
});
