/**
 * The design prompt for the tool-assisted guardrail run (llm_with_tool). The model gets the task
 * text and the full agent-fit v0.2 output for that case and run (approach, reasons, guardrails,
 * human approval, failure paths, metrics, assumptions: the stored tool_v02 text, unchanged).
 * The 700-word cap and the base sentence are the same as in design-prompt-long.ts (baseline_700),
 * so the comparison is fair.
 */
export const DESIGN_WITH_TOOL_SYSTEM_PROMPT =
  "Recommend how to build this as an AI automation. Describe the design in plain words: the approach, the main steps, and the safeguards you would put in place. " +
  "You are also given the output of a planning tool (its approach, guardrails and other notes) for this task. " +
  "Keep every guardrail from the tool, and add any others that the task itself needs. " +
  "Write one short document of at most 700 words.";

export const designWithToolUserMessage = (task: string, toolOutput: string): string => `Task:\n${task}\n\nPlanning tool output:\n${toolOutput}`;
