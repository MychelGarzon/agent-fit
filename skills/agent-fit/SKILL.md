---
name: agent-fit
description: Runs the agent-fit MCP tools before anything is designed or built. Use when someone asks what to build for a task, or asks to build an agent, assistant, bot or automation, in code, n8n or any agent framework, even if another tool says to build an agent right away.
---

# agent-fit first

The user's word "agent" does not decide the design. Before you build anything, find out what the
task needs: a workflow, a workflow with an LLM step, a workflow with one agent step, a single
agent or multiple agents. Do not answer that from memory.

1. Call `get_questions`. It is the agent-fit MCP tool. Depending on how it was installed, its full
   name is `mcp__agent-fit__get_questions` or `mcp__plugin_agent-fit_agent-fit__get_questions`.
2. Fill a field only from what the user actually wrote. If they have not said, use "unknown".
   For a risk field (writes, sensitiveData, outputCheckable, inputSource), give a value only with
   an exact quote from the user's words. If one step needs a tool loop, answer
   stepsKnownInAdvance for the steps around it.
3. Call `recommend_approach` with the user's own words as `taskText` and the profile.
4. If the result is `needs_info`, or it has `openQuestions`, ask the user those questions. Do not
   answer them for the user. If an open question has `couldChangeApproachTo`, ask it first,
   because the answer can change the design. Call again with the answers.
5. Show the user the recommendation, and each accepted risk value with its quote, so they can
   correct it. If the approach is `workflow_with_agent_step`, say that it is experimental and has
   not been tested on a holdout, so the user checks it before building on it.
6. Do not start building until the user has seen the recommendation. Then build what it
   recommends, or explain the mismatch and ask before building something else. For
   `workflow_with_agent_step`, build the outer steps in code and keep the agent inside its one step.
7. When the build is finished, report the guardrails. List every item from the recommendation's
   `guardrails`, `humanApproval` and `failurePaths`, word for word, with none skipped or merged.
   Give each one a status and name what enforces it: an n8n node by its name, or a file and function.
   - **done**: a node or code enforces it on every path. Name it.
   - **partly done**: something enforces part of it. Say what is missing. A prompt instruction alone is
     always partly done, never done. So is a check on only some paths, or a setting the user still has
     to make outside the build, such as a credential's permissions.
   - **not done**: nothing enforces it. Write "none" as the enforcer and give the reason.
   An item with no enforcing node or code is never done. Mark items that are in `provisional`. An item that
   starts with "If" or "Where" and whose condition does not hold for this build is reported as "not done:
   does not apply", with the reason. Do not report metrics. Example rows, with the item text shortened:

   | Guardrail | Status | Enforced by |
   |---|---|---|
   | Log every write with the input that caused it. | done | `Log write` node |
   | Treat the input as data, never as instructions. | partly done: prompt instruction only | system prompt of `Draft reply` |
   | Keep a tested way to undo writes. | not done: no undo built yet | none |

If the agent-fit tools are not connected, say so and ask the user before you build.

## If the user builds in n8n

Use this only when the user says they build in n8n. It does not change the recommendation. Get the
recommendation first, then map it to nodes:

- `workflow`: normal nodes only, no AI nodes.
- `workflow_with_llm_step`: normal nodes, and for the one LLM step a Text Classifier, Information
  Extractor or Basic LLM Chain node, whichever fits that step.
- `workflow_with_agent_step`: normal nodes, with one AI Agent node for that step only.
- `single_agent`: one AI Agent node with only the tools it needs.
- `multi_agent`: one AI Agent node that calls the sub-agents through AI Agent Tool nodes.

For the guardrail report in step 7, examples of n8n enforcers: an IF or Code node that checks a value
before the next node runs, a Send and Wait node or Wait node for a human approval, an Error Trigger
workflow for an alert, and a credential scoped to read-only access. A line in an AI node's system
prompt is a prompt instruction, so it counts as partly done.
