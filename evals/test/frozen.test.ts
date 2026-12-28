import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FROZEN_URL, frozenPaths } from "../src/freeze.ts";
import { archiveProblems } from "../src/frozen-archive.ts";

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

  it("still has every recorded hash verifiable (live file or stored copy, see frozen-archive.test.ts)", () => {
    expect(archiveProblems()).toEqual([]);
  });
});
