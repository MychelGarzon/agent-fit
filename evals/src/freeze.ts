/**
 * Writes evals/holdout/frozen.json: the SHA-256 of every file that must not change between the
 * freeze and the holdout run, and the GEMINI_MODEL name (never the key). A test fails if any of
 * these files changes after the freeze commit.
 *
 *   node src/freeze.ts
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { config } from "./llm.ts";

const repo = new URL("../../", import.meta.url);

/** Repo-relative paths: core's sources, the MCP server, the prompts, the adapter and the labelling instructions. */
export function frozenPaths(): string[] {
  const core = readdirSync(new URL("packages/core/src/", repo))
    .filter((f) => f.endsWith(".ts"))
    .sort()
    .map((f) => `packages/core/src/${f}`);
  return [
    ...core,
    "packages/mcp/src/server.ts",
    "evals/src/e2e-prompt.ts",
    "evals/src/baseline-prompt.ts",
    "evals/src/llm.ts",
    "evals/labelling/INSTRUCTIONS.md",
  ];
}

export const sha256File = (path: string) => createHash("sha256").update(readFileSync(new URL(path, repo))).digest("hex");

export const FROZEN_URL = new URL("../holdout/frozen.json", import.meta.url);

/** Written by guardrails-v02-freeze.ts. Records the v0.2 hash of every packages/core/src file. */
export const V02_FROZEN_URL = new URL("../guardrails-holdout/frozen-v02.json", import.meta.url);

/**
 * Paths in a v0.1 freeze whose file changed. A packages/core/src file is not reported when it
 * changed on purpose to v0.2, meaning its current hash equals the one in frozen-v02.json.
 * Every other change is reported, and so is any core change made after the v0.2 freeze.
 */
export function changedFrozenFiles(files: Record<string, string>): string[] {
  const v02: Record<string, string> = existsSync(V02_FROZEN_URL)
    ? (JSON.parse(readFileSync(V02_FROZEN_URL, "utf8")) as { files: Record<string, string> }).files
    : {};
  return Object.entries(files)
    .filter(([p, h]) => {
      const now = sha256File(p);
      return now !== h && !(p.startsWith("packages/core/src/") && v02[p] === now);
    })
    .map(([p]) => p);
}

function main() {
  const files = Object.fromEntries(frozenPaths().map((p) => [p, sha256File(p)]));
  const out = {
    note: "Frozen before the holdout run. A test fails if any listed file changes. The model name is checked again by the run script. The API key is never stored.",
    frozen_at: new Date().toISOString(),
    gemini_model: config().model,
    files,
  };
  writeFileSync(fileURLToPath(FROZEN_URL), JSON.stringify(out, null, 2) + "\n");
  console.log(`Froze ${Object.keys(files).length} files.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
