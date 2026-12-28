# Changelog

Versions of the npm package `agent-fit-mcp`. The rules in `packages/core` have the same version number and are bundled into it.

## Plugin 0.2.1 (2026-12-28)

Skill text only. The plugin version is separate from the npm package. `.mcp.json` still pins `agent-fit-mcp@0.2.0`, and the server, rules, prompts and questions are unchanged.

### Added

- The skill has a short section for people who build in n8n. It maps each approach to n8n nodes and does not change the recommendation.

## 0.2.0 (2026-12-28, experimental)

### Experimental

- New approach `workflow_with_agent_step`: the steps are fixed, and one step needs a model that uses tools in a loop.
- New question and profile field `toolLoopInOneStep` (`yes`, `no` or `unknown`), which leads to it.

**Status:** tried on 12 development cases with draft labels that no human has reviewed. Not yet tested on a holdout. The development cases come from the same author as the rules, so they are not proof that it works. The approach, the field and the wording may change or be removed after the holdout run.

### Added

- Guardrails for the new approach (rule G17): a fixed input and output format for the agent step, and writes stay in the fixed steps where possible.
- An open question can have `couldChangeApproachTo`. It means that the answer can change the approach, not only the guardrails.

### Changed

- `get_questions` returns ten questions instead of nine.
- The tool descriptions name the new approach and explain the new field.
- If `toolLoopInOneStep` is missing or `unknown`, it is assumed to be `no`. Every `workflow_with_llm_step` result then has one extra reason, one assumption and one open question.

### Compatibility

- Calls written for 0.1.0 still work, because the new field is optional. Without it, the approach is the same as in 0.1.0.
- With `toolLoopInOneStep: "no"`, the recommendation is the same as in 0.1.0.
- `pnpm test:compat` checks both over all 138,240 combinations of the 0.1.0 answers, with three example values for the daily volume.
- Code that reads the output and accepts only the four old approach names needs an update.

### Not changed

- Nothing in the rules, prompts or question wording changed after the 0.2.0 release.

### Plugin

- The Claude Code plugin (`.mcp.json`, plugin version) now starts `agent-fit-mcp@0.2.0`.
- The skill tells the user when the recommendation is the experimental `workflow_with_agent_step`.

## 0.1.0 (2026-12-19)

- First version on npm: nine questions, four approaches, guardrails, and a check that each risk answer has an exact quote from the task text.
