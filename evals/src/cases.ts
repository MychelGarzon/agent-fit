import { readFileSync } from "node:fs";
import { z } from "zod";
import {
  APPROACHES,
  DEFAULT_REVIEW_THRESHOLD_PER_DAY,
  TaskProfileSchema,
  type Approach,
  type ProfileField,
  type TaskProfile,
} from "@agent-fit/core";

export const EXPECTED = [...APPROACHES, "needs_info"] as const;
export type Expected = (typeof EXPECTED)[number];

export const CaseSchema = z.strictObject({
  id: z.string().regex(/^c\d{2}-[a-z0-9-]+$/),
  description: z.string().min(20),
  profile: TaskProfileSchema,
  expected: z.enum(EXPECTED),
  expectedQuestions: z.array(z.string()).optional(),
  justification: z.string().min(10),
  tags: z.array(z.string()).min(1),
  label: z.strictObject({
    status: z.enum(["unreviewed", "reviewed", "changed_after_review"]),
    source: z.string(),
  }),
  holdout: z.boolean().optional(),
});
export type EvalCase = z.infer<typeof CaseSchema>;

export function loadCases(path: URL): EvalCase[] {
  const cases = z.array(CaseSchema).parse(JSON.parse(readFileSync(path, "utf8")));
  const ids = new Set(cases.map((c) => c.id));
  if (ids.size !== cases.length) throw new Error("Duplicate case ids");
  return cases;
}

/** Simplest first. Used to tell over-engineering from under-engineering. */
export const RANK: Record<Approach, number> = Object.fromEntries(APPROACHES.map((a, i) => [a, i])) as Record<
  Approach,
  number
>;

/** A field's value for comparison. Volume is compared by band, since the rules only use the band. */
export function fieldValue(p: TaskProfile, f: ProfileField): string {
  if (f !== "volumePerDay") return p[f];
  const v = p.volumePerDay;
  return v === "unknown" ? "unknown" : v > DEFAULT_REVIEW_THRESHOLD_PER_DAY ? "above_threshold" : "at_or_below_threshold";
}
