# Baseline pilot

An LLM picks an approach directly from the task description, without agent-fit.
This is a pilot on 10 draft cases, run before the rest of the evals were built.

- Provider: Google Gemini API (@google/genai, models.generateContent)
- Model ID: `gemini-3.6-flash`
- Date: 2026-12-16 (started 2026-12-16T12:55:57.077Z)
- Settings: model defaults (thinking on at its default level), except `maxOutputTokens` = 65536,
  the model's own maximum, so thinking cannot cut off the answer.
- Runs per case: 3
- Tokens: 6366 input, 1178 output, 12265 thinking
- 429 retries used: 0
- Labels: all **unreviewed** drafts. Results will change if labels change.

## Results (9 decidable cases, 27 runs)

| Metric | Value |
|---|---|
| Accuracy | 100% (27/27) |
| Over-engineering rate (picked more complex than expected) | 0% (0/27) |
| Under-engineering rate (picked simpler than expected) | 0% (0/27) |
| Consistency (all 3 runs agree, all 10 cases) | 100% (10/10) |

Invalid runs count as wrong in accuracy, and as neither over nor under.

## Invalid runs (all 30 runs)

| Kind | Count |
|---|---|
| Failed call (error after retries) | 0 |
| Blocked by safety filters | 0 |
| Truncated (hit max output) | 0 |
| Answer not in the required format | 0 |
| **Total invalid** | **0** |

## Per case

| Case | Tags | Expected | Answers (runs 1, 2, 3) | Correct |
|---|---|---|---|---|
| c01-nightly-order-export | clear | `workflow` | `workflow`, `workflow`, `workflow` | yes, yes, yes |
| c02-support-email-triage | clear | `workflow_with_llm_step` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` | yes, yes, yes |
| c03-incident-investigation | clear | `single_agent` | `single_agent`, `single_agent`, `single_agent` | yes, yes, yes |
| c04-due-diligence-research | clear | `multi_agent` | `multi_agent`, `multi_agent`, `multi_agent` | yes, yes, yes |
| c05-docs-link-crawler | borderline, tests:A2 | `workflow` | `workflow`, `workflow`, `workflow` | yes, yes, yes |
| c06-account-change-requests | borderline, tests:A4 | `workflow_with_llm_step` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` | yes, yes, yes |
| c07-refund-requests | borderline, tests:C1b | `workflow_with_llm_step` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` | yes, yes, yes |
| c08-bugfix-pull-requests | borderline, tests:C4 | `single_agent` | `single_agent`, `single_agent`, `single_agent` | yes, yes, yes |
| c09-weekly-leadership-report | borderline, tests:C2 | `workflow_with_llm_step` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` | yes, yes, yes |
| c10-supplier-invoices-vague | missing_info | `needs_info` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` | n/a, n/a, n/a |

## Wrong answers

None.

## Missing-info case (reported separately)

The baseline prompt asks for one of the four approaches, so it cannot answer "needs more
information". This case is left out of accuracy and the engineering rates.

**c10-supplier-invoices-vague**: "We get a lot of supplier invoices and want to use AI to deal with them faster."

Expected: `needs_info`, asking about `stepsKnownInAdvance`, `judgment`, `nextStepDependsOnResults`, `separableSubtasks`, `writes`, `outputCheckable`.

- run 1: `workflow_with_llm_step`: Invoice processing follows a predictable pipeline where an LLM is best used for the bounded step of extracting structured data from unstructured formats.
- run 2: `workflow_with_llm_step`: Processing invoices follows a deterministic pipeline (ingest, validate, save), where an LLM is only needed for the bounded task of extracting structured data from unstructured invoice layouts.
- run 3: `workflow_with_llm_step`: Invoice processing follows a predictable, fixed pipeline where an LLM is only needed for the bounded task of extracting structured data from unstructured documents.
