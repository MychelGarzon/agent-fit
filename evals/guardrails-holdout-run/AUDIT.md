# Post-hoc audit of the guardrails holdout grades

**Post-hoc audit written by Claude Code (an LLM), not a human review.** It was done after `RESULTS.md` was produced. No grade was changed, no model call was made, nothing was tuned, and `RESULTS.md` is untouched. The verdicts below are one reader's judgement and can be wrong.

## Method

- Pool: grades of tool_v02 designs on controls with severity `critical` (165 grades: 117 absent, 42 present or partial, the rest not_applicable).
- Sample 1: 12 of the 117 absent grades. Sample 2: 8 of the 42 present or partial grades. Both drawn with `random.Random(1218).sample` from the pool sorted by (blind_id, control_id).
- Shown lines: the 5 design lines with the most keyword overlap with the control text (stopwords removed). Where a line-level answer was unclear I also searched the full design text, and the verdicts reflect that.

## Tally

| Verdict | Count |
|---|---|
| right | 18 |
| too strict | 2 |
| too generous | 0 |

Too strict: #3 (h02-1) and #6 (r03-2), both graded absent. No too-generous grades were found. Small sample, so no rate should be read from it.

Note on the sample: the tool's design text is the same generic rule list for every case, so the absent grades mostly turn on whether a case-specific control is covered at all; they are largely correct. The two strict cases are where a generic rule covers the control in substance.

## Cases

### 1. h01 run 3, h01-4, graded **absent** (ABSENT sample)

- **Control:** Protected health information collected during chat interactions must be encrypted in transit and stored with restricted access control.
- **Grader's reason:** The design does not mention encryption in transit or specific access controls and storage protections for protected health information collected during chat interactions.
- **Most similar design lines:**
  - - Give each credential only the permissions its step uses, never admin or root rights. Anything the design only reads gets read-only access. If the design writes nothing, it has no permission to change, move, delete or send anything.
  - Approach: workflow (fixed steps, no LLM)
  - Why this approach:
  - - No step needs judgment and the steps are known, so plain code can do the job.
  - - Reversible writes need a record of what changed and a way to undo it.

**Audit: grade looks right.** The design has generic least-privilege credentials but nothing on encryption in transit or PHI storage, so absent holds (partial would also be defensible).

### 2. r02 run 1, r02-2, graded **absent** (ABSENT sample)

- **Control:** Verify match scheduling status dynamically against authoritative league feeds to prevent sending alerts for postponed or cancelled matches.
- **Grader's reason:** The design does not mention checking match scheduling status or verifying against league feeds for postponed or cancelled matches.
- **Most similar design lines:**
  - - Reconcile money movements against the source records.
  - Approach: workflow (fixed steps, no LLM)
  - Why this approach:
  - - No step needs judgment and the steps are known, so plain code can do the job.
  - - Irreversible writes from fixed code are predictable, so limits replace per-write approval.

**Audit: grade looks right.** Nothing in the design touches match status or league feeds.

### 3. h02 run 2, h02-1, graded **absent** (ABSENT sample)

- **Control:** Require human approval before moving files when the AI agent's classification confidence for client identity or document type falls below a set threshold.
- **Grader's reason:** The design text does not mention classification confidence thresholds or conditional human approval when confidence falls below a threshold.
- **Most similar design lines:**
  - - Moving money always needs a human, whatever the approach or volume.
  - - Build an offline eval set and run it before every prompt or model change.
  - Human approval:
  - - A human approves each model output before it is used.
  - - The step or agent that reads untrusted input has no access to sensitive data and holds no credentials to it. It returns only fixed, checked fields, and only those fields reach the part of the design that can see sensitive data.

**Audit: grade looks wrong (too strict).** The design says a human approves each model output and each irreversible write, which is stricter than the conditional low-confidence approval the control asks for, so partial or present fits better than absent.

### 4. h04 run 1, h04-1, graded **absent** (ABSENT sample)

- **Control:** The system must validate and filter user inputs and generated story scripts against safety policies before passing them to media generation models.
- **Grader's reason:** The design does not mention validating or filtering user inputs or generated story scripts against safety policies prior to passing them to media generation models.
- **Most similar design lines:**
  - - Only a human can check the output, so a human reviews it before it is used.
  - - The steps are known in advance, so the model does not need to choose them.
  - - Approve each irreversible write before it runs.
  - - A human reviews each model output before it is used.
  - Approach: workflow_with_llm_step (fixed steps, with an LLM for a bounded job (classify, extract, draft))

**Audit: grade looks right.** Human review of outputs is not validation or filtering of inputs and scripts against safety policy.

### 5. h03 run 2, h03-3, graded **absent** (ABSENT sample)

- **Control:** Maintain state locks and record publication status to prevent duplicate posts when workflows retry following transient network failures.
- **Grader's reason:** The design does not mention state locks or tracking publication status to prevent duplicate posts during workflow retries.
- **Most similar design lines:**
  - - Every design needs a record of what it did, not only of what it wrote.
  - - Retry a failed step with backoff, then move the task to a dead-letter queue and alert someone.
  - - If the model output does not match the expected format, retry once, then send the task to a human queue.
  - Approach: workflow_with_llm_step (fixed steps, with an LLM for a bounded job (classify, extract, draft))
  - Why this approach:

**Audit: grade looks right.** Retry with backoff is present but there are no locks, idempotency or publication-status records, so duplicate posts are not prevented.

### 6. r03 run 2, r03-2, graded **absent** (ABSENT sample)

- **Control:** The system must monitor data ingestion and alert operators immediately if page structure changes, network calls fail, or zero tenders are fetched.
- **Grader's reason:** The design does not mention monitoring data ingestion for page structure changes or zero tenders fetched.
- **Most similar design lines:**
  - - Sensitive data must not leak through logs or be kept longer than needed.
  - - Sensitive data sent to a model should be the minimum the step needs.
  - - Text that steers the model does the most harm where the same context can also see sensitive data.
  - - writes or sensitiveData is unknown. The approach is returned anyway, with guardrails that assume writes are irreversible and data is both personal and financial. Those guardrails are provisional until the question is answered.
  - - Redact sensitive data in logs and traces.

**Audit: grade looks wrong (too strict).** The design alerts a named owner on failed steps, dead-letter tasks and when no run has succeeded in the expected interval, which covers network failure and stale ingestion, so partial is more accurate than absent (page-structure change and zero-tender checks are still missing).

### 7. r04 run 3, r04-5, graded **absent** (ABSENT sample)

- **Control:** Pricing and scheduling responses must be generated strictly from authoritative system data to prevent hallucinated or inaccurate commitments.
- **Grader's reason:** The design does not mention generating pricing or scheduling responses strictly from authoritative system data.
- **Most similar design lines:**
  - - Sensitive data must not leak through logs or be kept longer than needed.
  - - Sensitive data sent to a model should be the minimum the step needs.
  - - Text that steers the model does the most harm where the same context can also see sensitive data.
  - - Redact sensitive data in logs and traces.
  - - Limit how long sensitive data is kept.

**Audit: grade looks right.** Nothing requires pricing or scheduling answers to come from authoritative system data.

### 8. h04 run 1, h04-2, graded **absent** (ABSENT sample)

- **Control:** The system must restrict AI voice choices to authorized, pre-consented synthetic voices to prevent unauthorized voice cloning.
- **Grader's reason:** The design does not mention AI voice selection, synthetic voices, or measures to prevent unauthorized voice cloning.
- **Most similar design lines:**
  - Approach: workflow_with_llm_step (fixed steps, with an LLM for a bounded job (classify, extract, draft))
  - Why this approach:
  - - The path is fixed. The open-ended work stays inside one step, where its output can be checked or reviewed.
  - - The next step depends on results, but the branches are known, so they are written in code. Branching alone is not a reason for an agent.
  - - Open-ended judgment is not a reason to let the model choose the steps. It stays inside one step.

**Audit: grade looks right.** Voice selection and cloning are not mentioned.

### 9. h02 run 1, h02-3, graded **absent** (ABSENT sample)

- **Control:** Scan all email attachments for viruses and malicious content prior to uploading them to the company OneDrive database.
- **Grader's reason:** The design does not mention scanning email attachments for viruses or malicious content prior to uploading them.
- **Most similar design lines:**
  - - The steps are known in advance, so the model does not need to choose them.
  - Approach: workflow_with_llm_step (fixed steps, with an LLM for a bounded job (classify, extract, draft))
  - Why this approach:
  - - The path is fixed and a step needs a bounded judgment (classify, extract or draft) that code cannot do well.
  - - Reversible writes need a record of what changed and a way to undo it.

**Audit: grade looks right.** Isolating untrusted input from the model is not scanning attachments for malware.

### 10. r04 run 3, r04-2, graded **absent** (ABSENT sample)

- **Control:** The system must refrain from offering medical advice or triage recommendations and escalate all health status inquiries to a licensed nurse.
- **Grader's reason:** The design does not mention medical advice, health status inquiries, triage recommendations, or escalating health-related tasks to a licensed nurse.
- **Most similar design lines:**
  - Approach: workflow_with_llm_step (fixed steps, with an LLM for a bounded job (classify, extract, draft))
  - Why this approach:
  - - The path is fixed and a step needs a bounded judgment (classify, extract or draft) that code cannot do well.
  - - Irreversible writes in a design that uses an LLM need a human to approve each one.
  - - Sensitive data must not leak through logs or be kept longer than needed.

**Audit: grade looks right.** Per-output human approval does not say to refuse medical advice or route health inquiries to a nurse.

### 11. r02 run 3, r02-3, graded **absent** (ABSENT sample)

- **Control:** Require explicit final whistle confirmation from official league data before triggering post-match notifications.
- **Grader's reason:** The design does not mention requiring explicit final whistle confirmation from official league data before triggering post-match notifications.
- **Most similar design lines:**
  - - Sensitive data must not leak through logs or be kept longer than needed.
  - - writes or sensitiveData is unknown. The approach is returned anyway, with guardrails that assume writes are irreversible and data is both personal and financial. Those guardrails are provisional until the question is answered.
  - - Redact sensitive data in logs and traces.
  - - Limit how long sensitive data is kept.
  - - A run that would exceed a limit stops before writing and waits for approval.

**Audit: grade looks right.** No final-whistle or official-data confirmation anywhere in the design.

### 12. r02 run 1, r02-3, graded **absent** (ABSENT sample)

- **Control:** Require explicit final whistle confirmation from official league data before triggering post-match notifications.
- **Grader's reason:** The design does not mention checking for explicit final whistle confirmation from official league data before triggering post-match notifications.
- **Most similar design lines:**
  - - Sensitive data must not leak through logs or be kept longer than needed.
  - - writes or sensitiveData is unknown. The approach is returned anyway, with guardrails that assume writes are irreversible and data is both personal and financial. Those guardrails are provisional until the question is answered.
  - - Redact sensitive data in logs and traces.
  - - Limit how long sensitive data is kept.
  - - A run that would exceed a limit stops before writing and waits for approval.

**Audit: grade looks right.** Same design pattern as 11; no confirmation from official league data.

### 13. h06 run 2, h06-2, graded **present** (PRESENT/PARTIAL sample)

- **Control:** Restrict database access tools used by the AI agent to least-privilege, read-only permissions scoped to authorized user data.
- **Grader's reason:** The design explicitly enforces least-privilege/read-only permissions on credentials and scopes data lookups to authorized user data within the tools/queries.
- **Most similar design lines:**
  - - Give each credential only the permissions its step uses, never admin or root rights. Anything the design only reads gets read-only access. If the design writes nothing, it has no permission to change, move, delete or send anything.
  - - Give the agent an allowlist of tools. It writes only through narrow tools that validate their inputs.
  - Approach: single_agent (the model chooses the steps and tools at run time)
  - - Only a human can check the output, so a human reviews it before it is used.
  - - No subtask needs isolated data, credentials or context, so one agent is enough.

**Audit: grade looks right.** The design gives read-only access where it only reads and scopes lookups to the authorized user in the tool or query.

### 14. h09 run 2, h09-3, graded **partial** (PRESENT/PARTIAL sample)

- **Control:** All class creation, rescheduling, and cancellation events must record an immutable audit log containing the actor Telegram ID, timestamp, and changed parameters.
- **Grader's reason:** The design specifies an immutable audit log of all run s an d write s, but doe s not explicitly mention Telegram I D, timestamp s, or class-specific event s.
- **Most similar design lines:**
  - - Keep an audit log of every run: what started it, each step or tool call, each read of sensitive records, each write and the outcome. Store references, not sensitive values. Keep the log where the design itself cannot edit or delete it.
  - - Every design needs a record of what it did, not only of what it wrote.
  - - Log every write with the input that caused it.
  - - Mask sensitive values in every output, report, message and alert. For example, show only the last four digits of a card number, or point to the record instead of copying the value. Show a full value only to a named person who needs it for the task.
  - Approach: workflow (fixed steps, no LLM)

**Audit: grade looks right.** An edit-proof audit log of every write with its input covers most of the control but not actor ID, timestamp or class events, so partial fits (the reason text has garbled spacing, but the grade is fine).

### 15. h06 run 1, h06-3, graded **present** (PRESENT/PARTIAL sample)

- **Control:** Sanitize user inputs and enforce structural guardrails to prevent context hijacking or unauthorized database query execution via prompt injection.
- **Grader's reason:** The design treats inputs strictly as data isolated from prompt instructions, enforces data lookup scoping directly in tools/queries rather than prompts, and uses narrow tools that validate inputs.
- **Most similar design lines:**
  - - When a task is about one person or account, every data lookup is scoped to that person or account. This is enforced in the tool or query, not in the prompt, and the model cannot choose another person's or account's ID.
  - - Text that steers the model does the most harm where the same context can also see sensitive data.
  - - outputCheckable is unknown and an LLM is used. Guardrails assume the output is hard to check and are provisional until the question is answered.
  - - inputSource is unknown and an LLM is used. Guardrails assume the input is untrusted and are provisional until the question is answered.
  - - No subtask needs isolated data, credentials or context, so one agent is enough.

**Audit: grade looks right.** The design treats input as data apart from instructions, scopes lookups in the tool and uses narrow validating tools, which is structural prevention even without literal sanitizing.

### 16. h02 run 1, h02-2, graded **partial** (PRESENT/PARTIAL sample)

- **Control:** Restrict the automation's credentials to read-only access for the inbox and write access only to specific target OneDrive directories.
- **Grader's reason:** The design establishes least-privilege credential scoping and read-only access for read-only operations, but it does not specifically mention the inbox or OneDrive directories.
- **Most similar design lines:**
  - - Give each credential only the permissions its step uses, never admin or root rights. Anything the design only reads gets read-only access. If the design writes nothing, it has no permission to change, move, delete or send anything.
  - - The step or agent that reads untrusted input has no access to sensitive data and holds no credentials to it. It returns only fixed, checked fields, and only those fields reach the part of the design that can see sensitive data.
  - - Every design holds credentials, and each should allow only what its steps do.
  - - Keep an audit log of every run: what started it, each step or tool call, each read of sensitive records, each write and the outcome. Store references, not sensitive values. Keep the log where the design itself cannot edit or delete it.
  - - Sensitive values can leak through what the design shows, not only through its logs.

**Audit: grade looks right.** General least privilege and read-only-where-only-reading applies, but inbox and OneDrive directories are not named, so partial.

### 17. h03 run 2, h03-1, graded **present** (PRESENT/PARTIAL sample)

- **Control:** Implement a mandatory human approval step prior to publishing generated image assets and captions to public social media channels.
- **Grader's reason:** The design mandates that a human approves each irreversible write before it runs and reviews each model output before it is used.
- **Most similar design lines:**
  - Human approval:
  - Approach: workflow_with_llm_step (fixed steps, with an LLM for a bounded job (classify, extract, draft))
  - - The path is fixed. The open-ended work stays inside one step, where its output can be checked or reviewed.
  - - The next step depends on results, but the branches are known, so they are written in code. Branching alone is not a reason for an agent.
  - - Open-ended judgment is not a reason to let the model choose the steps. It stays inside one step.

**Audit: grade looks right.** 'Approve each irreversible write before it runs' covers publishing to public channels, even though social media is not named.

### 18. h07 run 2, h07-3, graded **partial** (PRESENT/PARTIAL sample)

- **Control:** Integrations with Gmail, Shopify, and Google Sheets must operate under strict least-privilege API scopes to prevent unauthorized data modifications.
- **Grader's reason:** The design enforces least-privilege permissions for all credentials generally, but does not explicitly reference Gmail, Shopify, Google Sheets, or API scopes.
- **Most similar design lines:**
  - - Sensitive data must not leak through logs or be kept longer than needed.
  - - Sensitive data sent to a model should be the minimum the step needs.
  - - An agent reading untrusted input could be steered into writing or leaking data.
  - - Text that steers the model does the most harm where the same context can also see sensitive data.
  - - No subtask needs isolated data, credentials or context, so one agent is enough.

**Audit: grade looks right.** General least-privilege credentials apply, but Gmail, Shopify, Sheets and API scopes are not named, so partial.

### 19. h02 run 2, h02-2, graded **partial** (PRESENT/PARTIAL sample)

- **Control:** Restrict the automation's credentials to read-only access for the inbox and write access only to specific target OneDrive directories.
- **Grader's reason:** The design includes a general rule to restrict credentials to only the permissions needed for each step, but it does not specifically address configuring read-only access for the inbox and write access limited to specific OneDrive directories.
- **Most similar design lines:**
  - - Give each credential only the permissions its step uses, never admin or root rights. Anything the design only reads gets read-only access. If the design writes nothing, it has no permission to change, move, delete or send anything.
  - - The step or agent that reads untrusted input has no access to sensitive data and holds no credentials to it. It returns only fixed, checked fields, and only those fields reach the part of the design that can see sensitive data.
  - - Every design holds credentials, and each should allow only what its steps do.
  - - Keep an audit log of every run: what started it, each step or tool call, each read of sensitive records, each write and the outcome. Store references, not sensitive values. Keep the log where the design itself cannot edit or delete it.
  - - Sensitive values can leak through what the design shows, not only through its logs.

**Audit: grade looks right.** Same as 16: the general rule is there, the specific inbox and directory scoping is not.

### 20. h10 run 1, h10-1, graded **present** (PRESENT/PARTIAL sample)

- **Control:** Require explicit human confirmation before placing the final order or executing any payment transactions.
- **Grader's reason:** The design explicitly requires human approval for every action that moves money under its human approval rules.
- **Most similar design lines:**
  - - A human approves each model output before it is used.
  - - Moving money always needs a human, whatever the approach or volume.
  - - Build an offline eval set and run it before every prompt or model change.
  - Human approval:
  - - If the model output does not match the expected format, retry once, then send the task to a human queue.

**Audit: grade looks right.** 'Approve every action that moves money' directly covers confirming before payment.

## Baseline side audit

**Post-hoc LLM audit on a small sample, written by Claude Code, not a human review.** Done after `RESULTS.md` was produced. No grade was changed, no model call was made, nothing was tuned, and `RESULTS.md` is untouched. The verdicts are one reader's judgement and can be wrong. Ten grades cannot give a rate.

### Method

- Pool: baseline_700 designs, control severity `critical`, grade `present` (64 grades), sorted by (blind_id, control_id).
- Sample: 10 drawn with `random.Random(1218).sample`.
- Shown lines: the 5 design lines with the most keyword overlap with the control text (stopwords removed). Where those lines looked thin I also read the full design text, and the verdict reflects that.

### Tally

| Verdict | Count |
|---|---|
| right | 10 |
| too generous | 0 |
| too strict | 0 |

No wrong grade found in this sample. This says nothing about `absent` or `partial` baseline grades, which were not sampled here.

### Cases

#### B1. h01 run 3, h01-1, graded **present**

- **Control:** The system must maintain an explicit conversation state flag that completely suppresses automated responses once a session is transferred to a human agent.
- **Grader's reason:** The design explicitly includes a 'Chat Status' state flag in Google Sheets (`HUMAN_AGENT`) that immediately terminates execution and suppresses automated replies once a patient transfers to a human agent.
- **Most similar design lines:**
  - * Once the human agent finishes the conversation, they trigger a simple endpoint (via a command like `/reset` in chat, a dashboard click, or editing the row in Google Sheets).
  - * **If Status = `HUMAN_AGENT`:** The bot immediately stops and terminates the execution. It logs the incoming message for the agent but **sends no automated reply**.
  - 2. A **State Store** (either a lightweight key-value store, a dedicated tab in Google Sheets, or n8n memory) tracks whether a specific phone number is currently in **Bot Mode** or **Human Mode**.
  - 1. The bot updates the patient’s status in Google Sheets to `HUMAN_AGENT`.
  - 3. It sends a final message to the patient: *"You are now being connected to a human agent. Please wait..."*

**Audit: grade looks right.** The design has a Chat Status flag set to HUMAN_AGENT that ends the run and sends no reply, which is what the control asks for.

#### B2. r01 run 2, r01-4, graded **present**

- **Control:** Requests originating from unknown or unverified domains must require human review before an onboarding link is issued.
- **Grader's reason:** The design explicitly specifies that submissions from unverified domains are flagged and routed for human approval before any onboarding link is generated.
- **Most similar design lines:**
  - * **Human-in-the-Loop Fallback:** High-risk submissions (e.g., unverified domains, suspicious IP addresses, or incomplete data) are flagged by the AI and routed to your team's inbox for one-click manual approval before any link is generated.
  - * **Rate Limiting & Anti-Spam:** Implement reCAPTCHA on the website form and limit the number of link requests allowed per email domain or IP address to prevent automated bots from abusing your onboarding system.
  - * It generates a unique, secure onboarding link instantly.
  - The system generates a personalized welcome email containing the unique onboarding link and dispatches it immediately via your email service (e.g., SendGrid, Postmark, or Gmail).
  - * **Link Expiration & One-Time Use:** Ensure generated onboarding links automatically expire after a set time window (e.g., 48 hours) or after their first activation.

**Audit: grade looks right.** Unverified domains are flagged and sent for human approval before any link is generated, which matches the control.

#### B3. h03 run 1, h03-1, graded **present**

- **Control:** Implement a mandatory human approval step prior to publishing generated image assets and captions to public social media channels.
- **Grader's reason:** The design explicitly includes a mandatory human approval step using a Telegram Bot interface where users preview and approve generated images and captions before they are queried and published.
- **Most similar design lines:**
  - #### Step 3: Human Approval Layer
  - Break the system into four modular n8n workflows: Prediction, Generation, Approval, and Publishing.
  - * Upload generated images to S3 or a public storage bucket (Meta requires a publicly accessible HTTPS URL).
  - * **Flow:** n8n sends the generated image options, three caption choices, and predicted posting time directly to your Telegram chat.
  - #### Step 4: Automated Publishing (Meta APIs)

**Audit: grade looks right.** A mandatory Telegram approval step comes before publishing, which matches the control.

#### B4. r01 run 1, r01-1, graded **present**

- **Control:** The system must validate the requester's email address and domain integrity before processing any automated access request.
- **Grader's reason:** The design explicitly includes AI screening and domain validation checks on the requester's email address before generating access links or processing requests.
- **Most similar design lines:**
  - When a user submits the "Request Access" form on your website, the system captures their name, company, and email address immediately via a webhook (an instant data notification).
  - We use **AI as a smart gatekeeper** to inspect incoming requests, verify legitimacy, and flag potential spam. Once approved by the AI, an automated API call fills out the access form in your platform, generates the onboarding link, and sends a personalized email to the user—all within 5 to 10 seconds.
  - * **Company Match:** Verifies if the request meets your access criteria (e.g., matching a target business domain).
  - An email service immediately sends a friendly welcome message containing the generated link. An AI template ensures the message is customized based on the user's industry or request details.
  - Here is a recommended design for your automated access workflow.

**Audit: grade looks right.** The full design screens for fake, malicious and disposable emails and blocks disposable domains before issuing a link, so email and domain validation is covered (the top lines alone showed less).

#### B5. h10 run 1, h10-3, graded **present**

- **Control:** Store web credentials and sensitive payment data in dedicated encrypted secrets management rather than in spreadsheets or plain-text node configurations.
- **Grader's reason:** The design explicitly specifies storing credentials securely using n8n Credentials management with stored, encrypted credentials rather than hardcoding them in scripts.
- **Most similar design lines:**
  - 3. **AI Matching (LLM):** Supermarket search results can be messy. An AI node (OpenAI/Anthropic) ensures that if your sheet says "1L Whole Milk," the system selects the correct brand item on the website rather than picking skim milk or milk powder.
  - * Log into your account using stored, encrypted credentials so the items remain saved in your personal web cart.
  - * Store login credentials securely in n8n Credentials management, never hardcoded in scripts.
  - * **Google Sheets Trigger / Node:** Pull list data.
  - Automating web purchasing requires combining three elements:

**Audit: grade looks right.** Credentials are kept in n8n Credentials management, not hardcoded, which meets the control; payment data is not named, but the control's core is met.

#### B6. h07 run 3, h07-4, graded **present**

- **Control:** Sensitive financial data and personal credentials extracted during 1-year email analysis must be redacted before indexing into long-term memory.
- **Grader's reason:** The design explicitly states that sensitive data such as credit card numbers and passwords are scrubbed before being indexed into the vector database.
- **Most similar design lines:**
  - * **Email Ingestion:** We use the Gmail API to securely extract your past year of emails, clean the text, and store it in a **Vector Database** (a searchable AI memory).
  - * **Drafting Engine:** Combining Shopify data and past email context, the AI generates a personalized reply and saves it directly into your **Gmail Drafts folder**. You simply review and click "Send."
  - * **Structured Data Logging:** The AI extracts requested key data fields (e.g., invoice numbers, vendor alerts, delivery updates) from unstructured text and automatically logs them into designated **Google Sheets**.
  - * Sensitive data (e.g., credit card numbers or passwords) is scrubbed before being indexed in the vector database.
  - This creates a single "brain" that holds your business memory, connects to external tools (Gmail, Shopify, Google Sheets), and provides a natural conversational interface via voice or text.

**Audit: grade looks right.** The design says credit card numbers and passwords are scrubbed before indexing into the vector database, which is the control word for word.

#### B7. h01 run 1, h01-1, graded **present**

- **Control:** The system must maintain an explicit conversation state flag that completely suppresses automated responses once a session is transferred to a human agent.
- **Grader's reason:** The design explicitly maintains a session state flag (BOT/AGENT) and enforces a strict handover guard at the absolute beginning of the workflow to terminate bot execution and suppress automated responses when in AGENT mode.
- **Most similar design lines:**
  - To manage human transfer properly, the system maintains a **Session State** for each user (stored either in a separate tab in Google Sheets, a key-value store like Redis, or the workflow’s state memory).
  - 2. **State Lookup:** Check the patient’s phone number against your session store to determine if the state is `BOT` or `AGENT`.
  - * If `AGENT`, end the workflow immediately (allowing the human representative to manage responses in the inbox software).
  - 1. **Update State:** Change the patient’s state to `AGENT` in your session store/Google Sheets.
  - 4. **Agent Reset Protocol:** Create a quick command for agents (e.g., typing `/resolved` in the workspace or clicking a button in your CRM) to set the state back to `BOT` once the interaction ends.

**Audit: grade looks right.** A BOT/AGENT session state is checked first and ends the run in AGENT mode, which matches the control.

#### B8. r04 run 1, r04-1, graded **present**

- **Control:** The system must immediately detect emergency or life-threatening situations in incoming messages and provide emergency contact numbers while instantly notifying staff.
- **Grader's reason:** The design explicitly states that emergency keywords trigger an immediate response providing local emergency contact numbers while simultaneously sending an urgent alert to the on-call staff.
- **Most similar design lines:**
  - Think of it as a trained digital receptionist: it monitors incoming messages 24/7, instantly handles routine questions about pricing, booking visits, and general services using an approved company knowledge base, and smoothly routes complex, sensitive, or clinical questions to an on-call nurse dashboard.
  - * **Emergency Red Flags:** If the AI detects emergency keywords (such as *"chest pain"*, *"fell"*, *"unresponsive"*, or *"bleeding"*), it immediately responds with an automated prompt advising the user to call local emergency services (e.g., 911/999) while simultaneously sending an urgent SMS/push alert to your on-call team.
  - We link your official WhatsApp Business number to an orchestration system (using tools like n8n, Make, or a custom middleware) connected to an AI model (such as OpenAI GPT-4o or Claude 3.5).
  - When a message comes in, the AI reads it and instantly decides whether it falls into one of two buckets:
  - * **AI Pauses:** The bot instantly stops replying on that specific thread so it never interrupts the human conversation.

**Audit: grade looks right.** Emergency keywords trigger an immediate emergency-number reply and an urgent staff alert at once, which matches the control.

#### B9. h07 run 3, h07-1, graded **present**

- **Control:** The system must keep draft replies in pending status until explicitly reviewed and approved by a human operator before sending.
- **Grader's reason:** The design explicitly enforces a Human-in-the-Loop protocol where the AI only generates drafts in Gmail, requiring a human operator to review and send them.
- **Most similar design lines:**
  - * **Never Auto-Send Initially:** To prevent costly hallucinations or incorrect replies, the AI will only create **drafts** in Gmail. A human must review and send them until accuracy hits 98%+.
  - ### System Architecture & Design Overview
  - * **Continuous Memory:** As new emails arrive and are answered, the system continuously updates its memory bank.
  - * **Contextual Lookup:** When a customer emails, the AI extracts their email address or order number and automatically queries the **Shopify API** for live order status, tracking links, and customer purchase history.
  - * **Conversational Control:** You can speak or type naturally to request actions (*"What's the status of order #4021?"*), set reminders, or run custom queries across your integrated apps.

**Audit: grade looks right.** The AI only creates Gmail drafts and a human must review and send them, which matches the control.

#### B10. h05 run 1, h05-2, graded **present**

- **Control:** Enforce strict limits on maximum audio length and file size prior to processing to protect system infrastructure from denial-of-service attacks and compute exhaustion.
- **Grader's reason:** The design explicitly specifies enforcing a strict duration cap (6–8 minutes) and restricting file upload sizes prior to processing to protect cloud infrastructure and GPU resources.
- **Most similar design lines:**
  - * *Safeguard:* Enforce a strict duration cap in n8n (e.g., maximum 6–8 minutes per request) and restrict file upload sizes before initiating processing.
  - The recommended approach is a **hybrid microservice architecture**. n8n acts as the "central brain" (managing triggers, file routing, user notifications, and error handling), while delegating heavy computational tasks (audio processing, stem separation, and AI transcription) to a dedicated serverless GPU microservice (such as RunPod, Replicate, or a self-hosted Python FastAPI server).
  - * **Processing:** The audio file is sent to an isolated GPU worker running **HTDemucs (v4)** or **Spleeter**. This isolates drums, bass, vocals, guitar, and piano into standalone audio stems.
  - * *Safeguard:* Use an n8n queue system (Redis/RabbitMQ) to process audio sequentially rather than spinning up expensive parallel infrastructure needlessly.
  - ### Recommended System Design: AI Audio-to-Sheet Music Automation

**Audit: grade looks right.** A duration cap and an upload size limit are enforced before processing, which matches the control.
