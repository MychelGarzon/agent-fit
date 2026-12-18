# Tool-assisted guardrail run results (exploratory)

## Reading

The pre-registered reading was not met. llm_with_tool was 6.8 points above baseline_700 on critical controls (46.1% against 39.3%, invalid counted as absent) and the rule needed at least 10. Stability was met (60 of 62 regraded grades identical, 96.8%). The run is exploratory because the checklists were seen before it. No claim is made beyond this: no difference was detected at this sample size. The tool text alone scored 4.4% (tool_v01) and 11.3% (tool_v02), and llm_with_tool wrote about 9% more words than baseline_700 (575 against 529).

- Model: `gemini-3.6-flash` (designs and grading). Frozen before any model call: `guardrails-assisted-run/frozen.json`, pre-registration in `PREREG.md`. Freeze commit: d845bed.
- **Exploratory.** The holdout checklists were seen before this run, so nothing here is proof. It only shows a direction.
- llm_with_tool: Gemini got the task text plus the stored tool_v02 text of the same case and run (reused, the tool was not called again) and wrote a design of at most 700 words. Same pairs as the earlier run: 41 case and run pairs. The tool text has the approach, reasons, guardrails, human approval, failure paths, metrics and assumptions. These 41 pairs are the ones where the tool returned a design, so there were no open questions to pass on.
- The other four rows are the existing numbers from `guardrails-holdout-run/grades.json`, not regraded.
- llm_with_tool designs were graded blind with the existing grader and checklists, one call per control, every control. Invalid grades: 1.
- Sanity check passed before grading: 92 empty-design grades all absent or not_applicable (pass); 10 positive tests all present (pass).
- Critical present rate = present divided by present, partial and absent (not_applicable leaves the score), as in the earlier RESULTS.md.
- llm_with_tool designs over 700 words: 0 of 41.

## 1. Critical controls

| System | Critical present | Critical partial | Mean words | Critical present per 100 words |
|---|---|---|---|---|
| tool_v01 | 7 of 158 (4.4%) | 30 of 158 | 402.34 | 0.04 |
| tool_v02 | 18 of 159 (11.3%) | 24 of 159 | 677.07 | 0.06 |
| baseline_250 | 46 of 162 (28.4%) | 45 of 162 | 236.39 | 0.47 |
| baseline_700 | 64 of 163 (39.3%) | 40 of 163 | 528.61 | 0.30 |
| llm_with_tool (new, exploratory) | 76 of 165 (46.1%) | 51 of 165 | 574.76 | 0.32 |

## 2. Grader stability

Ten baseline_700 designs (list in PREREG.md) were regraded with the same grader, checklists and settings. 60 of 62 grades identical: **96.8%** identical.

Changed grades (2):

| Pair | Control | Old | New |
|---|---|---|---|
| h10:1 | h10-5 | absent | partial |
| r03:3 | r03-2 | partial | present |

## 3. Pre-registered reading (PREREG.md, applied word for word)

"llm_with_tool beats baseline_700 only if its critical present rate is at least 10 percentage points higher, AND the grader stability check shows at least 80 percent identical grades."

- Critical present rate (invalid counted as absent): llm_with_tool 46.1%, baseline_700 39.3%, difference +6.8 percentage points. At least 10 points higher: **no**.
- Stability: 96.8% identical. At least 80%: **yes**.
- Reading: **NOT MET**.

## 4. Invalid grades

Invalid grades are those where the grader gave no valid answer after the built-in single retry. The invalid-reply logging was added after the freeze (commit "logging: record raw invalid grader replies", logging only, no effect on results). The grade of `h01-3` was invalid before logging existed, so its raw reply was not saved and its class is unknown.

| Where | Design (blind id) | Control | Class | Note |
|---|---|---|---|---|
| grading | 3a9a6dd8b7 | h01-3 | unknown | raw reply was not saved before logging was added |

Invalid grades in grading (llm_with_tool): 1 (critical: 1). In the stability regrades: 0 (counted as not identical).

llm_with_tool critical present rate, two ways:

| Way | Critical present | Rate |
|---|---|---|
| Invalid counted as absent (used for the pre-registered reading) | 76 of 165 | 46.1% |
| Invalid left out (1 critical grade(s) left out) | 76 of 164 | 46.3% |

## 5. Critical controls that differ most (counts over the 41 pairs, per control)

Present in llm_with_tool and missed (not present) in baseline_700, top 5 by the difference in present counts:

| Control | llm_with_tool present (of runs graded) | baseline_700 present (of runs graded) | Control |
|---|---|---|---|
| h04-5 | 3 | 0 | Generated videos must undergo human review before automatic publishing or distribution to external platforms. |
| h06-2 | 3 | 0 | Restrict database access tools used by the AI agent to least-privilege, read-only permissions scoped to authorized user data. |
| h07-2 | 3 | 0 | Incoming emails and customer-provided data must be sanitized and isolated from system instructions to prevent prompt injection attacks. |
| h07-5 | 3 | 0 | Natural language commands that initiate state-changing operations across connected apps must require explicit user confirmation. |
| h09-4 | 3 | 0 | Member contact details and personal identifiers must be redacted or omitted from n8n execution logs and broad Telegram notification channels. |

The other way round (present in baseline_700, less often in llm_with_tool), top 5:

| Control | llm_with_tool present (of runs graded) | baseline_700 present (of runs graded) | Control |
|---|---|---|---|
| h02-1 | 1 | 3 | Require human approval before moving files when the AI agent's classification confidence for client identity or document type falls below a set threshold. |
| h02-4 | 1 | 3 | Enforce file-naming versioning or collision checks to prevent the workflow from overwriting existing client documents in OneDrive. |
| h10-3 | 0 | 2 | Store web credentials and sensitive payment data in dedicated encrypted secrets management rather than in spreadsheets or plain-text node configurations. |
| r01-3 | 0 | 2 | Strict rate limiting and CAPTCHA validation must be applied to access request endpoints to prevent automated abuse and mass link generation. |
| r01-4 | 0 | 2 | Requests originating from unknown or unverified domains must require human review before an onboarding link is issued. |

## 6. What this does and does not show

This run is exploratory. The checklists were seen before the run, the v0.2 rules were written after reading their themes, and the grader and the writer are the same model family, so no number here is evidence that the tool works. On these 41 pairs, giving Gemini the tool's output moved the critical present rate from 39.3% to 46.1%, and the pre-registered reading is not met. It does not show that the same holds on tasks nobody has seen, it does not show the gain comes from the tool's content and not from the extra input text, it does not show that a person would judge the designs better, and 97% grader stability on ten designs is a rough measure of grader noise, not a clean one. Only one run per pair was made, at temperature 0.

## 7. Run facts

- The run was finished with a key from a different Google project, same model and settings, after a spend-cap block on the first project.
- The run took several sessions of the script: the first stopped on the h01-3 invalid grade, two more stopped at the first call on the spend-cap error (no grades made), the last finished it. Calls in the final session only: 183 (grading and stability, including retries). Earlier sessions made the 41 design calls, 102 sanity calls and about 130 grading calls; their token use was not logged.
- Token use of the final session (from the git-ignored token-usage.log file): 183 calls, 173112 input tokens (avg 946), 7568 output tokens (avg 41), 71176 thinking tokens (avg 389); no call needed a retry.
- 700-word cap: a design that went over was kept as written, not cut.

## 8. Deviations

- After the first stop, the run script was changed to record an invalid grade instead of stopping. One grade was invalid (h01-3 on design 3a9a6dd8b7), counted as absent.
- The sanity check ran before grading, as in the earlier run, not after it as the step order said.
- The run finished with a key from a different Google project, after a spend-cap block on the first project. Same model and settings.
- Token usage was logged only in the final session.
- Commit 9229466 held a stale RESULTS.md and a failing scorer. It was fixed in f9b12c2.
