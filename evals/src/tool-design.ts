/**
 * Renders the tool's output as plain text, in the tool's own words, for the guardrails run:
 * the approach, why this one, and every list the tool returned. Nothing is added.
 */
import { APPROACH_DEFINITIONS, recommend, type TaskProfile } from "@agent-fit/core";

const list = (title: string, items: readonly string[]) => (items.length ? `${title}:\n${items.map((i) => `- ${i}`).join("\n")}\n` : "");

export function renderRecommendation(profile: TaskProfile): string {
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
