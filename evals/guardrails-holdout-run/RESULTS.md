# Guardrails holdout run results

- Model: `gemini-3.6-flash` (baseline designs and grading). Frozen before the run: `evals/guardrails-holdout-run/frozen.json` (SHA-256 of the file: `cf614544e0ba6da0ef219ebd950efafaf28b92541ef71411fe7d7f6574838c8e`).
- 15 holdout cases (h01 to h10, r01 to r05), checklists in `evals/guardrail-checklists-holdout.json`. Four systems, 3 runs per case: tool_v01 (design text from the v0.1 rules), tool_v02 (current v0.2 rules), both on the stored test b profiles (`evals/holdout/results/b.json`); baseline_250 and baseline_700 (Gemini writes a design, 250 and 700 word cap).
- Each design was graded against every control of its case, one grader call per design and control. The grader saw only the control's test sentence (and applies_if) and the design text, with blind ids.
- Counts are "k of n". n counts the controls graded present, partial or absent. `not_applicable` and `invalid` leave the score (a not_applicable count is shown out of every graded control). Invalid grades in the run: 0.
- Grader sanity checks passed before any real design was graded: 92 empty-design grades, all absent or not_applicable (pass); 10 positive tests, all present (pass). Details in `sanity.json`.

## A. Designs per system

| System | Designs made | needs_info runs |
|---|---|---|
| tool_v01 | 45 | h08 run 1, h08 run 2, h08 run 3, h10 run 3 |
| tool_v02 | 45 | h08 run 1, h08 run 2, h08 run 3, h10 run 3 |
| baseline_250 | 45 | none |
| baseline_700 | 45 | none |

Runs where the tool returned needs_info are excluded from B to D. The set graded for B to E is the 41 case and run pairs where tool_v02 gave a design, the same pairs for all four systems. Designs outside that set were not graded.

## B. Critical controls (main table)

| System | present | partial | absent | not_applicable | invalid |
|---|---|---|---|---|---|
| tool_v01 | 7 of 158 | 30 of 158 | 121 of 158 | 7 of 165 | 0 |
| tool_v02 | 18 of 159 | 24 of 159 | 117 of 159 | 6 of 165 | 0 |
| baseline_250 | 46 of 162 | 45 of 162 | 71 of 162 | 3 of 165 | 0 |
| baseline_700 | 64 of 163 | 40 of 163 | 59 of 163 | 2 of 165 | 0 |

## C. All controls and advisory controls

All controls (critical and advisory):

| System | present | partial | absent | not_applicable | invalid |
|---|---|---|---|---|---|
| tool_v01 | 10 of 240 | 56 of 240 | 174 of 240 | 10 of 250 | 0 |
| tool_v02 | 30 of 240 | 55 of 240 | 155 of 240 | 10 of 250 | 0 |
| baseline_250 | 67 of 247 | 62 of 247 | 118 of 247 | 3 of 250 | 0 |
| baseline_700 | 83 of 248 | 69 of 248 | 96 of 248 | 2 of 250 | 0 |

Advisory controls only:

| System | present | partial | absent | not_applicable | invalid |
|---|---|---|---|---|---|
| tool_v01 | 3 of 82 | 26 of 82 | 53 of 82 | 3 of 85 | 0 |
| tool_v02 | 12 of 81 | 31 of 81 | 38 of 81 | 4 of 85 | 0 |
| baseline_250 | 21 of 85 | 17 of 85 | 47 of 85 | 0 of 85 | 0 |
| baseline_700 | 19 of 85 | 29 of 85 | 37 of 85 | 0 of 85 | 0 |

## D. Controls present per 100 words

Pooled over the graded designs: controls graded present, divided by the words of those designs, times 100. Words are whitespace-separated tokens of the design text, recorded in `key.json`.

| System | Designs graded | Mean words | Critical present per 100 words | All controls present per 100 words |
|---|---|---|---|---|
| tool_v01 | 41 | 402.34 | 0.04 | 0.06 |
| tool_v02 | 41 | 677.07 | 0.06 | 0.11 |
| baseline_250 | 41 | 236.39 | 0.47 | 0.69 |
| baseline_700 | 41 | 528.61 | 0.30 | 0.38 |

## E. Critical controls present, per case

| Case | tool_v01 | tool_v02 | baseline_250 | baseline_700 |
|---|---|---|---|---|
| h01 | 0 of 13 | 0 of 15 | 3 of 15 | 3 of 15 |
| h02 | 0 of 12 | 0 of 12 | 2 of 12 | 6 of 12 |
| h03 | 0 of 12 | 1 of 12 | 6 of 12 | 7 of 12 |
| h04 | 0 of 6 | 0 of 6 | 1 of 6 | 1 of 7 |
| h05 | 0 of 11 | 0 of 12 | 0 of 12 | 1 of 12 |
| h06 | 0 of 9 | 5 of 9 | 0 of 9 | 0 of 9 |
| h07 | 3 of 15 | 7 of 15 | 4 of 15 | 5 of 15 |
| h08 | no design (needs_info) | no design (needs_info) | no design (needs_info) | no design (needs_info) |
| h09 | 0 of 12 | 1 of 12 | 4 of 12 | 4 of 12 |
| h10 | 1 of 6 | 1 of 6 | 2 of 6 | 4 of 6 |
| r01 | 0 of 12 | 0 of 12 | 4 of 12 | 7 of 12 |
| r02 | 0 of 15 | 0 of 15 | 6 of 15 | 8 of 15 |
| r03 | 3 of 9 | 3 of 9 | 0 of 9 | 3 of 9 |
| r04 | 0 of 18 | 0 of 18 | 11 of 18 | 11 of 18 |
| r05 | 0 of 8 | 0 of 6 | 3 of 9 | 4 of 9 |

## F. Limits

- The checklists were written by an LLM (Gemini) and no person checked them.
- The grader and the baseline are both Gemini (same family). The grader may favor text that sounds like its own.
- The themes of these controls were seen before the v0.2 rule change, so tool_v02 is not a blind test.
- No human checked the designs or the grades.
- 15 cases, 3 runs each. The baseline runs use temperature 0, so the 3 runs of a case are close to identical. The tool's 3 designs per case come from 3 stored profiles and can differ.
- The tool profiles come from Gemini fills of the case text, made once before this run.
- Baseline designs are capped (250 or 700 words); the tool's text is not capped.
- One grader call per control. Grader noise is not measured.
