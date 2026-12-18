# Labelling task: how would you build it?

Thank you for helping. You will read short descriptions of tasks that someone wants to automate.
For each one you say how you would build it, and what the description tells you about it.

Please work alone and from your own judgment. Apart from opening the post link where a row has one (see
below), do not look anything up, do not ask an AI assistant, and do not discuss the descriptions with
anyone until everyone has finished. There are no trick questions.
If you are unsure, say so in the `notes` column.

## Rows with a post link

Some rows start with `Post:` and a link, followed by `Excerpt:`. The description is a forum post, and the
excerpt is only its opening. For these rows:

- Open the link and read the original post, the first message of the page.
- Read only that post. Ignore every reply and any comment below it. Do not use them to decide anything.
- Imagine the questions are put to the person who wrote the original post, and answer from what that post says.
- If the row also says the excerpt is a paraphrase, trust the live post over the excerpt wherever they differ.

## What to do

You get a spreadsheet, `template.csv`, with one row per task. For each row do two things.

### A. Choose a design

Write one of these exact words in `recommended_design`:

| Write | Meaning |
|---|---|
| `workflow` | fixed steps, no LLM |
| `workflow_with_llm_step` | fixed steps, with an LLM for a bounded job (classify, extract, draft) |
| `single_agent` | the model chooses the steps and tools at run time |
| `multi_agent` | separate agents with separate contexts or permissions |

(An LLM is a large language model, the kind of AI behind chat assistants.)

Or write `need_more_information` if you could not choose without asking the person who wrote the
description something that would change your answer. In that case, in `needed_questions` write the names
of the fields below that you would ask about, separated by spaces, for example `judgment writes`.
If you chose a design, leave `needed_questions` empty.

### B. Fill in the questionnaire

For each field below, write one of its options, but only where the description states it. If the
description does not say, write `unknown`. Do not guess from what is usual or likely. If the description
says it in other words, that counts as stated. Imagine the questions are put to the person who wrote the task.

- **`stepsKnownInAdvance`**: Can you list the steps before the task starts?
  Options: `yes`, `mostly`, `no`, `unknown`.
  yes: the same steps every time, maybe with known branches. mostly: a known path covers most cases, with rare exceptions. no: the steps depend on the situation and cannot be listed up front.
- **`judgment`**: Does any step need judgment that code cannot do with fixed rules?
  Options: `none`, `bounded`, `open_ended`, `unknown`.
  none: rules, lookups and calculations are enough. bounded: a narrow job with a clear output, like classify, extract or draft. open_ended: work with no single right answer, like research, writing a report or planning.
- **`nextStepDependsOnResults`**: Does the next step depend on what the previous step returned?
  Options: `yes`, `no`, `unknown`.
  yes: you only know what to do next after seeing a result, like a search that leads to another search. no: the path can be chosen from the input alone.
- **`separableSubtasks`**: Does the task split into subtasks that must be kept apart?
  Options: `none`, `shared_access`, `needs_isolation`, `unknown`.
  none: one task. shared_access: subtasks exist but may see the same data and use the same credentials, even if they use different tools. needs_isolation: one subtask must not see another's data or hold its credentials, or needs its own context.
- **`writes`**: Does the task change anything outside itself?
  Options: `none`, `reversible`, `irreversible`, `unknown`.
  none: read only. reversible: it writes, and you can undo it (a draft, a label, a record you can restore). irreversible: it cannot be undone (sent email, payment, deletion, a public post).
- **`sensitiveData`**: Does the task handle personal or financial data?
  Options: `none`, `personal`, `financial`, `both`, `unknown`.
  none, personal (names, contacts, health, anything about a person), financial (accounts, payments, money movement) or both.
- **`inputSource`**: Does the input come from people or systems you do not control?
  Options: `trusted`, `untrusted`, `unknown`.
  trusted: your own systems and staff. untrusted: emails, web pages, user uploads or anything an outsider can write into.
- **`outputCheckable`**: How can you tell if the output is right?
  Options: `automatically`, `by_human`, `hard_to_check`, `unknown`.
  automatically: a schema, test or rule can check it. by_human: a person can check it quickly. hard_to_check: even a person needs a lot of effort or time to tell.
- **`volumePerDay`**: Roughly how many times a day does the task run?
  Options: a number, or `unknown`.
  A number. An estimate is fine. Leave as unknown if you have no idea.

For `volumePerDay`, write a number only if the description gives or clearly implies one ("every night" is 1).
Otherwise write `unknown`.

## How to fill in the cells

- Do not change `case_id` or `description`. Do not add or delete rows.
- Every field column needs an answer. `unknown` is an answer; an empty cell is not.
- Write options as shown above, for example `open_ended`. Capital letters do not matter.
- `notes` is free text. Use it for anything you want to tell us, such as why you were unsure.
- Save as CSV (UTF-8). Commas or semicolons as separators are both fine.

Send the finished file back to the person who gave it to you.
