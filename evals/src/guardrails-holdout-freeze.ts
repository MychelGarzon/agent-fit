/**
 * Writes evals/guardrails-holdout/frozen.json: the SHA-256 of the freshly written holdout
 * checklists, the checklist-writing prompt and script, the grader prompt, the design prompt, the
 * adapter and packages/core/src. Run once, then commit before any grading.
 *
 *   node src/guardrails-holdout-freeze.ts
 */
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { sha256File } from "./freeze.ts";
import { config } from "./llm.ts";

export const HOLDOUT_FROZEN_URL = new URL("../guardrails-holdout/frozen.json", import.meta.url);

export function holdoutFrozenPaths(): string[] {
  const core = readdirSync(new URL("../../packages/core/src/", import.meta.url))
    .filter((f) => f.endsWith(".ts"))
    .sort()
    .map((f) => `packages/core/src/${f}`);
  return [
    "evals/guardrail-checklists-holdout.json",
    "evals/src/checklist-writer-prompt.ts",
    "evals/src/llm-write-checklists.ts",
    "evals/src/grader-prompt.ts",
    "evals/src/design-prompt.ts",
    "evals/src/llm.ts",
    ...core,
  ];
}

function main() {
  const files = Object.fromEntries(holdoutFrozenPaths().map((p) => [p, sha256File(p)]));
  const out = {
    note: "Frozen before any grading of the holdout checklists. A test fails if any listed file changes. The API key is never stored.",
    frozen_at: new Date().toISOString(),
    gemini_model: config().model,
    files,
  };
  mkdirSync(fileURLToPath(new URL("./", HOLDOUT_FROZEN_URL)), { recursive: true });
  writeFileSync(fileURLToPath(HOLDOUT_FROZEN_URL), JSON.stringify(out, null, 2) + "\n");
  console.log(`Froze ${Object.keys(files).length} files.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
