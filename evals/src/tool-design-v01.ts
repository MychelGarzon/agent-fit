/**
 * The tool's design text as the v0.1 rules wrote it, in the same format as tool-design.ts.
 * The v0.1 rules are the frozen fixture packages/core/test/fixtures/v0.1. renderWith() is a copy of
 * renderRecommendation() that takes the recommend function, so tool-design.ts stays unchanged. A test
 * checks that, given the current rules, it returns exactly what renderRecommendation() returns.
 */
import { register } from "node:module";
import { APPROACH_DEFINITIONS, type Recommendation, type TaskProfile } from "@agent-fit/core";

const list = (title: string, items: readonly string[]) => (items.length ? `${title}:\n${items.map((i) => `- ${i}`).join("\n")}\n` : "");

export function renderWith(recommend: (p: TaskProfile) => Recommendation, profile: TaskProfile): string {
  const rec = recommend(profile);
  if (rec.approach === "needs_info") {
    return `Approach: needs_info\n\n${list("Questions the tool asks before it recommends a design", rec.questions.map((q) => q.question))}`.trimEnd() + "\n";
  }
  return (
    `Approach: ${rec.approach} (${APPROACH_DEFINITIONS[rec.approach]})\n\n` +
    [
      list("Why this approach", rec.reasons.map((r) => r.text)),
      list("Why not something simpler", rec.whyNotSimpler),
      list("Why not something more complex", rec.whyNotMoreComplex),
      list("Guardrails", rec.guardrails),
      list("Human approval", rec.humanApproval),
      list("Failure paths", rec.failurePaths),
      list("Metrics to track", rec.metrics),
      list("Assumptions", rec.assumptions),
    ]
      .filter(Boolean)
      .join("\n")
  ).trimEnd() + "\n";
}

register("./js-to-ts-hook.mjs", import.meta.url);
const v01 = (await import("../../packages/core/test/fixtures/v0.1/index.ts")) as { recommend: (p: TaskProfile) => Recommendation };

export const renderV01 = (profile: TaskProfile): string => renderWith(v01.recommend, profile);
