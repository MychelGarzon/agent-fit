/**
 * The holdout case file: ten posts from the n8n community forum, with no labels yet.
 * It is a different shape from cases.json. A row holds a link and the opening of the post, and
 * label_source says who labelled it ("pending" until a labeller has). It never holds a profile or
 * an expected answer, so it cannot be used as a reference until labels exist.
 */
import { readFileSync } from "node:fs";
import { z } from "zod";

export const HOLDOUT_URL = new URL("../holdout/cases.json", import.meta.url);

export const HoldoutCaseSchema = z.strictObject({
  id: z.string().regex(/^h\d{2}$/),
  source: z.literal("n8n community forum"),
  source_url: z.url().refine((u) => new URL(u).hostname === "community.n8n.io", "must be on community.n8n.io"),
  source_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  date_confirmed: z.boolean(),
  excerpt: z.string().min(1),
  paraphrased: z.boolean(),
  label_source: z.string().min(1),
});
export type HoldoutCase = z.infer<typeof HoldoutCaseSchema>;

export const HoldoutFileSchema = z.strictObject({ note: z.string(), cases: z.array(HoldoutCaseSchema) });

export function loadHoldout(path: URL = HOLDOUT_URL): HoldoutCase[] {
  const { cases } = HoldoutFileSchema.parse(JSON.parse(readFileSync(path, "utf8")));
  if (new Set(cases.map((c) => c.id)).size !== cases.length) throw new Error("Duplicate holdout ids");
  return cases;
}

/** What the labeller sees in the description column: the link and the opening of the post. Nothing else. */
export function holdoutDescription(c: HoldoutCase): string {
  const lines = [`Post: ${c.source_url}`, `Excerpt: ${c.excerpt}`];
  if (c.paraphrased) lines.push("This excerpt is a paraphrase. Trust the live post over the excerpt.");
  return lines.join("\n");
}
