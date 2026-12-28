# agent-fit-mcp

An MCP server that tells you the simplest design for a task: a workflow, a workflow with one LLM step, a workflow with one bounded agent step, a single agent, or multiple agents. It is rules-based and checks every claim against a quote from your task text.

## Install

```
claude mcp add agent-fit -- npx -y agent-fit-mcp
```

## Tools

- `get_questions`: lists the ten fields to fill in about a task.
- `recommend_approach`: takes the task text and those fields, and returns a recommendation. It lists which quotes were accepted and which were downgraded.

No network, no LLM, read-only. It runs on your machine over stdio.

Docs, evals and the rules: https://github.com/MychelGarzon/agent-fit

MIT license.
