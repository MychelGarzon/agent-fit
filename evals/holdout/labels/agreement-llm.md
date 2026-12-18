# Agreement between the two LLM labellers

contested_cases: [h10]

claude and gemini compared on the 10 cases both labelled, from h01 to h10 and r01 to r05. This file holds ids and option values only.
contested_cases are the cases where recommended_design differs, including one labeller choosing need_more_information and the other a design.
Not compared, only in gemini: r01, r02, r03, r04, r05

## Design

- Agreement on recommended_design: 90% (9/10)
- Cohen's kappa: 0.86
- Where both chose need_more_information: 1 case(s), same needed_questions in 0% (0/1)
- With this few cases a kappa is a rough guide, not a precise estimate.

## Per-field agreement

| field | agree | different value | claude unknown only | gemini unknown only |
|---|---|---|---|---|
| stepsKnownInAdvance | 80% (8/10) | 1 | 1 | 0 |
| judgment | 60% (6/10) | 1 | 3 | 0 |
| nextStepDependsOnResults | 40% (4/10) | 4 | 2 | 0 |
| separableSubtasks | 70% (7/10) | 1 | 2 | 0 |
| writes | 60% (6/10) | 0 | 4 | 0 |
| sensitiveData | 40% (4/10) | 0 | 6 | 0 |
| inputSource | 50% (5/10) | 1 | 4 | 0 |
| outputCheckable | 20% (2/10) | 0 | 8 | 0 |
| volumePerDay | 100% (10/10) | 0 | 0 | 0 |
| all fields | 58% (52/90) | | | |

volumePerDay is compared by band (unknown, at or below 200 a day, above 200 a day); the tables below show the raw values.

## Differences

### outputCheckable

| case_id | claude | gemini |
|---|---|---|
| h01 | unknown | automatically |
| h02 | unknown | by_human |
| h04 | unknown | by_human |
| h05 | unknown | by_human |
| h06 | unknown | by_human |
| h07 | unknown | by_human |
| h09 | unknown | automatically |
| h10 | unknown | by_human |

### nextStepDependsOnResults

| case_id | claude | gemini |
|---|---|---|
| h02 | no | yes |
| h03 | no | yes |
| h04 | unknown | yes |
| h07 | unknown | yes |
| h09 | no | yes |
| h10 | no | yes |

### separableSubtasks

| case_id | claude | gemini |
|---|---|---|
| h03 | none | shared_access |
| h04 | unknown | none |
| h05 | unknown | shared_access |

### sensitiveData

| case_id | claude | gemini |
|---|---|---|
| h03 | unknown | none |
| h04 | unknown | none |
| h05 | unknown | none |
| h06 | unknown | personal |
| h09 | unknown | personal |
| h10 | unknown | none |

### inputSource

| case_id | claude | gemini |
|---|---|---|
| h03 | unknown | trusted |
| h04 | unknown | trusted |
| h05 | unknown | untrusted |
| h06 | unknown | untrusted |
| h09 | trusted | untrusted |

### stepsKnownInAdvance

| case_id | claude | gemini |
|---|---|---|
| h04 | unknown | yes |
| h05 | mostly | yes |

### judgment

| case_id | claude | gemini |
|---|---|---|
| h04 | unknown | open_ended |
| h05 | unknown | bounded |
| h06 | unknown | bounded |
| h10 | none | bounded |

### writes

| case_id | claude | gemini |
|---|---|---|
| h04 | unknown | reversible |
| h05 | unknown | reversible |
| h06 | unknown | none |
| h10 | unknown | reversible |

### needed_questions

| case_id | claude | gemini |
|---|---|---|
| h08 | judgment stepsKnownInAdvance writes | judgment stepsKnownInAdvance |

### recommended_design

| case_id | claude | gemini |
|---|---|---|
| h10 | workflow | workflow_with_llm_step |
