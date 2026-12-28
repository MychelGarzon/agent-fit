/**
 * Keeps the older freeze files checkable after v0.2 changes files they list. No old hash is updated.
 *
 *   1. The freeze files themselves are pinned by SHA-256 (RECORDS).
 *   2. Every hash in them must match real content: the live file or a stored copy.
 *   3. Only the files in SUPERSEDED may differ from their record. Every other listed file must match live.
 *   4. Once evals/holdout-v0.2/frozen-v0.2.json exists, the live files must match it.
 *
 * The old runners do not use this module. They compare with the live files (changedFrozenFiles in
 * freeze.ts, or their own check), so they refuse to start when live core is not what they were frozen with.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

const repo = new URL("../../", import.meta.url);

/** Returns a file's content by repo-relative path, or undefined if it does not exist. */
export type Read = (path: string) => Buffer | string | undefined;
export const readRepo: Read = (path) => {
  const url = new URL(path, repo);
  return existsSync(url) ? readFileSync(url) : undefined;
};

const sha256 = (content: Buffer | string) => createHash("sha256").update(content).digest("hex");

/** The older freeze files and their own SHA-256, taken before any v0.2 change. */
export const RECORDS: Readonly<Record<string, string>> = {
  "evals/holdout/frozen.json": "a837618f39a0b5289fb22030ad0feb6b416f20ce1796a4c66f763cf1aadd9e0e",
  "evals/guardrails-run/frozen.json": "76498eb5a7a2556fac2c5eb60bff114d85b08ed05401a784029de9db2e856837",
  "evals/guardrails-holdout/frozen.json": "408217b3a152fad5be2175f5733467992871271fe51963d524ff7076dc891e10",
  "evals/guardrails-holdout/frozen-v02.json": "23425f949e5015c3cf8a6a36c690ed474feb4f048cfc5f27a81cf2c90510b251",
  "evals/guardrails-holdout-run/frozen.json": "cf614544e0ba6da0ef219ebd950efafaf28b92541ef71411fe7d7f6574838c8e",
  "evals/guardrails-assisted-run/frozen.json": "4471190e2be6c4f1d518e1c8c83b7de2e3d24eabddd1e678baf70385a2d013ac",
};

const coreCopies = (file: string) => [
  `packages/core/test/fixtures/v0.1/${file}`,
  `packages/core/test/fixtures/v0.1.0-npm/${file}`,
];

/** The only files that may differ from an older record, each with its stored copies. */
export const SUPERSEDED: Readonly<Record<string, readonly string[]>> = {
  "packages/core/src/engine.ts": coreCopies("engine.ts"),
  "packages/core/src/questions.ts": coreCopies("questions.ts"),
  "packages/core/src/rules.ts": coreCopies("rules.ts"),
  "packages/core/src/schema.ts": coreCopies("schema.ts"),
  "packages/mcp/src/server.ts": ["evals/frozen-archive/server.ts.txt"],
};

/** Everything wrong with the older records. An empty list means every old hash is still verifiable. */
export function archiveProblems(read: Read = readRepo): string[] {
  const problems: string[] = [];
  for (const [record, pinned] of Object.entries(RECORDS)) {
    const text = read(record);
    if (text === undefined) {
      problems.push(`${record}: missing`);
      continue;
    }
    if (sha256(text) !== pinned) problems.push(`${record}: the freeze file itself was edited`);
    const { files } = JSON.parse(String(text)) as { files: Record<string, string> };
    for (const [path, hash] of Object.entries(files)) {
      const copies = SUPERSEDED[path];
      if (copies) {
        // The copy is required even while the live file still matches, so it cannot go missing later.
        const found = copies.some((c) => {
          const content = read(c);
          return content !== undefined && sha256(content) === hash;
        });
        if (!found) problems.push(`${record}: no stored copy of ${path} has the recorded hash`);
        continue;
      }
      const live = read(path);
      if (live === undefined) problems.push(`${record}: ${path} is missing`);
      else if (sha256(live) !== hash) problems.push(`${record}: ${path} changed and is not allowed to`);
    }
  }
  return problems;
}

export const V020_DIR = "evals/holdout-v0.2/";
export const V020_FROZEN = `${V020_DIR}frozen-v0.2.json`;
/** Files that may exist only after the v0.2 freeze. */
export const V020_RESULTS = ["results/a.json", "results/b.json", "results/c.json", "results/d.json", "RESULTS.md"].map((f) => V020_DIR + f);

/**
 * The guard on live files from the v0.2 freeze onwards. Before the freeze file exists it reports only
 * results that should not be there yet.
 */
export function liveProblems(read: Read = readRepo): string[] {
  const text = read(V020_FROZEN);
  if (text === undefined) return V020_RESULTS.filter((f) => read(f) !== undefined).map((f) => `${f} exists, but ${V020_FROZEN} does not`);
  const { files } = JSON.parse(String(text)) as { files: Record<string, string> };
  const problems = Object.keys(SUPERSEDED).filter((p) => !(p in files)).map((p) => `${V020_FROZEN} does not list ${p}`);
  for (const [path, hash] of Object.entries(files)) {
    const live = read(path);
    if (live === undefined) problems.push(`${path} is missing`);
    else if (sha256(live) !== hash) problems.push(`${path} changed after the v0.2 freeze`);
  }
  return problems;
}
