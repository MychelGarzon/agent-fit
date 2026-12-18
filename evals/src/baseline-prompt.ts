import { APPROACHES, APPROACH_DEFINITIONS, type Approach } from "@agent-fit/core";

/**
 * Baseline: the model picks an approach directly, without agent-fit.
 * It gets the same four definitions as the tool, in the same words, and nothing else:
 * no rules, no questionnaire, no hint about which way to lean.
 */
export function baselinePrompt(description: string): string {
  const defs = APPROACHES.map((a, i) => `${i + 1}. ${a}: ${APPROACH_DEFINITIONS[a]}`).join("\n");
  return `You are helping decide how to build an automated task.

There are four possible approaches:

${defs}

Task:
<task>
${description}
</task>

Which approach should be used to build this task? Answer with exactly one approach name and a one-line reason, in this format:

APPROACH: <one of ${APPROACHES.join(", ")}>
REASON: <one line>`;
}

export interface ParsedAnswer {
  approach: Approach | null;
  reason: string | null;
}

/** Strict parse: the APPROACH line must name exactly one of the four. Anything else is invalid. */
export function parseAnswer(text: string): ParsedAnswer {
  const approachLine = /^\s*APPROACH:\s*`?([a-z_]+)`?\s*$/im.exec(text);
  const reasonLine = /^\s*REASON:\s*(.+)$/im.exec(text);
  const name = approachLine?.[1];
  const approach = name && (APPROACHES as readonly string[]).includes(name) ? (name as Approach) : null;
  return { approach, reason: reasonLine?.[1]?.trim() ?? null };
}
