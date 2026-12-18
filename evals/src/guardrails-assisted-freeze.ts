/**
 * Writes evals/guardrails-assisted-run/frozen.json: SHA-256 of what must not change between the
 * freeze and the end of the tool-assisted guardrail run, and the GEMINI_MODEL name (never the key).
 *
 *   node src/guardrails-assisted-freeze.ts
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { sha256File } from "./freeze.ts";
import { config } from "./llm.ts";

export const ASSISTED_FROZEN_URL = new URL("../guardrails-assisted-run/frozen.json", import.meta.url);

export const assistedFrozenPaths = (): string[] => [
  "evals/src/design-with-tool-prompt.ts",
  "evals/guardrails-assisted-run/PREREG.md",
  "evals/src/grader-prompt.ts",
  "evals/guardrail-checklists-holdout.json",
  "evals/guardrails-holdout-run/graded-set.json",
];

function main() {
  const files = Object.fromEntries(assistedFrozenPaths().map((p) => [p, sha256File(p)]));
  const out = {
    note: "Frozen before the tool-assisted guardrail run (exploratory). graded-set.json is the list of the 41 case and run pairs. The run script checks these hashes and the model name again. The API key is never stored.",
    frozen_at: new Date().toISOString(),
    gemini_model: config().model,
    files,
  };
  writeFileSync(fileURLToPath(ASSISTED_FROZEN_URL), JSON.stringify(out, null, 2) + "\n");
  console.log(`Froze ${Object.keys(files).length} files.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
