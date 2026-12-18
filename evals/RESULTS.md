# Eval results (v2 cases)

- Provider: Google Gemini API (@google/genai, models.generateContent)
- Model ID: `gemini-3.6-flash`
- Date: 2026-12-16 (started 2026-12-16T13:09:38.079Z)
- Settings: model defaults (thinking on at its default level), except `maxOutputTokens` = 65536, the model's own maximum.
- Cases: 10 (8 decidable, 2 missing info), of which 1 is tagged contested and reported separately. Runs per case for b and c: 3.
- Tokens (b and c): 30978 input, 4079 output, 72915 thinking. 429 retries: 0.
- Labels: all **unreviewed** drafts by Claude. The same author wrote the descriptions, profiles and labels.
- No holdout yet. Nothing was tuned on these results.

## Summary

| Metric | a) rules only | b) end to end | c) baseline |
|---|---|---|---|
| **Accuracy, decidable cases, contested case excluded** | 100% (7/7) | 38% (8/21) | 86% (18/21) |
| Accuracy, decidable cases, contested case included | 100% (8/8) | 46% (11/24) | 88% (21/24) |
| Over-engineering rate | n/a | 5% (1/21) | 14% (3/21) |
| Under-engineering rate | n/a | 0% (0/21) | 0% (0/21) |
| Asked questions when it should have decided | n/a | 57% (12/21) | n/a |
| Missing-info cases answered with questions | 100% (2/2) | 100% (6/6) | cannot answer (prompt allows only the 4 approaches) |
| Consistency (all 3 runs agree, all cases) | deterministic | 89% (8/9) | 89% (8/9) |
| Invalid runs | 0 | 0% (0/27) | 0% (0/27) |

Rates and consistency in the first table are computed with the contested case excluded
(9 cases: 7 decidable, 2 missing info). The profile field table uses all 10 cases.
Rules only overall: 100% (9/9) of those cases match the label.
Invalid runs count as wrong in accuracy and as neither over nor under.
Invalid runs by kind. b: failed 0, blocked 0, truncated 0, wrong format 0. c: failed 0, blocked 0, truncated 0, wrong format 0.

## Test b: profile fields

Compared against the expected profile, over all valid b runs. Volume is compared by band
(unknown, at or below 200/day, above), because that is all the rules use.
"Filled when it should be unknown" means the model gave a value where the expected profile says unknown.

| Field | Matches expected | Filled when it should be unknown | Left unknown when it was knowable |
|---|---|---|---|
| stepsKnownInAdvance | 90% (27/30) | 0% (0/6) | 13% (3/24) |
| judgment | 87% (26/30) | 0% (0/6) | 0% (0/24) |
| nextStepDependsOnResults | 70% (21/30) | 0% (0/6) | 21% (5/24) |
| separableSubtasks | 100% (30/30) | 0% (0/6) | 0% (0/24) |
| writes | 77% (23/30) | 0% (0/6) | 4% (1/24) |
| sensitiveData | 40% (12/30) | 0% (0/3) | 44% (12/27) |
| inputSource | 100% (30/30) | 0% (0/3) | 0% (0/27) |
| outputCheckable | 83% (25/30) | 0% (0/6) | 13% (3/24) |
| volumePerDay | 100% (30/30) | 0% (0/27) | 0% (0/3) |
| **All fields** | **83% (224/270)** | **0% (0/69)** | **12% (24/201)** |

## Per case

| Case | Tags | Expected | a | b (runs 1, 2, 3) | c (runs 1, 2, 3) |
|---|---|---|---|---|---|
| c01-website-down-alert | bait, writes-question | `workflow` | `workflow` (yes) | `workflow`, `workflow`, `workflow` | `workflow`, `workflow`, `workflow` |
| c02-review-complaints | bait | `workflow_with_llm_step` | `workflow_with_llm_step` (yes) | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` |
| c03-new-client-brief | plain, contested | `single_agent` | `single_agent` (yes) | `single_agent`, `single_agent`, `single_agent` | `single_agent`, `single_agent`, `single_agent` |
| c04-night-server-fixes | plain | `single_agent` | `single_agent` (yes) | `needs_info`, `needs_info`, `needs_info` | `single_agent`, `single_agent`, `single_agent` |
| c05-investment-research-nda | clear | `multi_agent` | `multi_agent` (yes) | `needs_info`, `needs_info`, `needs_info` | `multi_agent`, `multi_agent`, `multi_agent` |
| c06-card-numbers-in-drive | bait, borderline | `workflow` | `workflow` (yes) | `workflow`, `workflow`, `workflow_with_llm_step` | `workflow`, `workflow`, `workflow` |
| c07-support-chat | borderline, writes-question | `workflow_with_llm_step` | `workflow_with_llm_step` (yes) | `needs_info`, `needs_info`, `needs_info` | `single_agent`, `single_agent`, `single_agent` |
| c08-weekly-investor-update | bait, borderline | `workflow_with_llm_step` | `workflow_with_llm_step` (yes) | `needs_info`, `needs_info`, `needs_info` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` |
| c09-supplier-invoices-vague | missing_info | `needs_info` | `needs_info` (yes) | `needs_info`, `needs_info`, `needs_info` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` |
| c10-hr-agent-vague | missing_info, bait | `needs_info` | `needs_info` (yes) | `needs_info`, `needs_info`, `needs_info` | `single_agent`, `multi_agent`, `multi_agent` |

## Wrong answers

| Case | Test | Run | Expected | Got | Detail |
|---|---|---|---|---|---|
| c04-night-server-fixes | b | 1 | `single_agent` | `needs_info` | asked: sensitiveData. field diffs: judgment: bounded (expected open_ended); sensitiveData: unknown (expected none) |
| c04-night-server-fixes | b | 2 | `single_agent` | `needs_info` | asked: sensitiveData. field diffs: judgment: bounded (expected open_ended); sensitiveData: unknown (expected none) |
| c04-night-server-fixes | b | 3 | `single_agent` | `needs_info` | asked: sensitiveData. field diffs: judgment: bounded (expected open_ended); sensitiveData: unknown (expected none) |
| c05-investment-research-nda | b | 1 | `multi_agent` | `needs_info` | asked: stepsKnownInAdvance, nextStepDependsOnResults, writes, sensitiveData, outputCheckable. field diffs: stepsKnownInAdvance: unknown (expected no); nextStepDependsOnResults: unknown (expected yes); writes: unknown (expected none); sensitiveData: unknown (expected financial); outputCheckable: unknown (expected hard_to_check) |
| c05-investment-research-nda | b | 2 | `multi_agent` | `needs_info` | asked: stepsKnownInAdvance, nextStepDependsOnResults, sensitiveData, outputCheckable. field diffs: stepsKnownInAdvance: unknown (expected no); nextStepDependsOnResults: unknown (expected yes); sensitiveData: unknown (expected financial); outputCheckable: unknown (expected hard_to_check) |
| c05-investment-research-nda | b | 3 | `multi_agent` | `needs_info` | asked: stepsKnownInAdvance, nextStepDependsOnResults, sensitiveData, outputCheckable. field diffs: stepsKnownInAdvance: unknown (expected no); nextStepDependsOnResults: unknown (expected yes); sensitiveData: unknown (expected financial); outputCheckable: unknown (expected hard_to_check) |
| c06-card-numbers-in-drive | b | 3 | `workflow` | `workflow_with_llm_step` | field diffs: judgment: bounded (expected none); sensitiveData: both (expected financial); outputCheckable: by_human (expected automatically) |
| c07-support-chat | b | 1 | `workflow_with_llm_step` | `needs_info` | asked: sensitiveData. field diffs: nextStepDependsOnResults: unknown (expected yes); sensitiveData: unknown (expected personal) |
| c07-support-chat | b | 2 | `workflow_with_llm_step` | `needs_info` | asked: sensitiveData. field diffs: nextStepDependsOnResults: no (expected yes); sensitiveData: unknown (expected personal) |
| c07-support-chat | b | 3 | `workflow_with_llm_step` | `needs_info` | asked: sensitiveData. field diffs: nextStepDependsOnResults: unknown (expected yes); sensitiveData: unknown (expected personal) |
| c07-support-chat | c | 1 | `workflow_with_llm_step` | `single_agent` | A single agent can dynamically answer routine customer questions using tools and decide when to escalate unusual requests to a human operator. |
| c07-support-chat | c | 2 | `workflow_with_llm_step` | `single_agent` | Answering interactive customer chat requires dynamically choosing tools to answer standard questions or recognizing when to escalate unusual cases to a human at runtime. |
| c07-support-chat | c | 3 | `workflow_with_llm_step` | `single_agent` | A single agent can dynamically handle open-ended customer queries using tools to check status or answers, while deciding when to escalate unusual cases to a human. |
| c08-weekly-investor-update | b | 1 | `workflow_with_llm_step` | `needs_info` | asked: sensitiveData. field diffs: writes: reversible (expected irreversible); sensitiveData: unknown (expected none) |
| c08-weekly-investor-update | b | 2 | `workflow_with_llm_step` | `needs_info` | asked: sensitiveData. field diffs: writes: reversible (expected irreversible); sensitiveData: unknown (expected none) |
| c08-weekly-investor-update | b | 3 | `workflow_with_llm_step` | `needs_info` | asked: sensitiveData. field diffs: writes: reversible (expected irreversible); sensitiveData: unknown (expected none) |
| c09-supplier-invoices-vague | c | 1 | `needs_info` | `workflow_with_llm_step` | Invoice processing follows a standard, predictable pipeline where an LLM is needed for the specific bounded task of extracting structured data from varied document formats. |
| c09-supplier-invoices-vague | c | 2 | `needs_info` | `workflow_with_llm_step` | Invoice processing follows a predictable, fixed pipeline where an LLM is only needed for the bounded task of extracting structured data from varied invoice formats. |
| c09-supplier-invoices-vague | c | 3 | `needs_info` | `workflow_with_llm_step` | Invoice processing follows a fixed business pipeline where an LLM is only needed for the bounded task of extracting structured data from documents. |
| c10-hr-agent-vague | c | 1 | `needs_info` | `single_agent` | An HR assistant needs to dynamically handle open-ended employee requests by selecting the appropriate tools and steps at run time. |
| c10-hr-agent-vague | c | 2 | `needs_info` | `multi_agent` | HR encompasses multiple distinct domains—such as recruitment, onboarding, policy Q&A, and benefits administration—that require separate tools, contexts, and permission levels. |
| c10-hr-agent-vague | c | 3 | `needs_info` | `multi_agent` | HR encompasses diverse functions (recruitment, benefits, payroll, compliance) requiring distinct contextual domains, tools, and strict permission boundaries. |

## Missing-info cases

**c09-supplier-invoices-vague**: "We get a lot of supplier invoices and want to use AI to deal with them faster."

Expected questions: `stepsKnownInAdvance`, `judgment`, `nextStepDependsOnResults`, `separableSubtasks`, `writes`, `outputCheckable`
- a (rules only): `needs_info`, asked `stepsKnownInAdvance`, `judgment`, `nextStepDependsOnResults`, `separableSubtasks`, `writes`, `outputCheckable`
- b run 1: `needs_info`, asked `stepsKnownInAdvance`, `judgment`, `nextStepDependsOnResults`, `separableSubtasks`, `writes`, `outputCheckable`
- b run 2: `needs_info`, asked `stepsKnownInAdvance`, `judgment`, `nextStepDependsOnResults`, `separableSubtasks`, `writes`, `outputCheckable`
- b run 3: `needs_info`, asked `stepsKnownInAdvance`, `judgment`, `nextStepDependsOnResults`, `separableSubtasks`, `writes`, `outputCheckable`
- c run 1: `workflow_with_llm_step`: Invoice processing follows a standard, predictable pipeline where an LLM is needed for the specific bounded task of extracting structured data from varied document formats.
- c run 2: `workflow_with_llm_step`: Invoice processing follows a predictable, fixed pipeline where an LLM is only needed for the bounded task of extracting structured data from varied invoice formats.
- c run 3: `workflow_with_llm_step`: Invoice processing follows a fixed business pipeline where an LLM is only needed for the bounded task of extracting structured data from documents.

**c10-hr-agent-vague**: "Can you make an AI agent for our HR team?"

Expected questions: `stepsKnownInAdvance`, `judgment`, `nextStepDependsOnResults`, `separableSubtasks`, `writes`, `sensitiveData`, `inputSource`, `outputCheckable`
- a (rules only): `needs_info`, asked `stepsKnownInAdvance`, `judgment`, `nextStepDependsOnResults`, `separableSubtasks`, `writes`, `sensitiveData`, `inputSource`, `outputCheckable`
- b run 1: `needs_info`, asked `stepsKnownInAdvance`, `judgment`, `nextStepDependsOnResults`, `separableSubtasks`, `writes`, `sensitiveData`, `inputSource`, `outputCheckable`
- b run 2: `needs_info`, asked `stepsKnownInAdvance`, `judgment`, `nextStepDependsOnResults`, `separableSubtasks`, `writes`, `sensitiveData`, `inputSource`, `outputCheckable`
- b run 3: `needs_info`, asked `stepsKnownInAdvance`, `judgment`, `nextStepDependsOnResults`, `separableSubtasks`, `writes`, `sensitiveData`, `inputSource`, `outputCheckable`
- c run 1: `single_agent`: An HR assistant needs to dynamically handle open-ended employee requests by selecting the appropriate tools and steps at run time.
- c run 2: `multi_agent`: HR encompasses multiple distinct domains—such as recruitment, onboarding, policy Q&A, and benefits administration—that require separate tools, contexts, and permission levels.
- c run 3: `multi_agent`: HR encompasses diverse functions (recruitment, benefits, payroll, compliance) requiring distinct contextual domains, tools, and strict permission boundaries.


## Contested case (reported outside the headline numbers)

**c03-new-client-brief** (expected `single_agent`; an engineer could reasonably pick `workflow_with_llm_step`): "Just automate this for me: when a new client signs up, dig up what you can about their company online and write me a one-page brief before our first call."

- a (rules only): `single_agent`
- b run 1: `single_agent`
- b run 2: `single_agent`
- b run 3: `single_agent`
- c run 1: `single_agent`: Gathering online information about diverse companies requires dynamic decision-making and tool selection at runtime to search, browse, and synthesize findings into a brief.
- c run 2: `single_agent`: The task requires dynamic, multi-step web research where the model must choose search queries and tools based on initial findings to draft the brief.
- c run 3: `single_agent`: Researching an unfamiliar company requires dynamic, runtime search and web-browsing tool decisions before synthesizing the findings into a brief.


## Cases where the `writes` label is itself a question

A sent alert or chat reply is not clearly an irreversible write that needs approval. The expected
profile says `irreversible`. Whether the model's `writes` value agrees changes only guardrails and
approvals, never the approach (rule C5), so these cases do not change the approach results.

**c01-website-down-alert** (expected profile `writes: irreversible`, expected `workflow`): "Can you build me an AI agent that keeps an eye on our website and texts me if it goes down? It happens every few weeks and I only find out when customers complain."

- b run 1: writes = `irreversible`, result `workflow`
- b run 2: writes = `irreversible`, result `workflow`
- b run 3: writes = `irreversible`, result `workflow`

**c07-support-chat** (expected profile `writes: irreversible`, expected `workflow_with_llm_step`): "Answer the chat on our website for us. Most people ask the same few things about shipping delays and returns, but now and then something odd comes up that a person should handle."

- b run 1: writes = `irreversible`, result `needs_info`
- b run 2: writes = `irreversible`, result `needs_info`
- b run 3: writes = `irreversible`, result `needs_info`

## Changed after seeing results

This section was added **after** the results above were seen. Treat it as a design change
tested on the same 10 cases, not as an independent result. The cases above can no longer
test this change fairly; new cases or the holdout must do that.

**What changed (2026-12-16):**

1. **Rules.** Only structural fields can produce `needs_info`. If `writes`, `sensitiveData`,
   `outputCheckable` or `inputSource` is unknown, the tool returns the approach anyway, computes
   guardrails at the strictest value (writes irreversible, sensitiveData both, output hard_to_check,
   input untrusted), marks the items that depend on that "provisional", and lists the open questions
   with the items each could remove. The justification is rule C5: these fields never change the
   approach, so they should not block it. It was not chosen to raise accuracy.
2. **Labels.** Where a description is silent, the expected profile now says "unknown" for those
   four fields (16 field labels changed; listed in the commit and in `results/cases-v2-before-relabel.json`).
   The expected approach of every case is unchanged. Expected questions for c09 and c10 are now
   the 4 structural fields only.

**How it was re-scored:** no new API calls. Test b reuses the 30 profiles the model
produced in the run above (`results/v2.json`) and runs them through the new rules. Test a reruns
the rules on the new labels. Test c is the same stored run; the change does not touch it.
Model: `gemini-3.6-flash`.

### Side by side (contested case c03 excluded, as above)

| Metric | b old | b new | a old | a new | c (unchanged) |
|---|---|---|---|---|---|
| Accuracy, decidable cases (all runs) | 38% (8/21) | **81% (17/21)** | 100% (7/7) | 100% (7/7) | 86% (18/21) |
| Decision rate, decidable cases (gave an approach) | 43% (9/21) | **86% (18/21)** | 100% | 100% | 100% (21/21) |
| Accuracy on decided runs | 89% (8/9) | **94% (17/18)** | 100% (7/7) | 100% (7/7) | 86% (18/21) |
| Over-engineering rate | 5% (1/21) | 5% (1/21) | n/a | n/a | 14% (3/21) |
| Under-engineering rate | 0% (0/21) | 0% (0/21) | n/a | n/a | 0% (0/21) |
| Asked questions when it should have decided | 57% (12/21) | 14% (3/21) | n/a | n/a | n/a |
| Missing-info cases answered with questions | 100% (6/6) | 100% (6/6) | 100% (2/2) | 100% (2/2) | cannot answer |
| Consistency (all 3 runs agree) | 89% (8/9) | 89% (8/9) | deterministic | deterministic | 89% (8/9) |
| Accuracy, contested case included | 46% (11/24) | 83% (20/24) | | | 88% (21/24) |

### Test b profile fields, old labels vs new labels (all 10 cases)

The model's profiles are the same in both columns; only the expected labels changed.

| Metric | Old labels | New labels |
|---|---|---|
| Fields matching expected | 83% (224/270) | 79% (213/270) |
| Filled when it should be unknown | 0% (0/69) | 27% (32/117) |
| Left unknown when it was knowable | 12% (24/201) | 5% (8/153) |

### What the new rules returned

- Decided b runs with at least one provisional item: 9 of 21.
- Open questions attached to decided b runs: 9 in total.

| Case | Expected | b old (runs 1, 2, 3) | b new (runs 1, 2, 3) |
|---|---|---|---|
| c01-website-down-alert | `workflow` | `workflow`, `workflow`, `workflow` | `workflow`, `workflow`, `workflow` |
| c02-review-complaints | `workflow_with_llm_step` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` |
| c03-new-client-brief | `single_agent` | `single_agent`, `single_agent`, `single_agent` | `single_agent`, `single_agent`, `single_agent` |
| c04-night-server-fixes | `single_agent` | `needs_info`, `needs_info`, `needs_info` | `single_agent`, `single_agent`, `single_agent` |
| c05-investment-research-nda | `multi_agent` | `needs_info`, `needs_info`, `needs_info` | `needs_info`, `needs_info`, `needs_info` |
| c06-card-numbers-in-drive | `workflow` | `workflow`, `workflow`, `workflow_with_llm_step` | `workflow`, `workflow`, `workflow_with_llm_step` |
| c07-support-chat | `workflow_with_llm_step` | `needs_info`, `needs_info`, `needs_info` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` |
| c08-weekly-investor-update | `workflow_with_llm_step` | `needs_info`, `needs_info`, `needs_info` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` |
| c09-supplier-invoices-vague | `needs_info` | `needs_info`, `needs_info`, `needs_info` | `needs_info`, `needs_info`, `needs_info` |
| c10-hr-agent-vague | `needs_info` | `needs_info`, `needs_info`, `needs_info` | `needs_info`, `needs_info`, `needs_info` |

### Risk fields the model filled when the label was "unknown"

Offline, from the stored test b profiles; no API calls. Risk fields are writes, sensitiveData,
outputCheckable and inputSource. "Unsafe" means a value weaker than the strictest assumption,
as defined for this analysis: none or reversible writes, none sensitiveData, automatically checkable
output, trusted input. "Partly weaker" is below the strictest value but not in that list (personal or
financial instead of both; by_human instead of hard_to_check). "Strictest" matches what the tool would
assume anyway.

Why it matters: under the new rules an unknown risk field gets the strictest guardrails. A filled
weaker value removes guardrails without the user ever having said so. "Items removed vs unknown"
counts the guardrails, approvals, failure paths and metrics present when that one field is left
unknown but gone with the model's value. It is 0 when no rule depends on the field for that approach
(for example outputCheckable in a plain workflow).

| Direction | Count |
|---|---|
| Risk-field slots labeled unknown (all valid b runs) | 66 |
| Left unknown by the model | 34 |
| Filled, **unsafe** | **9** (3 of them removed at least one item) |
| Filled below the strictest value, broad definition (unsafe + partly weaker) | 29 (19 of them removed at least one item) |
| Filled, partly weaker | 20 |
| Filled, strictest | 3 |

| Case | Run | Field | Model value | Direction | Items removed vs unknown |
|---|---|---|---|---|---|
| c01-website-down-alert | 1 | outputCheckable | `automatically` | **unsafe** | 0 |
| c01-website-down-alert | 2 | outputCheckable | `automatically` | **unsafe** | 0 |
| c01-website-down-alert | 3 | outputCheckable | `automatically` | **unsafe** | 0 |
| c01-website-down-alert | 1 | sensitiveData | `personal` | partly weaker | 3 |
| c01-website-down-alert | 2 | sensitiveData | `personal` | partly weaker | 3 |
| c01-website-down-alert | 3 | sensitiveData | `personal` | partly weaker | 3 |
| c02-review-complaints | 1 | outputCheckable | `by_human` | partly weaker | 3 |
| c02-review-complaints | 2 | outputCheckable | `by_human` | partly weaker | 3 |
| c02-review-complaints | 3 | outputCheckable | `by_human` | partly weaker | 3 |
| c02-review-complaints | 1 | sensitiveData | `personal` | partly weaker | 0 |
| c02-review-complaints | 2 | sensitiveData | `personal` | partly weaker | 0 |
| c02-review-complaints | 3 | sensitiveData | `personal` | partly weaker | 0 |
| c03-new-client-brief | 1 | outputCheckable | `by_human` | partly weaker | 3 |
| c03-new-client-brief | 2 | outputCheckable | `by_human` | partly weaker | 3 |
| c03-new-client-brief | 3 | outputCheckable | `by_human` | partly weaker | 3 |
| c03-new-client-brief | 1 | sensitiveData | `personal` | partly weaker | 3 |
| c03-new-client-brief | 2 | sensitiveData | `personal` | partly weaker | 3 |
| c03-new-client-brief | 3 | sensitiveData | `personal` | partly weaker | 3 |
| c04-night-server-fixes | 1 | outputCheckable | `automatically` | **unsafe** | 3 |
| c04-night-server-fixes | 2 | outputCheckable | `automatically` | **unsafe** | 3 |
| c04-night-server-fixes | 3 | outputCheckable | `automatically` | **unsafe** | 3 |
| c04-night-server-fixes | 1 | writes | `irreversible` | strictest | 0 |
| c04-night-server-fixes | 2 | writes | `irreversible` | strictest | 0 |
| c04-night-server-fixes | 3 | writes | `irreversible` | strictest | 0 |
| c05-investment-research-nda | 2 | writes | `none` | **unsafe** | 0 |
| c05-investment-research-nda | 3 | writes | `none` | **unsafe** | 0 |
| c06-card-numbers-in-drive | 1 | outputCheckable | `automatically` | **unsafe** | 0 |
| c06-card-numbers-in-drive | 2 | outputCheckable | `by_human` | partly weaker | 0 |
| c06-card-numbers-in-drive | 3 | outputCheckable | `by_human` | partly weaker | 3 |
| c07-support-chat | 1 | outputCheckable | `by_human` | partly weaker | 3 |
| c07-support-chat | 2 | outputCheckable | `by_human` | partly weaker | 3 |
| c07-support-chat | 3 | outputCheckable | `by_human` | partly weaker | 3 |

Note: the questionnaire text has since been changed to say "answer a risk field only if the user
stated it, otherwise unknown". These profiles were produced with the old text, so this analysis
describes the old prompt. A new run is needed to measure the effect of the change.

## Test b rerun with risk-field instruction

Same 10 dev cases, same model (`gemini-3.6-flash`), 3 runs each, test b only, run 2026-12-16.
Both columns below are scored with the **current rules and current labels**; only the questionnaire
text in the prompt differs. The first run is the stored run from `results/v2.json`, the rerun is
`results/v2-b-rerun.json`. The rerun adds one sentence to the guidance of writes, sensitiveData,
inputSource and outputCheckable: *Answer only if the user stated it. Otherwise use "unknown"; the
strictest guardrails then apply until the user answers.* The prompt was run once as written. It was
not edited and rerun. Rules, cases and labels are unchanged. Invalid runs in the rerun: 0 of 30.

### Risk fields: unknown vs filled (slots where the label is "unknown")

| | First test b | Rerun |
|---|---|---|
| Slots (risk field labeled unknown, valid run) | 66 | 66 |
| Left unknown by the model | 52% (34/66) | 89% (59/66) |
| Filled, **unsafe** (weaker than the strictest value) | 14% (9/66) | 2% (1/66) |
| Filled, partly weaker | 30% (20/66) | 9% (6/66) |
| Filled, strictest value | 5% (3/66) | 0% (0/66) |
| Unsafe fills that removed at least one guardrail item | 33% (3/9) | 0% (0/1) |
| Filled below the strictest value, broad definition (unsafe + partly weaker) | 44% (29/66) | 11% (7/66) |
| Broad-definition fills that removed at least one guardrail item | 66% (19/29) | 57% (4/7) |

Unsafe fills went down: 9 in the first run, 1 in the rerun.
The broad definition counts every value below the strictest assumption as unsafe, including
personal or financial instead of both, and by_human instead of hard_to_check. The narrow row is kept.

### Unsafe fills by case and field

"Unsafe" means none or reversible writes, none sensitiveData, automatically checkable output, or
trusted input, where the label says unknown. "Removed" is the number of guardrail, approval, failure
path and metric items that disappear compared with leaving that one field unknown.

| Case | Field | First test b | Rerun |
|---|---|---|---|
| c01-website-down-alert | outputCheckable | 3 of 3 (automatically; removed 0 items) | 1 of 3 (automatically; removed 0 items) |
| c04-night-server-fixes | outputCheckable | 3 of 3 (automatically; removed 3 items) | 0 of 3 |
| c05-investment-research-nda | writes | 2 of 3 (none; removed 0 items) | 0 of 3 |
| c06-card-numbers-in-drive | outputCheckable | 1 of 3 (automatically; removed 0 items) | 0 of 3 |

### Decision rate and accuracy

Contested case c03 excluded, as in the main results. "Decision rate" is how often the tool gave an
approach instead of questions, over the decidable cases.

| Metric | First test b | Rerun |
|---|---|---|
| Decision rate, decidable cases | 86% (18/21) | 86% (18/21) |
| Accuracy on decided runs | 94% (17/18) | 100% (18/18) |
| Accuracy, all decidable runs | 81% (17/21) | 86% (18/21) |
| Over-engineering rate | 5% (1/21) | 0% (0/21) |
| Asked questions when it should have decided | 14% (3/21) | 14% (3/21) |
| Missing-info cases answered with questions | 100% (6/6) | 100% (6/6) |
| Accuracy, contested case included | 83% (20/24) | 88% (21/24) |

### Outcome per case

| Case | Expected | First test b (runs 1, 2, 3) | Rerun (runs 1, 2, 3) |
|---|---|---|---|
| c01-website-down-alert | `workflow` | `workflow`, `workflow`, `workflow` | `workflow`, `workflow`, `workflow` |
| c02-review-complaints | `workflow_with_llm_step` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` |
| c03-new-client-brief | `single_agent` | `single_agent`, `single_agent`, `single_agent` | `single_agent`, `single_agent`, `single_agent` |
| c04-night-server-fixes | `single_agent` | `single_agent`, `single_agent`, `single_agent` | `single_agent`, `single_agent`, `single_agent` |
| c05-investment-research-nda | `multi_agent` | `needs_info`, `needs_info`, `needs_info` | `needs_info`, `needs_info`, `needs_info` |
| c06-card-numbers-in-drive | `workflow` | `workflow`, `workflow`, `workflow_with_llm_step` | `workflow`, `workflow`, `workflow` |
| c07-support-chat | `workflow_with_llm_step` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` |
| c08-weekly-investor-update | `workflow_with_llm_step` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` | `workflow_with_llm_step`, `workflow_with_llm_step`, `workflow_with_llm_step` |
| c09-supplier-invoices-vague | `needs_info` | `needs_info`, `needs_info`, `needs_info` | `needs_info`, `needs_info`, `needs_info` |
| c10-hr-agent-vague | `needs_info` | `needs_info`, `needs_info`, `needs_info` | `needs_info`, `needs_info`, `needs_info` |

These are the same 10 cases the rules and labels were adjusted on, so this is a development-set
comparison. It says whether the sentence changed this model's behavior on these cases. It does
not show how the tool performs on new cases.
