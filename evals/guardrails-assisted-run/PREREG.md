# Pre-registration: tool-assisted guardrail run (exploratory)

Written and frozen before any model call of this run.

## Question

If Gemini gets the agent-fit v0.2 output (approach, guardrails and the other notes the tool returns) before it writes a design, does it cover more critical controls than the plain baseline_700?

## Status: exploratory

The 15 holdout checklists were already seen before this run (they were used in the guardrails holdout run, and the v0.2 rules were written after reading its themes). The result cannot prove anything. It can only show a direction.

## Setup (fixed)

- Systems compared: `llm_with_tool` (new) against `baseline_700` (existing grades, not regraded).
- Cases and runs: the 41 case and run pairs in `evals/guardrails-holdout-run/graded-set.json` (pairs where tool_v02 gave a design). Same pairs for both systems.
- Input to `llm_with_tool`: the task text of the case plus the stored tool_v02 text for that same case and run (reused, the tool is not called again). Prompt: `evals/src/design-with-tool-prompt.ts`. Cap: at most 700 words, as in baseline_700. Temperature 0, as in baseline_700.
- Model: the model in `.env` (`GEMINI_MODEL`), checked against `frozen.json`. Pacing: `GEMINI_DELAY_MS` from `.env`. Nothing about the model setting is changed.
- Grading: the existing grader (`evals/src/grader-prompt.ts`), the existing checklists (`evals/guardrail-checklists-holdout.json`), one call per design and control, blind ids. Every control (critical and advisory) is graded.
- Critical present rate = critical controls graded present, divided by critical controls graded present, partial or absent (the same n as in the earlier RESULTS.md). `not_applicable` and `invalid` leave the score.
- baseline_700 numbers: the existing grades in `evals/guardrails-holdout-run/grades.json` for the same 41 pairs: 64 of 163 critical present (39.3 percent).
- Grader sanity check: the same as in the earlier run (empty design for every control of all 15 cases must be absent or not_applicable; 10 controls picked with seed 1217, graded on their own test sentence, must be present). If it fails, the run stops.

## Main reading (fixed before any model call)

`llm_with_tool` beats `baseline_700` only if BOTH hold:

1. its critical present rate is at least 10 percentage points higher than the critical present rate of baseline_700 (so at least 49.3 percent if baseline_700 stays at 39.3 percent), AND
2. the grader stability check shows at least 80 percent identical grades.

If either fails, the reading is "not met". No other reading replaces this one. Everything else in RESULTS.md is descriptive.

## Stability check

Regrade 10 baseline_700 designs with the same grader, the same checklists and the same settings, and compare each new grade with the old one (grade label only; `invalid` counts as different). All controls of the case are regraded (critical and advisory), 62 grades in total. Percent identical = identical grades divided by 62. The 10 designs are picked from the 41 pairs with a fixed seed: `seededShuffle(pairs sorted as in graded-set.json, seed 20261218)`, first 10, using the `seededShuffle` in `evals/src/guardrails-holdout-run.ts`. The baseline_700 design of each pair is used:

| Pair | Old blind id | Controls |
|---|---|---|
| r05:1 | 4d8d124eac | 6 |
| r01:3 | 821f483bb0 | 6 |
| h01:3 | 5edbf37ff5 | 7 |
| r04:2 | 895613963b | 8 |
| h10:1 | 67c2c73d2f | 5 |
| r03:1 | 7dffa6ffcb | 5 |
| h09:3 | 50fd950654 | 6 |
| r04:3 | 302849ea3a | 8 |
| h02:2 | 77b6bf0aba | 6 |
| r03:3 | a736ed1310 | 5 |

## Planned calls

41 design calls, about 250 grading calls (one per control of the 41 designs), 102 sanity calls (92 empty, 10 positive), 62 stability regrades. About 455 calls, plus retries.

## Rules for the run

- Nothing frozen changes after the freeze commit. If something forces a change, the run stops and is reported.
- If a call fails or a number looks wrong, the run stops and is reported. It is not fixed quietly and rerun.
