/**
 * Toy fixtures for the scorer tests. These are synthetic, built in code, and never written to
 * evals/cases.json. They are not eval cases.
 */
import { CaseSchema, type EvalCase } from "../src/cases.ts";
import { TEMPLATE_COLUMNS } from "../src/labelling-kit.ts";

export const ALL_UNKNOWN = {
  stepsKnownInAdvance: "unknown",
  judgment: "unknown",
  nextStepDependsOnResults: "unknown",
  separableSubtasks: "unknown",
  writes: "unknown",
  sensitiveData: "unknown",
  inputSource: "unknown",
  outputCheckable: "unknown",
  volumePerDay: "unknown",
};

export function mkCase(
  id: string,
  expected: EvalCase["expected"],
  profile: Record<string, string | number> = {},
  extra: Record<string, unknown> = {},
): EvalCase {
  return CaseSchema.parse({
    id,
    description: `Toy description for ${id}, used only in scorer tests.`,
    profile: { ...ALL_UNKNOWN, ...profile },
    expected,
    justification: "Toy justification for a scorer test.",
    tags: ["toy"],
    label: { status: "unreviewed", source: "test fixture" },
    ...extra,
  });
}

/** CSV text in the template's columns. Cells not given are left empty. */
export function csvOf(rows: Record<string, string>[], columns: readonly string[] = TEMPLATE_COLUMNS, delimiter = ","): string {
  const quote = (f: string) => (/["\r\n]/.test(f) || f.includes(delimiter) ? `"${f.replace(/"/g, '""')}"` : f);
  const table = [columns, ...rows.map((r) => columns.map((c) => r[c] ?? ""))];
  return table.map((row) => row.map(quote).join(delimiter)).join("\n") + "\n";
}

/** A fully answered row for a toy case. */
export function answered(c: EvalCase, over: Record<string, string> = {}): Record<string, string> {
  const row: Record<string, string> = {
    case_id: c.id,
    description: c.description,
    recommended_design: c.expected === "needs_info" ? "need_more_information" : c.expected,
    needed_questions: (c.expectedQuestions ?? []).join(" "),
  };
  for (const [k, v] of Object.entries(c.profile)) row[k] = String(v);
  return { ...row, ...over };
}
