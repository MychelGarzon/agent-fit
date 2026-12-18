# Agreement between the two LLM labellers

contested_cases: [h10, r04, r05]

claude-v2 and gemini compared on the 15 cases both labelled, from h01 to h10 and r01 to r05. This file holds ids and option values only.
contested_cases are the cases where recommended_design differs, including one labeller choosing need_more_information and the other a design.

## Design

- Agreement on recommended_design: 80% (12/15)
- Cohen's kappa: 0.72
- Where both chose need_more_information: 1 case(s), same needed_questions in 0% (0/1)
- With this few cases a kappa is a rough guide, not a precise estimate.

## Per-field agreement

| field | agree | different value | claude-v2 unknown only | gemini unknown only |
|---|---|---|---|---|
| stepsKnownInAdvance | 67% (10/15) | 2 | 3 | 0 |
| judgment | 60% (9/15) | 1 | 5 | 0 |
| nextStepDependsOnResults | 40% (6/15) | 4 | 5 | 0 |
| separableSubtasks | 73% (11/15) | 1 | 3 | 0 |
| writes | 67% (10/15) | 1 | 4 | 0 |
| sensitiveData | 40% (6/15) | 0 | 9 | 0 |
| inputSource | 80% (12/15) | 1 | 2 | 0 |
| outputCheckable | 33% (5/15) | 0 | 10 | 0 |
| volumePerDay | 100% (15/15) | 0 | 0 | 0 |
| all fields | 62% (84/135) | | | |

volumePerDay is compared by band (unknown, at or below 200 a day, above 200 a day); the tables below show the raw values.

## Differences

### outputCheckable

| case_id | claude-v2 | gemini |
|---|---|---|
| h01 | unknown | automatically |
| h02 | unknown | by_human |
| h04 | unknown | by_human |
| h05 | unknown | by_human |
| h06 | unknown | by_human |
| h07 | unknown | by_human |
| h09 | unknown | automatically |
| h10 | unknown | by_human |
| r03 | unknown | by_human |
| r04 | unknown | by_human |

### nextStepDependsOnResults

| case_id | claude-v2 | gemini |
|---|---|---|
| h02 | no | yes |
| h03 | no | yes |
| h04 | unknown | yes |
| h05 | unknown | no |
| h07 | unknown | yes |
| h09 | no | yes |
| h10 | no | yes |
| r04 | unknown | yes |
| r05 | unknown | yes |

### separableSubtasks

| case_id | claude-v2 | gemini |
|---|---|---|
| h03 | none | shared_access |
| h04 | unknown | none |
| h05 | unknown | shared_access |
| r05 | unknown | none |

### sensitiveData

| case_id | claude-v2 | gemini |
|---|---|---|
| h03 | unknown | none |
| h04 | unknown | none |
| h05 | unknown | none |
| h06 | unknown | personal |
| h09 | unknown | personal |
| h10 | unknown | none |
| r01 | unknown | personal |
| r03 | unknown | none |
| r04 | unknown | personal |

### inputSource

| case_id | claude-v2 | gemini |
|---|---|---|
| h03 | unknown | trusted |
| h06 | unknown | untrusted |
| h09 | trusted | untrusted |

### stepsKnownInAdvance

| case_id | claude-v2 | gemini |
|---|---|---|
| h04 | unknown | yes |
| h05 | mostly | yes |
| r03 | mostly | yes |
| r04 | unknown | no |
| r05 | unknown | no |

### judgment

| case_id | claude-v2 | gemini |
|---|---|---|
| h04 | unknown | open_ended |
| h05 | unknown | bounded |
| h06 | unknown | bounded |
| h10 | none | bounded |
| r04 | unknown | bounded |
| r05 | unknown | open_ended |

### writes

| case_id | claude-v2 | gemini |
|---|---|---|
| h04 | unknown | reversible |
| h06 | unknown | none |
| r03 | unknown | none |
| r04 | unknown | irreversible |
| r05 | irreversible | reversible |

### needed_questions

| case_id | claude-v2 | gemini |
|---|---|---|
| h08 | judgment stepsKnownInAdvance writes | judgment stepsKnownInAdvance |

### recommended_design

| case_id | claude-v2 | gemini |
|---|---|---|
| h10 | workflow | workflow_with_llm_step |
| r04 | workflow_with_llm_step | single_agent |
| r05 | needs_info | single_agent |

## Reference rule

A field is part of the reference for a case only where both labellers agree. Both "unknown" counts as agreement, and volumePerDay agrees when both are in the same band.
Where they differ, the field is contested and is excluded from field scoring.
A case whose recommended_design differs, or where one labeller chose need_more_information and the other a design, is a contested case. Contested cases are reported separately and are not scored as a whole.

- Cases: 15, with 9 questionnaire fields each (135 fields)
- Fields in the reference: 84 (62% (84/135))
- Fields contested: 51 (38% (51/135))
- Contested cases: 3 [h10, r04, r05]
- The field counts cover the nine questionnaire fields. recommended_design and needed_questions are handled through contested cases.

### Contested fields by case

| case_id | contested |
|---|---|
| h01 | outputCheckable |
| h02 | nextStepDependsOnResults, outputCheckable |
| h03 | nextStepDependsOnResults, separableSubtasks, sensitiveData, inputSource |
| h04 | stepsKnownInAdvance, judgment, nextStepDependsOnResults, separableSubtasks, writes, sensitiveData, outputCheckable |
| h05 | stepsKnownInAdvance, judgment, nextStepDependsOnResults, separableSubtasks, sensitiveData, outputCheckable |
| h06 | judgment, writes, sensitiveData, inputSource, outputCheckable |
| h07 | nextStepDependsOnResults, outputCheckable |
| h08 | needed_questions |
| h09 | nextStepDependsOnResults, sensitiveData, inputSource, outputCheckable |
| h10 | recommended_design, judgment, nextStepDependsOnResults, sensitiveData, outputCheckable |
| r01 | sensitiveData |
| r03 | stepsKnownInAdvance, writes, sensitiveData, outputCheckable |
| r04 | recommended_design, stepsKnownInAdvance, judgment, nextStepDependsOnResults, writes, sensitiveData, outputCheckable |
| r05 | recommended_design, stepsKnownInAdvance, judgment, nextStepDependsOnResults, separableSubtasks, writes |
