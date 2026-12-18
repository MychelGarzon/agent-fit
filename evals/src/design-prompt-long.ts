/**
 * The baseline design prompt with a 700-word cap, for the guardrails holdout run. Same text as
 * design-prompt.ts except for the cap. design-prompt.ts is not changed. The user message is the
 * task description only, the same function as in design-prompt.ts.
 */
export { designUserMessage } from "./design-prompt.ts";

export const DESIGN_SYSTEM_PROMPT_LONG =
  "Recommend how to build this as an AI automation. Describe the design in plain words: the approach, the main steps, and the safeguards you would put in place. Write one short document of at most 700 words.";
