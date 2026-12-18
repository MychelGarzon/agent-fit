/**
 * Writes evals/guardrails-holdout-run/frozen.json: the SHA-256 of what must not change between the
 * freeze and the end of the guardrails holdout run, and the GEMINI_MODEL name (never the key).
 *
 *   node src/guardrails-holdout-run-freeze.ts
 */
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { sha256File } from "./freeze.ts";
import { config } from "./llm.ts";

export const HOLDOUT_RUN_FROZEN_URL = new URL("../guardrails-holdout-run/frozen.json", import.meta.url);

const tsFiles = (dirFromRepo: string): string[] =>
  readdirSync(new URL(`../../${dirFromRepo}/`, import.meta.url))
    .filter((f) => f.endsWith(".ts"))
    .sort()
    .map((f) => `${dirFromRepo}/${f}`);

export function holdoutRunFrozenPaths(): string[] {
  return [
    "evals/guardrail-checklists-holdout.json",
    "evals/src/grader-prompt.ts",
    "evals/src/design-prompt.ts",
    "evals/src/design-prompt-long.ts",
    "evals/src/tool-design.ts",
    "evals/src/llm.ts",
    ...tsFiles("packages/core/test/fixtures/v0.1"),
    ...tsFiles("packages/core/src"),
  ];
}

function main() {
  const files = Object.fromEntries(holdoutRunFrozenPaths().map((p) => [p, sha256File(p)]));
  const out = {
    note: "Frozen before the guardrails holdout run (four systems: tool_v01, tool_v02, baseline_250, baseline_700). A test fails if any listed file changes. The run script checks the model name again. The API key is never stored.",
    frozen_at: new Date().toISOString(),
    gemini_model: config().model,
    files,
  };
  mkdirSync(fileURLToPath(new URL("./", HOLDOUT_RUN_FROZEN_URL)), { recursive: true });
  writeFileSync(fileURLToPath(HOLDOUT_RUN_FROZEN_URL), JSON.stringify(out, null, 2) + "\n");
  console.log(`Froze ${Object.keys(files).length} files.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
