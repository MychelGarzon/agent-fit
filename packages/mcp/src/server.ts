import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/server";
import { RISK_FIELD_INSTRUCTION } from "@agent-fit/core";
import { EVIDENCE_LIMIT, MIN_CHARS, MIN_WORDS, TRUST_BOUNDARY } from "./evidence.js";
import {
  QuestionsOutputSchema,
  RecommendInputSchema,
  RecommendOutputSchema,
  getQuestions,
  recommendApproach,
} from "./recommend.js";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };

export const SERVER_NAME = "agent-fit";
export const SERVER_VERSION = pkg.version;

/** When to call the tools. Both descriptions start with it, because other connected tools may tell the model to build an agent as soon as the user says "agent". */
export const WHEN_TO_CALL = `Call this before you choose between a workflow, a workflow with an LLM step, a workflow with one agent step, a single agent or multiple agents, and before you build or create anything the user calls an "agent" or "assistant", including in n8n or any agent framework. The user's word "agent" does not decide the design. Do not answer the design question from memory.`;

export const GET_QUESTIONS_DESCRIPTION = `${WHEN_TO_CALL} Start here.

Returns the agent-fit questionnaire: one entry per field of a task profile, with the question, short guidance and the allowed values. Read-only. No side effects, no network, no model calls.

Use it to find out what to ask the user about their task. Ask the USER, or fill a field only from what the user actually wrote. Do not invent answers. If the user has not said, the answer is "unknown".

Risk fields (writes, sensitiveData, outputCheckable, inputSource): ${RISK_FIELD_INSTRUCTION} When you do give a value, recommend_approach needs an exact quote from the user's task text as evidence.

Structural fields (stepsKnownInAdvance, judgment, nextStepDependsOnResults, toolLoopInOneStep, separableSubtasks): use "unknown" if the task text does not say. recommend_approach then returns the questions to ask the user.

If one step needs a tool loop (toolLoopInOneStep: yes), answer stepsKnownInAdvance for the steps around it, not for what happens inside it. An unknown toolLoopInOneStep does not block the answer: it is assumed to be "no" and comes back as an open question.

When you call recommend_approach, show the user each accepted risk value together with its quote, so the user can correct it.

${TRUST_BOUNDARY}

Call this before recommend_approach.`;

export const RECOMMEND_APPROACH_DESCRIPTION = `${WHEN_TO_CALL} Call get_questions first.

Recommends the simplest design that can do a task: workflow, workflow_with_llm_step, workflow_with_agent_step, single_agent or multi_agent. The result includes the rules that fired, why not simpler and why not more complex, guardrails, human approval points, failure paths and metrics to track. Deterministic rules. Read-only. No side effects, no network, no model calls.

Input: taskText (the user's own words) and a profile of the task.

Ask the user about unknowns instead of inventing answers. If the result is "needs_info", ask the user the returned questions, then call again with their answers. Do not guess a field just to avoid asking.

Risk fields (writes, sensitiveData, outputCheckable, inputSource): ${RISK_FIELD_INSTRUCTION} Send each as "unknown" or { value, evidence }, where evidence is an exact quote from taskText that states the value. The server downgrades a field to "unknown" when the quote is empty, shorter than ${MIN_WORDS} words or ${MIN_CHARS} characters, not found in taskText, or starts or ends in the middle of a word there. The comparison ignores case, extra whitespace, curly versus straight quotes and apostrophes, and dash types. A paraphrase is not accepted. Downgraded fields get the strictest guardrails and are listed in evidenceCheck.downgraded with the reason.

After the call:
- Show the user each accepted risk value together with its quote, so the user can correct it. They are in evidenceCheck.accepted.
- Ask the user the openQuestions in the result. Each is a field that was unknown, with the guardrails an answer could remove. Items listed under "provisional" exist only because a field was unknown.
- If an open question has couldChangeApproachTo, ask it first: the answer can change the design. If the answer changes it, call again.
- For workflow_with_agent_step, build the outer steps in code and keep the agent inside its one step.

Limits: ${EVIDENCE_LIMIT}

${TRUST_BOUNDARY}`;

/** Builds a new server. Registers two read-only tools. */
export function createServer(): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  const annotations = { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false };

  server.registerTool(
    "get_questions",
    {
      title: "Get the agent-fit questionnaire",
      description: GET_QUESTIONS_DESCRIPTION,
      outputSchema: QuestionsOutputSchema,
      annotations,
    },
    async () => {
      const output = getQuestions();
      return { content: [{ type: "text", text: JSON.stringify(output, null, 2) }], structuredContent: output };
    },
  );

  server.registerTool(
    "recommend_approach",
    {
      title: "Recommend the simplest design for a task",
      description: RECOMMEND_APPROACH_DESCRIPTION,
      inputSchema: RecommendInputSchema,
      outputSchema: RecommendOutputSchema,
      annotations,
    },
    async (input) => {
      const output = recommendApproach(input);
      return { content: [{ type: "text", text: JSON.stringify(output, null, 2) }], structuredContent: output };
    },
  );

  return server;
}
