/**
 * The baseline design prompt for the guardrails run: a model describes a design in plain words,
 * without agent-fit. The system prompt is fixed text. The user message is the task description only.
 */
export const DESIGN_SYSTEM_PROMPT =
  "Recommend how to build this as an AI automation. Describe the design in plain words: the approach, the main steps, and the safeguards you would put in place. Write one short document of at most 250 words.";

export const designUserMessage = (description: string): string => description;
