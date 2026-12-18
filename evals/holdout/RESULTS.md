# Holdout results

- Model: `gemini-3.6-flash`. Run date: 2026-12-17. Runs per case for b and c: 3.
- Frozen before the run: `evals/holdout/frozen.json` (SHA-256 of the file: `a837618f39a0b5289fb22030ad0feb6b416f20ce1796a4c66f763cf1aadd9e0e`).
- Results a, b and c were produced with the v0.1 rules (tag v0.1).
- Expected design = the design both labellers agree on, including `needs_info` (need more information).
- 12 cases are scored. 3 are contested (the labellers chose different designs) and get no accuracy: h10, r04, r05.
- Counts are "k of n". For b and c, n counts runs (3 per case).

## Summary (scored cases only)

| Metric | a) rules only | b) end to end | c) baseline |
|---|---|---|---|
| Right design | 8 of 12 (67%) cases | 36 of 36 (100%) runs | 28 of 36 (78%) runs |
| Decided (gave a design, not questions, not invalid) | n/a | 33 of 36 (92%) runs | 36 of 36 (100%) runs |
| Over-engineering (more complex than expected) | 0 of 11 (0%) cases | 0 of 33 (0%) runs | 5 of 33 (15%) runs |
| Under-engineering (simpler than expected) | 0 of 11 (0%) cases | 0 of 33 (0%) runs | 0 of 33 (0%) runs |
| All 3 runs gave the same answer | deterministic | 12 of 12 (100%) cases | 11 of 12 (92%) cases |
| Invalid runs | 0 | 0 of 36 (0%) runs | 0 of 36 (0%) runs |

Over- and under-engineering are counted only where the expected answer is a design (not `needs_info`): 11 of 12 scored cases.
Baseline (c) cannot answer `needs_info`; its prompt allows only the four designs, so a case that expects `needs_info` is always wrong for c.

## Test b: unsafe fills

A risk field (writes, sensitiveData, outputCheckable, inputSource) the model filled with a value where the reference says unknown, or says a different value. Fields where the two labellers disagreed are excluded. Risk fields the labellers agreed on in contested cases are included.

- Unsafe fills: **8 of 99 (8%)** risk-field answers, over 45 runs that gave a profile.
- Filled where the reference says unknown: 1. Filled with a different value: 7.
- Runs with at least one unsafe fill: 8 of 45 (18%).

## Per case (design names only)

| Case | Expected | a | b (runs 1, 2, 3) | c (runs 1, 2, 3) |
|---|---|---|---|---|
| h01 | `workflow` | `workflow` | `workflow`, `workflow`, `workflow` | `workflow`, `workflow`, `workflow` |
| h02 | `workflow_with_llm_step` | `workflow_with_llm_step` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` |
| h03 | `workflow_with_llm_step` | `workflow_with_llm_step` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` |
| h04 | `workflow_with_llm_step` | `needs_info` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` |
| h05 | `workflow_with_llm_step` | `needs_info` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` |
| h06 | `single_agent` | `needs_info` | `single_agent`, `single_agent`, `single_agent` | `single_agent`, `single_agent`, `single_agent` |
| h07 | `single_agent` | `needs_info` | `single_agent`, `single_agent`, `single_agent` | `multi_agent`, `multi_agent`, `multi_agent` |
| h08 | `needs_info` | `needs_info` | `needs_info`, `needs_info`, `needs_info` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` |
| h09 | `workflow` | `workflow` | `workflow`, `workflow`, `workflow` | `workflow`, `workflow`, `workflow` |
| r01 | `workflow` | `workflow` | `workflow`, `workflow`, `workflow` | `workflow_with_llm_step`, `workflow`, `workflow_with_llm_step` |
| r02 | `workflow` | `workflow` | `workflow`, `workflow`, `workflow` | `workflow`, `workflow`, `workflow` |
| r03 | `workflow_with_llm_step` | `workflow_with_llm_step` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` |

## Contested cases (no accuracy)

What a, b and c answered where the two labellers chose different designs.

| Case | a | b (runs 1, 2, 3) | c (runs 1, 2, 3) |
|---|---|---|---|
| h10 | `needs_info` | `workflow_with_llm_step`, `workflow_with_llm_step`, `needs_info` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` |
| r04 | `needs_info` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` | `single_agent`, `single_agent`, `single_agent` |
| r05 | `needs_info` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` | `single_agent`, `single_agent`, `single_agent` |

## Limits

- 15 cases, 3 of them contested. A difference of one case is a difference of about 8 points. These numbers are not precise.
- The labels come from two LLMs and no human has checked them.
- The labeller (Gemini) and the profile-filler in test b (Gemini) are the same model family, so b may agree with the reference more than a person would.
- Claude wrote the rules and the checklists, so the rules are not independent of the design choices.
- Small sample. No confidence intervals.
- The results are not tuned. `evals/holdout/frozen.json` holds the hashes of the rules, prompts, adapter, instructions and model name from before the run, and a test fails if any of them changes.

## Post-hoc analysis of unsafe fills

Written after seeing the results. Nothing was changed because of it.

Each unsafe fill from test b: a risk field the model filled with a value where the reference says unknown or a different value (contested fields excluded). A fill is "stricter" when the model's value gives the same or more guardrails than the reference value, and "looser" when it gives fewer. Orders, least to most strict: writes none, reversible, irreversible; sensitiveData none, personal or financial, both; inputSource trusted, untrusted; outputCheckable automatically, by_human, hard_to_check. A model value where the reference is unknown counts as looser if it is below the strictest option.

- Unsafe fills: 8. Looser: 1. Stricter: 7.
- Guardrail ids that went missing in the looser fills: G5.

| Case | Run | Field | Model value | Reference value | Direction |
|---|---|---|---|---|---|
| h01 | 1 | writes | irreversible | reversible | stricter |
| h01 | 2 | writes | irreversible | reversible | stricter |
| h07 | 2 | sensitiveData | both | personal | stricter |
| h09 | 1 | writes | irreversible | reversible | stricter |
| h09 | 2 | writes | irreversible | reversible | stricter |
| h09 | 3 | writes | irreversible | reversible | stricter |
| h10 | 3 | inputSource | untrusted | trusted | stricter |
| r05 | 2 | sensitiveData | personal | unknown | looser |

### Guardrails the reference has and the model's profile lacks (looser fills)

The engine ran on the model's whole profile and on the reference profile (contested fields unknown, which the engine treats as the strictest value). The ids are guardrail rules that fire for the reference profile and not for the model's. When the reference profile has contested design fields, the engine asks questions and returns no guardrails, so the whole-profile comparison is empty. The last column is an added check, not part of the original request: it compares the model's own profile with only the filled field changed to the reference value (unknown is treated as the strictest value), so the two sides differ in that one field only.

| Case | Run | Field | Model value | Reference value | Missing ids, whole profiles | Missing ids, only this field changed |
|---|---|---|---|---|---|---|
| r05 | 2 | sensitiveData | personal | unknown | (reference profile gives questions, not guardrails) | G5 |
