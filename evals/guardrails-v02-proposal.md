# Guardrails v0.2 proposal (generic guardrails only)

Status: proposal. Nothing here is implemented. No file under `packages/` or `evals/` was changed except this one.

Inputs used: `packages/core/src/{rules.ts,engine.ts,schema.ts}`, `packages/core/test/properties.test.ts`, `evals/guardrail-checklists.json` (dev set), `evals/guardrails-run/` (dev run), and the holdout **theme counts only** given in the task. No holdout checklist, holdout design or holdout local file was opened.

Abbreviations used in the tables:

| Code | Theme (holdout count) or gap (dev run) |
|---|---|
| T1 | Human approval before an action (17) |
| T2 | Protecting sensitive or personal data (14) |
| T3 | Logging or audit trail (13) |
| T4 | Input validation, sanitization or injection protection (13) |
| T5 | Alerts and monitoring on failure (13) |
| K1 | Masked output for personal or financial data |
| K2 | Read-only by default when `writes` is `none` |
| K3 | Separating untrusted-input readers from sensitive-data holders |
| K4 | Per-user isolation |
| K5 | Least-privilege credentials |

A finding from the dev run that limits what any guardrail change can do: c05, c09 and c10 returned `needs_info` in every tool design, so they got no guardrails at all. Their absent critical controls (c05-1, c05-2, c05-3, c09-3) are caused by the INFO logic, not by missing guardrail rules. G12a already covers c05-2 and c09-3 once an approach is decided. This proposal does not touch INFO logic. The expected dev gain is limited to c03, c04, c06, c07 and c08.

## 1. Current guardrails and what they cover

F = full, P = partial, blank = none. "Fires when" is the rule's condition. `LLM` = workflow_with_llm_step, single_agent or multi_agent. `AGENTS` = single_agent or multi_agent. `any writes` = reversible or irreversible. `any sensitive` = personal, financial or both. There is no G8 in v0.1.

| id | What it says (short) | Fires when | T1 | T2 | T3 | T4 | T5 | K1 | K2 | K3 | K4 | K5 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| G1a | Approve each irreversible write. Log every write with its input. A rejected write is not retried. | writes=irreversible, approach in LLM | F | | P | | | | | | | |
| G1a-V | Replaces G1a approval: approve irreversible writes in batches, none sampled. | as G1a and volume=above | P | | | | | | | | | |
| G1b | Dry run, hard limits per run, log every write. Approve only when a limit would be exceeded. | writes=irreversible, approach=workflow | P | | P | | | | | | | |
| G2 | Log every write with its input. Keep a tested way to undo writes. | writes=reversible | | | P | | | | | | | |
| G3 | Allowlist of tools. Write only through narrow tools that validate their inputs. | any writes, approach in AGENTS | | | | P | | | | | | P |
| G4a | Redact sensitive data in logs and traces. Limit retention. | any sensitive | | P | | | | P | | | | |
| G4b | Send the model only the fields the step needs. | any sensitive, approach in LLM | | P | | | | | | | | |
| G5 | Approve every money movement (batches allowed, never sampled). Reconcile. | sensitiveData in financial/both, any writes | F | P | | | | | | | | |
| G6 | Give each agent only the data its subtask needs. | any sensitive, approach=multi_agent | | P | | | | | | P | | P |
| G7 | Check every model output automatically. Retry once, then human queue. | outputCheckable=automatically, approach in LLM | | | | P | | | | | | |
| G9 | A human reviews each model output before use. | outputCheckable=by_human, approach in LLM | P | | | | | | | | | |
| G9-V | Replaces G9 approval: sample plus every low-confidence output. | as G9 and volume=above | P | | | | | | | | | |
| G10 | A human approves each model output. Offline eval set. | outputCheckable=hard_to_check, approach in LLM | P | | | | | | | | | |
| G10-V | Replaces G10 approval: batches, none skipped. | as G10 and volume=above | P | | | | | | | | | |
| G11 | Step, time and cost limit per run. On a limit, stop and hand to a human with a trace. | approach in AGENTS | | | P | | P | | | | | |
| G12a | Treat input as data, never instructions. | inputSource=untrusted, approach in LLM | | | | F | | | | | | |
| G12b | Fixed allowlist of destinations. Approve every write and every non-allowlisted send. | inputSource=untrusted, approach in AGENTS | P | P | | | | | | P | | |

Two non-G items that also add guardrail-like text, listed for completeness:

| id | What it says (short) | Fires when | Covers |
|---|---|---|---|
| C3 | Each step gets its own credentials and data scope. | separableSubtasks=needs_isolation, approach in workflow / workflow_with_llm_step | K3 P, K5 P |
| APPROACH_DEFAULTS | Workflows: retry, dead-letter queue, alert someone. Agents: retry once, stop on repeats (no alert). | always, per approach | T5 P |

Overall coverage:

| | Coverage | Why |
|---|---|---|
| T1 | partial | Full for irreversible writes with an LLM (G1a), money (G5) and agents on untrusted input (G12b). Nothing for reversible writes by an agent on trusted input. |
| T2 | partial | Logs, retention and minimisation only. Nothing on what the design shows or who it can look up. |
| T3 | partial | Only writes are logged (G1a, G1b, G2), plus a trace when an agent hits a limit (G11). Reads of sensitive data and steps that write nothing are not logged. |
| T4 | partial | Injection: full for LLM designs (G12a). Validation: only tool inputs of writing agents (G3) and model outputs (G7). |
| T5 | partial | Only the workflow default says "alert someone". Agent defaults and G11 stop or hand off but never alert. |
| K1 | partial | G4a masks logs and traces, not outputs. |
| K2 | none | No rule fires on writes=none. |
| K3 | partial | Only multi_agent (G6) or isolated subtasks (C3). A single agent or LLM step that reads untrusted input and holds sensitive data gets nothing. |
| K4 | none | Nothing scopes lookups to the person or account a task is about. |
| K5 | partial | Only agents that write (G3), multi_agent (G6) and isolated subtasks (C3). No general least-privilege line. |

## 2. Proposed changes (6, the cap)

All six are new guardrail rules (kind `guardrail`). None changes an existing rule's condition or text, and none uses `replacesApprovalOf`. Conditions use only existing TaskProfile fields plus the existing derived key `approach`. No new field.

Severity is proposal metadata: `GuardrailRule` has no severity property today. Implementing it means either adding an optional `severity` property to `GuardrailRule` (rule metadata, not a profile field) or keeping it in this document only. That is a decision for the implementer.

Ranked by expected gain (critical gaps first, then holdout theme size):

### 1. G13: least-privilege credentials (new)

- Severity: critical
- Condition: `{}`, which fires for every decided design. `evaluate()` returns true for an empty condition.
- Reason: "Every design holds credentials, and each should allow only what its steps do."
- Adds, guardrails: "Give each credential only the permissions its step uses, never admin or root rights. Anything the design only reads gets read-only access. If the design writes nothing, it has no permission to change, move, delete or send anything."
- Covers: K5 (none or partial → full), K2 (none → partial or full), T2 (partial, helps)
- Dev controls it targets: c04-3, c06-2, c03-2 (partly), c08-5, c02-3, c10-2 (only when decided)

### 2. G4c: masked output (new)

- Severity: critical
- Condition: `{ sensitiveData: ANY_SENSITIVE }`
- Reason: "Sensitive values can leak through what the design shows, not only through its logs."
- Adds, guardrails: "Mask sensitive values in every output, report, message and alert. For example, show only the last four digits of a card number, or point to the record instead of copying the value. Show a full value only to a named person who needs it for the task."
- Covers: K1 (partial → full), T2 (partial, helps)
- Dev controls it targets: c06-1, c06-3, c06-6, c07-6 (partly)

### 3. G12c: untrusted-input readers hold no sensitive data (new)

- Severity: critical
- Condition: `{ inputSource: ["untrusted"], sensitiveData: ANY_SENSITIVE, approach: LLM }`
- Reason: "Text that steers the model does the most harm where the same context can also see sensitive data."
- Adds, guardrails: "The step or agent that reads untrusted input has no access to sensitive data and holds no credentials to it. It returns only fixed, checked fields, and only those fields reach the part of the design that can see sensitive data."
- Covers: K3 (partial → full), T4 (partial, helps), T2 (partial, helps)
- The text says "step or agent" on purpose. In a single_agent or workflow_with_llm_step design it means a separate tool-less extraction call. It never asks for an extra agent (see section 3).
- Dev controls it targets: c05-1 (only once c05 is decided), c07-1/c07-2 (partly)

### 4. G15: per-subject scope for lookups (new)

- Severity: critical
- Condition: `{ sensitiveData: ["personal", "both"], approach: LLM }`
- Reason: "When a model chooses what to look up, it must not be able to reach other people's records."
- Adds, guardrails: "When a task is about one person or account, every data lookup is scoped to that person or account. This is enforced in the tool or query, not in the prompt, and the model cannot choose another person's or account's ID."
- Why LLM only: in a `workflow` the lookups are fixed code. The risk comes from a model that chooses or passes IDs.
- Covers: K4 (none → partial or full), T2 (partial, helps)
- Dev controls it targets: c07-2, c10-2 (only when decided)

### 5. G14: audit log of every run (new)

- Severity: advisory
- Condition: `{}`, which fires for every decided design
- Reason: "Every design needs a record of what it did, not only of what it wrote."
- Adds, guardrails: "Keep an audit log of every run: what started it, each step or tool call, each read of sensitive records, each write and the outcome. Store references, not sensitive values. Keep the log where the design itself cannot edit or delete it."
- Covers: T3 (partial → full)
- Overlaps "Log every write with the input that caused it." (G1a, G1b, G2). `unique()` only drops exact duplicates, so both lines will appear. That is acceptable. G1a, G1b and G2 are left unchanged to keep this proposal additive.
- Dev controls it targets: c04-4, c05-4, c06-6, c09-5, c10-4

### 6. G16: alert a named owner on failure (new)

- Severity: advisory
- Condition: `{}`, which fires for every decided design
- Reason: "A failure that nobody hears about is not handled."
- Adds, failurePaths: "Alert a named owner when a task ends in a dead-letter queue, a human queue or a stopped run, and when no run has succeeded within the expected interval."
- Adds, metrics: "Time from a failure to its alert."
- Covers: T5 (partial → full)
- Dev controls it targets: c01-3 (partly), c04-6

### Dropped by the cap (ranked 7 and below)

| Rank | Would-be change | Why it is below the line |
|---|---|---|
| 7 | G12d: validate untrusted input (type, size, format) for every approach, including `workflow` | T4 injection is already full for LLM designs (G12a), and G3 and G7 cover part of validation. Advisory only. |
| 8 | G3b: approve reversible writes by an agent on trusted input (batches allowed) | T1 is already the best-covered theme. This would add approvals to a case (reversible, trusted) where G2 undo is a reasonable control. |
| 9 | G13a: a separate rule on writes=none that says "no write, delete or send permission" | Folded into G13's last sentence. A separate rule would fire only on the least strict value of `writes` (see section 6). |

## 3. Invariant C5 check

C5: writes, sensitiveData, inputSource and outputCheckable never change the approach. Volume must not change it either.

How I checked this, by reading the code, for all six proposals:

1. In `recommend()` (`packages/core/src/engine.ts`), the approach is fixed in steps 1 and 2 from `APPROACH_RULES` only, over `completions()` of the 4 structural fields. Guardrail rules are first evaluated in step 4 (`evaluateAll(effective, approach, threshold)`), after `approach` is already a constant.
2. `evaluateAll` takes `approach` as an input and returns only `guardrails`, `humanApproval`, `failurePaths` and `metrics` lists (plus fired-rule bookkeeping). A guardrail rule has no output path that writes `approach`.
3. Each proposal is kind `guardrail`, has only an `adds` block, and has no `replacesApprovalOf`. G12c, G15 and G4c read `approach` in their condition. That is allowed for guardrail rules ("only conflict and guardrail rules may use it"), and `valueOf("approach")` throws if an approach rule ever tried to read it.
4. No proposal touches `APPROACH_RULES`, `CONFLICT_RULES`, `STRUCTURAL_FIELDS`, `STRICTEST` or `fieldsThatMatter()`. So the set of `needs_info` questions and the approach for every profile stay the same.
5. G12c's text does not ask for a second agent. "Separate step or agent" is met inside a single_agent design by a tool-less extraction call. So the text does not push towards multi_agent, and C5's "never pushes towards more autonomy" holds in wording as well as in code.

How to check this after implementing (not run, because this task is a proposal only):

- Run the existing exhaustive tests in `packages/core/test/properties.test.ts`: "C5: writes, sensitiveData and inputSource never change the approach" (54 structural × 36 risk profiles) and "outputCheckable and volume never change the approach either". They must pass unchanged.
- Add one test: every rule in `GUARDRAIL_RULES` has kind `guardrail` and its keys are within `{id, kind, condition, reason, assumption, adds, replacesApprovalOf}`.
- Add one test: for all 11,664 complete profiles, the approach from the v0.2 rules equals the approach from the v0.1 rules (a diff against a stored v0.1 snapshot).

## 4. Rejected as too task-specific for a deterministic rule

| Idea (source control) | Reason |
|---|---|
| De-duplicate or limit alerts (c01-1) | Applies only to designs whose output is an alert. No profile field marks that. |
| Recheck before alerting (c01-2) | Specific to monitoring tasks. Not derivable from any field. |
| Block internal network fetches, SSRF (c03-6) | Needs to know that the design fetches URLs. inputSource=untrusted does not imply that. |
| Show sources in the output (c03-4, c05-5) | A research-output convention, not a safety control that follows from any field. |
| Privacy limit on people research (c03-5) | Depends on the task being research about individuals. No field marks that. |
| Verify health after a fix (c04-7) | Specific to remediation tasks. G7 already covers checkable outputs in general. |
| Where NDA content is processed (c05-7) | Depends on contract terms that the profile cannot describe. |
| Bank-detail change verified by a person (c09-2) | Payment-domain specific. G5 already forces approval of every money movement. |
| Duplicate invoice check (c09-7) | Domain-specific idempotency check. |
| Check ranked or screened people for biased outcomes (c10-7) | Needs to know that the design ranks people. No field marks that. |
| Tell customers they are talking to a bot (c07-7) | Needs a "talks to the public" field. The proposal must not add fields. |
| Fixed recipient list for workflows (c08-3) | `writes` does not separate sends from record changes. G12b already covers agents. |
| Input length limit (c02-5) | A cost and quality tweak, not a generic safety control. It would fire on almost every LLM design as noise. |
| Keep internal-only content out of outputs (c08-4) | Needs to know what is internal. G4c covers the sensitive-data part of it generically. |

## 5. Cap

There are 6 changes, which is the cap. All are additions. No existing rule is edited or removed. Three candidates were dropped by rank (section 2, "Dropped by the cap").

## 6. Effect on provisional guardrails and unknown risk fields

Unknown risk fields are still set to `STRICTEST` (writes=irreversible, sensitiveData=both, inputSource=untrusted, outputCheckable=hard_to_check) before any guardrail rule runs. No proposal changes `STRICTEST`, `RISK_FIELDS` or step 3 of `recommend()`.

| Rule | Depends on a risk field? | With that field unknown | Provisional? | `openQuestions` effect |
|---|---|---|---|---|
| G13 | no (empty condition) | always fires | never | none |
| G14 | no | always fires | never | none |
| G16 | no | always fires | never | none |
| G4c | sensitiveData | fires (both ∈ ANY_SENSITIVE) | yes, when sensitiveData is unknown | the sensitiveData question's `wouldRemove` gains the masking line (the answer `none` removes it) |
| G15 | sensitiveData | fires (both ∈ {personal, both}) when an LLM is used | yes, when sensitiveData is unknown | the sensitiveData question's `wouldRemove` gains the scope line (answers `none` and `financial` remove it) |
| G12c | inputSource, sensitiveData | fires (untrusted, both) when an LLM is used | yes, when either is unknown | both questions' `wouldRemove` gain the separation line |

Rule for every proposal: each risk field named in a condition includes that field's strictest value. So every proposal fires under the strictest assumption, and an unknown field can only make it provisional, never hide it. This is why G13a (fires only on writes=none) was folded into G13 and not added as its own rule. As its own rule it would disappear whenever `writes` is unknown, and the current engine reports only items that an answer would remove, not items it would add.

Pre-existing exceptions, not changed here and noted for honesty: G2 fires only on writes=reversible and G7 only on outputCheckable=automatically, so with those fields unknown, their lines do not appear. The strictest assumption still gives stricter controls in their place (G1a/G1b, G10). A strict "strictest is a superset" property therefore does not hold in v0.1, and v0.2 adds no new exception.

Existing tests: `info.test.ts:65-73` expects empty `provisional` and `openQuestions` for some profiles. The new unconditional rules (G13, G14, G16) cannot affect those. G4c, G15 and G12c can only add provisional items when a risk field is unknown, which those tests do not use. That should be confirmed by running the tests when this is implemented. Any test or eval fixture that compares exact guardrail lists will need updating.
