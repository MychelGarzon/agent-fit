/**
 * Writes evals/holdout-v0.2/frozen-v0.2.json: the SHA-256 of everything that must not change between
 * the freeze and the end of the v0.2 holdout run. The model name is copied from the v0.1 freeze, so this
 * script loads no environment and no key. It hashes the labels and prints no content.
 *
 *   node src/hybrid/freeze.ts
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { FROZEN_URL, sha256File } from "../freeze.ts";
import { V020_DIR, V020_FROZEN, V020_RESULTS } from "../frozen-archive.ts";
import { DIR, V02_LABELS, loadPassBar, loadPosts, loadSelection, type Selection } from "./spec.ts";
import { firstLabels, nextStep, readSheets, select } from "./select.ts";

const repo = new URL("../../../", import.meta.url);

const tsIn = (dir: string) =>
  readdirSync(new URL(dir, repo))
    .filter((f) => f.endsWith(".ts"))
    .sort()
    .map((f) => dir + f);

/** Code, prompts and rules. These exist already, so a test can check the list before the freeze. */
export const frozenCode = (): string[] => [
  ...tsIn("packages/core/src/"),
  ...tsIn("packages/core/test/fixtures/v0.1.0-npm/"),
  "packages/mcp/src/server.ts",
  "packages/mcp/src/recommend.ts",
  ...tsIn("evals/src/hybrid/"),
  "evals/src/cases.ts",
  "evals/src/core-v010.ts",
  "evals/src/csv.ts",
  "evals/src/fetch-holdout.ts",
  "evals/src/holdout-run.ts",
  "evals/src/holdout-score.ts",
  "evals/src/js-to-ts-hook.mjs",
  "evals/src/labels.ts",
  "evals/src/llm.ts",
  "evals/src/llm-label.ts",
  "evals/labelling-v0.2/INSTRUCTIONS.md",
  `${V020_DIR}COLLECTION-RULE.md`,
  `${V020_DIR}pass-bar.json`,
];

const Labeller = z.strictObject({
  human: z.literal(true),
  sawEngineOutput: z.literal(false),
  worksOnAgentFit: z.literal(false),
  finished: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export const LabellersSchema = z.strictObject({ first: Labeller, second: Labeller.nullable() });
export type Labellers = z.infer<typeof LabellersSchema>;

/** Reads the second labeller's sheet, which must hold exactly the selected cases. */
export function readSecond(selection: Selection) {
  const url = new URL("labels/second.csv", DIR);
  if (!existsSync(url)) return null;
  const rows = readSheets([readFileSync(url, "utf8")]);
  const want = selection.selected.map((s) => s.id);
  if (rows.length !== want.length || rows.some((r) => !want.includes(r.id))) throw new Error("labels/second.csv does not hold exactly the selected cases.");
  return rows;
}

function main() {
  const at = (p: string) => new URL(p, repo);
  if (existsSync(at(V020_FROZEN))) throw new Error("Already frozen. Nothing was changed.");
  const early = V020_RESULTS.filter((f) => existsSync(at(f)));
  if (early.length > 0) throw new Error(`Results exist before the freeze: ${early.join(", ")}.`);

  const selection = loadSelection();
  const { posts, collected } = loadPosts();
  const now = select(posts, firstLabels(), loadPassBar());
  if (JSON.stringify(now) !== JSON.stringify(selection)) throw new Error("selection.json does not match the labels. Run select.ts --write again.");
  const next = nextStep(now, posts.length, collected.length);
  if (next !== "complete" && next !== "stop_short") throw new Error("Labelling has not stopped yet.");
  const labellers = LabellersSchema.parse(JSON.parse(readFileSync(new URL("labels/labellers.json", DIR), "utf8")));
  const second = readSecond(selection);
  if ((second === null) !== (labellers.second === null)) throw new Error("labellers.json and labels/second.csv disagree about a second labeller.");

  const labelFiles = readdirSync(new URL("labels/", DIR)).filter((f) => /^(first-\d+|second)\.csv$|^labellers\.json$/.test(f)).sort();
  const files = [...frozenCode(), ...["posts.json", "hashes.json", "selection.json", ...labelFiles.map((f) => `labels/${f}`)].map((f) => V020_DIR + f)];
  const v01 = JSON.parse(readFileSync(FROZEN_URL, "utf8")) as { gemini_model: string };
  const out = {
    note: "Frozen before any engine or model run on the v0.2 holdout. A test fails if a listed file changes. evals/holdout/frozen.json stays as the record of v0.1. The API key is never stored.",
    frozen_at: new Date().toISOString(),
    gemini_model: v01.gemini_model,
    label_fields: V02_LABELS.fields.length,
    files: Object.fromEntries(files.map((p) => [p, sha256File(p)])),
  };
  writeFileSync(at(V020_FROZEN), JSON.stringify(out, null, 2) + "\n");
  console.log(`Froze ${files.length} files and ${selection.selected.length} cases. Commit this before the run.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
