# Changelog

Versions of the npm package `agent-fit-mcp`. The rules in `packages/core` have the same version number and are bundled into it.

## 0.2.1 (2026-12-28)

`.mcp.json` still pins `agent-fit-mcp@0.2.0` in this release commit, so plugin users get G18 only after the pin is moved to 0.2.1 once it is on npm. The plugin version is separate and stays 0.2.1.

**Status:** neither change has been tested on a holdout. G18 was tried only on two dev cases (`evals/cases-guardrails-dev.json`) written and labelled by the same author as the rule, with labels no human has reviewed. The v0.2 holdout scores the approach, not guardrails, so it will not test G18 either. The guardrail report in the skill has only text tests: no build has been run and checked against it.

### Added

- Guardrail rule G18 (issue #6). A sender address, name or account number in the input can be faked. When one decides whose records are read, changed or returned, the result now says to verify it in code before any record is read: for email a DMARC pass (SPF or DKIM passed and aligned with the sender's domain), otherwise another check such as a signed token or a verified-contact match, or a person who confirms the identity. If it cannot be verified, no records are read and the task goes to a human queue. It adds one guardrail, one failure path and one metric, and no human approval.
- The skill reports the guardrails after a build (issue #7). Every item of `guardrails`, `humanApproval` and `failurePaths` is listed as done, partly done or not done, with the n8n node or the file and function that enforces it. A prompt instruction alone is partly done. An item with nothing enforcing it is never done. Metrics are not reported.

### How G18 is triggered

- No new profile field or question. The engine cannot see whether a claimed identity picks the records, so G18 fires on what the profile shows: `inputSource: untrusted` together with personal or financial data, in every approach, including plain workflows. Each of its lines starts with "If" or "Where", so it does not apply to builds where no claimed identity picks the records.
- It is broader than the case it is for. It also fires, for example, on a scraper that reads web pages with personal data.
- When `inputSource` or `sensitiveData` is unknown, G18 is provisional and listed in the open question, like the other risk rules.

### Compatibility

- The approach never changes (invariant C5). Approvals do not change.
- The claim in 0.2.0 that `toolLoopInOneStep: "no"` gives the same output as 0.1.0 now holds byte for byte only where G18 cannot fire: `inputSource` is `trusted` or `sensitiveData` is `none` (64,512 of the 138,240 profiles). Elsewhere the lists are the 0.1.0 lists plus G18's three lines, and the reasons, open questions and `notChecked` can differ. `pnpm test:compat` checks both.

## Plugin 0.2.2 (2026-12-28)

The plugin version is separate from the npm package. The server, rules, prompts and questions are unchanged.

### Changed

- `.mcp.json` now pins `agent-fit-mcp@0.2.1` (was 0.2.0), so plugin users get guardrail G18.
- The skill's guardrail report (issue #7) is now part of a released plugin version. It lists every guardrail, approval and failure path as done, partly done or not done after a build. It has only text tests.

## Plugin 0.2.1 (2026-12-28)

Skill text only. The plugin version is separate from the npm package. `.mcp.json` still pins `agent-fit-mcp@0.2.0`, and the server, rules, prompts and questions are unchanged. (The guardrail report from issue #7 was added to the skill after this entry and ships in plugin 0.2.2.)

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
