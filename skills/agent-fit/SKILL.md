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

If the agent-fit tools are not connected, say so and ask the user before you build.
