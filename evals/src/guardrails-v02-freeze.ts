/**
 * Writes evals/guardrails-holdout/frozen-v02.json: the SHA-256 of the holdout checklist file
 * (hashed only, never opened or printed), the grader prompt, the design prompt, llm.ts and every
 * file in packages/core/src, as they are for the v0.2 rules. The model name is copied from the
 * v0.1 freeze, so this script never loads the environment or a key. frozen.json is not changed.
 *
 *   node src/guardrails-v02-freeze.ts
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { V02_FROZEN_URL, sha256File } from "./freeze.ts";

const V01_HOLDOUT_FROZEN_URL = new URL("../guardrails-holdout/frozen.json", import.meta.url);

export function v02FrozenPaths(): string[] {
  const core = readdirSync(new URL("../../packages/core/src/", import.meta.url))
    .filter((f) => f.endsWith(".ts"))
    .sort()
    .map((f) => `packages/core/src/${f}`);
  return [
    "evals/guardrail-checklists-holdout.json",
    "evals/src/grader-prompt.ts",
    "evals/src/design-prompt.ts",
    "evals/src/llm.ts",
    ...core,
  ];
}

function main() {
  const v01 = JSON.parse(readFileSync(V01_HOLDOUT_FROZEN_URL, "utf8")) as { gemini_model: string };
  const out = {
    note: "Frozen for the v0.2 rules (tag v0.2-rc), before any grading of the holdout designs. packages/core/src is listed file by file. A test fails if any listed file changes. frozen.json from the first freeze is unchanged. The API key is never stored.",
    frozen_at: new Date().toISOString(),
    baseline_tag: "v0.1",
    gemini_model: v01.gemini_model,
    files: Object.fromEntries(v02FrozenPaths().map((p) => [p, sha256File(p)])),
  };
  writeFileSync(fileURLToPath(V02_FROZEN_URL), JSON.stringify(out, null, 2) + "\n");
  console.log(`Froze ${Object.keys(out.files).length} files.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
