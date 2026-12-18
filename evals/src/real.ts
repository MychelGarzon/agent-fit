/**
 * The real-task case file: five tasks from the project owner's anonymized client work, with no
 * labels yet. A row holds the text and nothing that names a client or project.
 */
import { existsSync, readFileSync } from "node:fs";
import { z } from "zod";

export const REAL_URL = new URL("../real/cases.json", import.meta.url);

/** The one message every reader of evals/real/ gives when the folder is not there. */
export const REAL_MISSING_MESSAGE = "evals/real/ is private and not included in this repository";
/** True when the private real-task files are present. */
export const REAL_PRESENT = existsSync(REAL_URL);
/** Test title for a test that needs evals/real/: the skip reason shows in the skipped title. */
export const realTitle = (title: string): string => (REAL_PRESENT ? title : `${title} (skipped: ${REAL_MISSING_MESSAGE})`);

export const RealCaseSchema = z.strictObject({
  id: z.string().regex(/^r\d{2}$/),
  text: z.string().min(20),
  source: z.literal("owner client work (anonymized)"),
  label_source: z.string().min(1),
});
export type RealCase = z.infer<typeof RealCaseSchema>;

export const RealFileSchema = z.strictObject({ note: z.string(), cases: z.array(RealCaseSchema) });

export function loadReal(path: URL = REAL_URL): RealCase[] {
  if (!existsSync(path)) throw new Error(REAL_MISSING_MESSAGE);
  const { cases } = RealFileSchema.parse(JSON.parse(readFileSync(path, "utf8")));
  if (new Set(cases.map((c) => c.id)).size !== cases.length) throw new Error("Duplicate real ids");
  return cases;
}
