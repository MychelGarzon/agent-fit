import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { changedFrozenFiles } from "../src/freeze.ts";
import { GUARDRAILS_FROZEN_URL, guardrailsFrozenPaths } from "../src/guardrails-freeze.ts";

const frozen = JSON.parse(readFileSync(GUARDRAILS_FROZEN_URL, "utf8")) as { gemini_model: string; files: Record<string, string> };

describe("freeze before the guardrails run", () => {
  it("lists the new prompts, the checklists, core's sources, the MCP server and the adapter", () => {
    expect(Object.keys(frozen.files).sort()).toEqual([...guardrailsFrozenPaths()].sort());
    for (const p of ["evals/src/design-prompt.ts", "evals/src/grader-prompt.ts", "evals/guardrail-checklists.json", "packages/core/src/rules.ts", "packages/mcp/src/server.ts", "evals/src/llm.ts"]) expect(Object.keys(frozen.files), p).toContain(p);
  });

  it("records the model name and no key", () => {
    expect(frozen.gemini_model.length).toBeGreaterThan(0);
    expect(readFileSync(GUARDRAILS_FROZEN_URL, "utf8")).not.toMatch(/api[_-]?key|AIza/i);
  });

  it("fails if any frozen file changed after the freeze commit", () => {
    const changed = changedFrozenFiles(frozen.files);
    expect(changed, "these frozen files changed").toEqual([]);
  });
});
