# agent-fit

[![CI](https://github.com/MychelGarzon/agent-fit/actions/workflows/ci.yml/badge.svg)](https://github.com/MychelGarzon/agent-fit/actions/workflows/ci.yml)

Pick the simplest AI agent approach that works for a task.

You describe a task and answer ten questions. agent-fit returns one of five approaches, simplest first, with the guardrails the task needs. If it does not know enough, it asks for what is missing instead of guessing.

There is no LLM inside agent-fit. It is a set of rules written as data. The same input always gives the same answer, and you can read every rule.

| Approach | When it fits |
|---|---|
| `workflow` | The steps are known and fixed. No LLM needed. |
| `workflow_with_llm_step` | The steps are fixed, and one step needs bounded judgment. |
| `workflow_with_agent_step` (experimental) | The steps are fixed, and one step needs a model that uses tools in a loop. |
| `single_agent` | The steps are not known in advance, and each next step depends on earlier results. |
| `multi_agent` | Subtasks must run separately and stay isolated. |

> **`workflow_with_agent_step` is experimental.** It is new in 0.2.0. It has been tried only on 12 development cases, written by the same author as the rules. Their labels are drafts by an LLM that no human has reviewed. It has not been tested on a holdout yet, so there is no evidence so far that agent-fit picks it at the right times. Check that answer yourself before you build on it. See "Experimental in 0.2.0" below.

## Try it in two minutes

You need Node 24.20.0 (see `.nvmrc`) and pnpm.

```
git clone https://github.com/MychelGarzon/agent-fit.git
cd agent-fit
pnpm install
pnpm build
node packages/mcp/scripts/try.ts
```

The demo calls the server with this task: "Can you build me an AI agent that keeps an eye on our website and texts me if it goes down? It happens every few weeks." You get:

```
approach: workflow
accepted:   writes = irreversible  (quote: "texts me if it goes down")
downgraded: sensitiveData (not_in_task_text)
provisional guardrail items: 6
open question: sensitiveData (assumed both)
```

The task asks for an "AI agent", but the steps are fixed and need no judgment, so the answer is a plain workflow. The demo also gives a made-up quote for `sensitiveData`. The server checks it against the task text, finds nothing, and rejects it. An unknown risk field is treated as the strictest case, so a guardrail is still added.

To use it inside Claude Code, see "Use it" below.

## How it works

The engine takes a task profile with ten fields:

- Structural fields, which choose the approach: `stepsKnownInAdvance`, `judgment`, `nextStepDependsOnResults`, `toolLoopInOneStep` (experimental), `separableSubtasks`.
- Risk fields, which add guardrails: `writes`, `sensitiveData`, `inputSource`, `outputCheckable`, `volumePerDay`.

Design rules:

- **Risk never changes the pick.** Writes, sensitive data, input source and checks add guardrails. They do not move the task up or down the ladder.
- **Unknown means strictest.** An unknown risk field is treated as the safest assumption. Only an unknown structural field can produce `needs_info`. There is one exception: an unknown `toolLoopInOneStep` never blocks. It is assumed to be `no`. If a `yes` would change the approach, the output says so and lists the question.
- **Rules are data.** There are four groups: INFO (what to ask), A (pick an approach), C (resolve conflicts) and G (guardrails). They live in `packages/core/src/rules.ts`.
- **No network, no model.** `packages/core` makes no network calls and uses no LLM.

## Experimental in 0.2.0

Version 0.2.0 adds the approach `workflow_with_agent_step` and the question that leads to it, `toolLoopInOneStep`. It is for tasks where the path is fixed, but one step must call tools, read the results and try again. An example is a nightly job that edits code and reruns the tests until they pass, then opens a draft pull request.

- **What has been done:** the rules and the questions were tried on 12 development cases with draft labels. They come from the same author as the rules, so they cannot show that it works.
- **What has not been done:** no human has checked those labels, and there is no holdout result. The holdout plan and its pass bar are in `evals/holdout-v0.2/`.
- **What may change:** the approach, the question and its wording may change or be removed after the holdout run.
- **How to avoid it:** answer `toolLoopInOneStep` with `no`. You then get the same recommendation as in 0.1.0. A test checks this over all 138,240 combinations of the 0.1.0 answers, with three example values for the daily volume. In this repository it now holds byte for byte only where rule G18 (new in 0.2.1) cannot fire (see "Added in 0.2.1" below). Elsewhere G18 adds its three lines.
- **If you leave the question out:** the approach is the same as in 0.1.0. Every `workflow_with_llm_step` result gets one extra reason, one assumption and one open question.

All changes are in `CHANGELOG.md`.

## Added in 0.2.1: two guardrail changes, not tested on a holdout

G18 is in npm package 0.2.1. The plugin still pins `agent-fit-mcp@0.2.0` until the pin is moved to 0.2.1 after publishing, so plugin users do not get G18 yet. The skill change ships with the plugin. Neither has been tested on a holdout.

- **Faked sender (rule G18, issue #6).** Some designs use the sender address of an email, or a name or account number in the input, to choose whose records they read. Anyone can fake that. G18 says to verify it in code before any record is read: a DMARC pass for email (SPF or DKIM passed and aligned with the sender's domain), otherwise another check such as a signed token or a verified-contact match, or a person who confirms the identity. If it cannot be verified, nothing is read and the task goes to a human. There is no new question. G18 fires whenever the input comes from outsiders and the task handles personal or financial data, in any approach, and each line starts with "If" or "Where", so it does not apply where no claimed identity picks the records. That is broader than needed. It was tried on two dev cases with unreviewed labels by the same author as the rule (`evals/cases-guardrails-dev.json`). That cannot show it is right.
- **Guardrail report (skill, issue #7).** After building from a recommendation, the skill lists every guardrail, human approval and failure path as done, partly done or not done, with the n8n node or the file and function that enforces it. A prompt instruction alone counts as partly done. Only text tests cover it.


## Use it

agent-fit ships as an MCP server over stdio, plus a skill that tells an assistant how to use it.

Requirements: Node 20 or later.

```bash
claude mcp add agent-fit -- npx -y agent-fit-mcp
```

### Install as a Claude Code plugin

```bash
claude plugin marketplace add MychelGarzon/agent-fit
claude plugin install agent-fit@agent-fit
```

The plugin starts the server with npx (pinned to `agent-fit-mcp@0.2.0`). Nothing leaves your machine. This README describes 0.2.0. Version 0.1.0 has nine questions and four approaches, without the experimental one.

### From source

Requirements: Node 24.20.0 (see `.nvmrc`) and pnpm.

```bash
pnpm install
pnpm build
claude mcp add --transport stdio agent-fit -- node /absolute/path/to/packages/mcp/dist/index.js
```

Setup details are in `docs/mcp-setup.md`. A local demo runs with `node packages/mcp/scripts/try.ts`.

The server has two read-only tools:

- `get_questions` returns the questionnaire: one entry per field, with the question, guidance and allowed values.
- `recommend_approach` takes the task text and a profile. It returns an approach or `needs_info`, with reasons, why not a simpler or a more complex approach, guardrails, human approval points, failure paths, metrics and open questions.

For the four risk fields, a value must come with evidence: an exact quote from the task text. The server checks that the quote is really there. This stops an assistant from inventing facts about your task.

The skill in `skills/agent-fit/SKILL.md` tells the assistant to fill fields only from your own words, ask you about anything missing, and show the recommendation before it builds anything. After the build, it reports each guardrail as done, partly done or not done, with what enforces it (see "Added in 0.2.1" above).

## Results

These results are for v0.1, with nine questions and four approaches. They say nothing about `workflow_with_agent_step`, which has no holdout result yet.

Three tests ran on a frozen holdout set. The model was `gemini-3.6-flash`, on 2026-12-17. Tests b and c ran each case 3 times.

- **a) Rules only:** a reference profile is given, the rules decide. Where the two labellers disagreed on a field, it is set to "unknown".
- **b) End to end:** an LLM fills the profile from the task text, then the rules decide.
- **c) Baseline:** an LLM picks the approach directly, with no rules.

The set has 15 cases: 10 forum posts and 5 real tasks. 12 are scored. 3 are contested (the two labellers chose different designs) and get no accuracy. The rules (tag v0.1) and the prompts were frozen and hashed before the run. This is a frozen run, not a pre-registered one. The task text of the real-task cases is private and not included in this repository.

| Metric (12 scored cases) | a) Rules only | b) End to end | c) Baseline |
|---|---|---|---|
| Right design | 8 of 12 cases (67%) | 36 of 36 runs (100%) | 28 of 36 runs (78%) |
| Decided (gave a design, not questions) | n/a | 33 of 36 runs (92%) | 36 of 36 runs (100%) |
| Over-engineering | 0 of 11 cases | 0 of 33 runs | 5 of 33 runs (15%) |
| Under-engineering | 0 of 11 cases | 0 of 33 runs | 0 of 33 runs |
| Same answer in all 3 runs | deterministic | 12 of 12 cases | 11 of 12 cases |
| Invalid runs | 0 | 0 of 36 | 0 of 36 |

Over- and under-engineering are counted only where the expected answer is a design: 11 of the 12 scored cases. One case expects `needs_info`. Test b answered it with questions in all 3 runs. The baseline cannot answer `needs_info`.

Test a scored lower than b because of how its input is built. It gets only the fields both labellers agreed on. On four cases (h04 to h07) a field that picks the approach was contested, so the rules correctly asked a question. This is not a rules fault, and it does not mean a is worse than b.

Per-case results, the unsafe-fill analysis and the contested cases are in `evals/holdout/RESULTS.md`.

### Development set (used to design the rules)

An earlier run used 10 cases that I also used to design the rules. It showed that test b asked questions too often. I then changed the rules (commit 566dbd8: risk fields no longer block the approach). The table shows the stored run with the old rules and the same stored profiles replayed with the new rules.

| Test b, decidable cases, 21 runs | Old rules (stored run) | New rules (replay) |
|---|---|---|
| Right design | 38% (8/21) | 81% (17/21) |
| Asked questions when it should have decided | 57% (12/21) | 14% (3/21) |
| Over-engineering | 5% (1/21) | 5% (1/21) |

The replay was made after I saw the first result. It needed no new model calls. These cases can no longer test the change fairly, so the holdout run above is the real test of it.

### Limits

- The sample is small: 12 scored cases, 11 with a design as the expected answer. One case is about 8 points. The 3 runs per case are near-copies, so the real sample is smaller than 36.
- The labels come from two LLMs (Claude and Gemini). No human has checked them.
- The profile-filler in test b and one labeller are the same model family, so b may agree with the labels more than a person would.
- Claude wrote the rules, so the rules are not independent of the design choices.
- One model, one day, no confidence intervals.
- Test b filled a risk field with a different value than the reference in 8 of 99 answers. In 7 the model was stricter. In 1 it was looser, and one guardrail (G5) went missing.

## What did not work

I tested whether giving an LLM the guardrail rules as a tool produces better guardrail designs than the LLM alone. The plan, thresholds and files were frozen and hashed before any run.

The rule: the tool-assisted model counts as better only if it covers at least 10 percentage points more critical controls than the long baseline, and re-grading a sample of designs gives the same grades at least 80% of the time.

| System | Critical controls present | Mean words |
|---|---|---|
| Tool text only, v0.1 | 7 of 158 (4.4%) | 402 |
| Tool text only, v0.2 | 18 of 159 (11.3%) | 677 |
| LLM, short answer (250 words) | 46 of 162 (28.4%) | 236 |
| LLM, long answer (700 words) | 64 of 163 (39.3%) | 529 |
| LLM with the tool | 76 of 165 (46.1%) | 575 |

In this table, "v0.2" is the second version of the guardrail rules, which is already in npm 0.1.0. It is not release 0.2.0.

Result: the tool-assisted model was 6.8 points above the long baseline. The rule needed 10. Re-grading gave the same grade 96.8% of the time (60 of 62). **The reading fixed in advance was not met.** At this sample size no difference was detected. The tool-assisted model also wrote about 9% more words, and the amount per 100 words was nearly the same (0.32 against 0.30). The test is exploratory because the checklists were seen before grading.

Full tables, deviations from the plan and raw files are in `evals/guardrails-assisted-run/RESULTS.md`.

## Roadmap

- **v0.2 holdout.** Next is a frozen run on new forum posts with human labels. The plan is to publish the result in this repository.
- **Code Mode idea (not built, not in 0.2.0).** When a single agent has a very large tool set, the answer may be to expose the tools through one search tool and one execute tool, as Cloudflare's Code Mode does ([post](https://blog.cloudflare.com/code-mode-mcp/)). Cloudflare reports 1.17 million tokens down to about 1,000 for more than 2,500 endpoints. It would need a new profile field (a rough tool count) and new rules.
- **Rule changes come after the v0.1 holdout run.** The 0.2.0 rules are released as experimental before their own frozen run. The v0.1 results stay as they are.
- **Code Mode has a cost.** The model writes code, so it needs a sandbox. That does not fit the "no LLM in the core" promise. It would be advice in the output, never part of the engine.

Found a task where agent-fit gives the wrong answer? Open an issue with the Wrong answer template. Real failures become the next test cases.

## Repository

| Path | Contents |
|---|---|
| `packages/core` | Rules engine, questionnaire and schema |
| `packages/mcp` | MCP server over stdio |
| `skills/agent-fit` | Skill wrapper |
| `evals` | Evaluation code, cases, checklists and results |
| `docs` | MCP setup and design notes |

`evals/real/` holds private task cases and is not included. Tests that need it are skipped.

Run the tests with `pnpm test`. To run the evals, copy `.env.example` to `.env` and add your key.

## Licence

MIT. See `LICENSE`.
