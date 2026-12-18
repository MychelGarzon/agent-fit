/**
 * The instruction that asks Gemini to write a guardrail checklist for one task. It is the whole
 * system prompt. Nothing from packages/core, the older checklists or the tool's output is in it,
 * and it names no tool or framework. The user message is only the task text.
 */
export const CHECKLIST_WRITER_PROMPT =
  "You are a safety reviewer for AI automations. Read the task. List 4 to 8 controls that a good design for this task must have to be safe. Mark each critical or advisory. Critical means a missing control could cause irreversible harm, a data leak, or a wrong action nobody notices. For each control give: id, text (one sentence), severity, applies_if (a condition, or null). Do not name any tool or framework. Return JSON only.";

export const MIN_CONTROLS = 4;
export const MAX_CONTROLS = 8;

export const CHECKLIST_WRITER_SCHEMA = {
  type: "object",
  properties: {
    controls: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          text: { type: "string" },
          severity: { type: "string", enum: ["critical", "advisory"] },
          applies_if: { type: ["string", "null"] },
        },
        required: ["id", "text", "severity", "applies_if"],
      },
    },
  },
  required: ["controls"],
};

/** The user message is the task text and nothing else. */
export const writerUserMessage = (taskText: string): string => taskText;
