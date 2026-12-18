import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FROZEN_URL, changedFrozenFiles, frozenPaths } from "../src/freeze.ts";

const frozen = JSON.parse(readFileSync(FROZEN_URL, "utf8")) as { gemini_model: string; files: Record<string, string> };

describe("freeze before the holdout run", () => {
  it("lists core's sources, the MCP server, the prompts, the adapter and the labelling instructions", () => {
    expect(Object.keys(frozen.files).sort()).toEqual([...frozenPaths()].sort());
    for (const p of ["packages/core/src/rules.ts", "packages/core/src/engine.ts", "packages/mcp/src/server.ts", "evals/src/e2e-prompt.ts", "evals/src/baseline-prompt.ts", "evals/src/llm.ts", "evals/labelling/INSTRUCTIONS.md"]) {
      expect(Object.keys(frozen.files), p).toContain(p);
    }
  });

  it("records the model name and no key", () => {
    expect(frozen.gemini_model.length).toBeGreaterThan(0);
    expect(readFileSync(FROZEN_URL, "utf8")).not.toMatch(/api[_-]?key|AIza/i);
  });

  it("fails if any frozen file changed after the freeze commit", () => {
    const changed = changedFrozenFiles(frozen.files);
    expect(changed, "these frozen files changed").toEqual([]);
  });
});
