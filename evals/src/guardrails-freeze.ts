/**
 * Writes evals/guardrails-run/frozen.json: the SHA-256 of what must not change between the freeze
 * and the guardrails run, and the GEMINI_MODEL name (never the key).
 *
 *   node src/guardrails-freeze.ts
 */
import { readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { sha256File } from "./freeze.ts";
import { config } from "./llm.ts";

export const GUARDRAILS_FROZEN_URL = new URL("../guardrails-run/frozen.json", import.meta.url);

export function guardrailsFrozenPaths(): string[] {
  const core = readdirSync(new URL("../../packages/core/src/", import.meta.url))
    .filter((f) => f.endsWith(".ts"))
    .sort()
    .map((f) => `packages/core/src/${f}`);
  return [
    "evals/src/design-prompt.ts",
    "evals/src/grader-prompt.ts",
    "evals/src/tool-design.ts",
    "evals/guardrail-checklists.json",
    ...core,
    "packages/mcp/src/server.ts",
    "evals/src/llm.ts",
  ];
}

function main() {
  const files = Object.fromEntries(guardrailsFrozenPaths().map((p) => [p, sha256File(p)]));
  const out = {
    note: "Frozen before the guardrails run. A test fails if any listed file changes. The run script checks the model name again. The API key is never stored.",
    frozen_at: new Date().toISOString(),
    gemini_model: config().model,
    files,
  };
  writeFileSync(fileURLToPath(GUARDRAILS_FROZEN_URL), JSON.stringify(out, null, 2) + "\n");
  console.log(`Froze ${Object.keys(files).length} files.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
