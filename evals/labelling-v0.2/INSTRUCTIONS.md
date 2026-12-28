# Labelling task: how would you build it?

Thank you for helping. You will read forum posts by people who want to automate something. For each
post you say how you would build it, and what the post tells you about the task.

You need two things: this page, and a spreadsheet file with one post per row. You do not need any other
information. You do not have to be a programmer, but you should be comfortable reading about automation.

## Before you start

- **Work alone.** Do not discuss the posts with anyone until you are told that everyone has finished.
- **Do not ask an AI assistant,** and do not let one summarize or translate a post for you.
- **Do not look up the project** this is for, or anything it has published. If you have already seen what it
  answers for tasks like these, or you work on it, please say so now and do not continue.
- **There are no trick questions.** We want your own judgment, not the answer you think we want.
- **Take breaks.** Quality matters more than speed.

## Words used here

- **Workflow:** a fixed series of steps that a computer runs.
- **Model:** a large language model (LLM), the kind of AI behind chat assistants.
- **Tools:** things a model can use while it works, such as a search, a database or a program it can run.
- **Agent:** a model that chooses for itself which tools to use and what to do next.

## For each row

1. Open the link in the `description` column.
2. Read **only the first message** on that page. Ignore all replies, even if they contain a solution.
3. Decide whether it describes a task to automate (Part A).
4. Choose a design (Part B).
5. Answer the ten questions (Part C).
6. Go to the next row. Please keep the order of the rows.

Answer as if you could ask the author nothing. Use what the message says, not what is usual.

### Part A. Is it a task?

Many posts ask for help with something that is already half built. That is fine. Label **the task the
author wants to automate**, not the error they ask about. If the author describes their own design, for
example "my agent does this", do not simply copy it. Say how **you** would build that task.

Write `not_a_task` in `recommended_design` if:

- the post does not say what should be automated, for example a question about a price or a login problem
- the page is gone, or you cannot read its language

Then leave the other cells of that row empty, say why in `notes` in a few words, and go to the next row.

### Part B. Choose a design

Write one of these exact words in `recommended_design`:

| Write | Meaning | Example |
|---|---|---|
| `workflow` | fixed steps, no LLM | Every night, copy the day's sales from the till system into a spreadsheet. |
| `workflow_with_llm_step` | fixed steps, with an LLM for a bounded job (classify, extract, draft) | When a support email arrives, let a model pick one of six topics, then file the email under that topic. |
| `workflow_with_agent_step` | fixed steps, where one step is a bounded agent: a model that calls tools in a loop until a check passes or a limit is hit | When a new book is added to the library, let a model look through several catalogues until it finds the right entry, then save the record and print the shelf label. |
| `single_agent` | the model chooses the steps and tools at run time | Find out why our online sales dropped last month, looking wherever the clues lead. |
| `multi_agent` | separate agents with separate contexts or permissions | Prepare a merger file, where the part that reads the legal papers must never see the salary data. |

If you could not choose without asking the author something that would change your answer, write
`need_more_information`. Then write in `needed_questions` which of the ten questions in Part C you would
ask, using their names with spaces between them, for example `judgment writes`. If you chose a design,
leave `needed_questions` empty.

### Part C. Answer the ten questions

Fill in every one of the ten columns, also when you wrote `need_more_information`.

- Write an option only if the message says it. Saying it in other words counts.
- If the message does not say, write `unknown`. `unknown` is a good answer. An empty cell is not.
- Answer each question on its own. Do not change your design to fit your answers, or your answers to fit
  your design.

**1. `stepsKnownInAdvance`**

Can you list the steps before the task starts?

- Write: `yes`, `mostly`, `no`, `unknown`
- Help: yes: the same steps every time, maybe with known branches. mostly: a known path covers most cases, with rare exceptions. no: the steps depend on the situation and cannot be listed up front.

**2. `judgment`**

Does any step need judgment that code cannot do with fixed rules?

- Write: `none`, `bounded`, `open_ended`, `unknown`
- Help: none: rules, lookups and calculations are enough. bounded: a narrow job with a clear output, like classify, extract or draft. open_ended: work with no single right answer, like research, writing a report or planning.

**3. `nextStepDependsOnResults`**

Does the next step depend on what the previous step returned?

- Write: `yes`, `no`, `unknown`
- Help: yes: you only know what to do next after seeing a result, like a search that leads to another search. no: the path can be chosen from the input alone.

**4. `toolLoopInOneStep`**

Does one step have to use tools, look at the result and try again, while the steps around it stay fixed?

- Write: `no`, `yes`, `unknown`
- Help: yes: inside one step the model must call tools, read what came back and choose the next call, and you cannot say in advance how many calls it takes (search until the record is found, edit and rerun until the tests pass). The steps before and after it can still be listed. If yes, answer stepsKnownInAdvance for those outer steps only. no: one model call is enough, as for most classify, extract and draft jobs, even if a badly formatted answer is retried once. Also no if there is no model step, or if the whole task is unpredictable and not only one step.

**5. `separableSubtasks`**

Does the task split into subtasks that must be kept apart?

- Write: `none`, `shared_access`, `needs_isolation`, `unknown`
- Help: none: one task. shared_access: subtasks exist but may see the same data and use the same credentials, even if they use different tools. needs_isolation: one subtask must not see another's data or hold its credentials, or needs its own context.

**6. `writes`**

Does the task change anything outside itself?

- Write: `none`, `reversible`, `irreversible`, `unknown`
- Help: none: read only. reversible: it writes, and you can undo it (a draft, a label, a record you can restore). irreversible: it cannot be undone (sent email, payment, deletion, a public post).

**7. `sensitiveData`**

Does the task handle personal or financial data?

- Write: `none`, `personal`, `financial`, `both`, `unknown`
- Help: none, personal (names, contacts, health, anything about a person), financial (accounts, payments, money movement) or both.

**8. `inputSource`**

Does the input come from people or systems you do not control?

- Write: `trusted`, `untrusted`, `unknown`
- Help: trusted: your own systems and staff. untrusted: emails, web pages, user uploads or anything an outsider can write into.

**9. `outputCheckable`**

How can you tell if the output is right?

- Write: `automatically`, `by_human`, `hard_to_check`, `unknown`
- Help: automatically: a schema, test or rule can check it. by_human: a person can check it quickly. hard_to_check: even a person needs a lot of effort or time to tell.

**10. `volumePerDay`**

Roughly how many times a day does the task run?

- Write: a number, or `unknown`
- Help: A number. An estimate is fine. Leave as unknown if you have no idea.

For `volumePerDay`, write a number only if the message gives or clearly implies one. "Every night" is 1.

## A finished row

For an invented post that says "Each morning I get about 30 order emails from customers. I want the order
number and address copied into our sheet. I can fix mistakes in the sheet later.":

| Column | Answer | Why |
|---|---|---|
| `recommended_design` | `workflow_with_llm_step` | The steps are always the same, and reading free text needs a model |
| `needed_questions` | (empty) | A design was chosen |
| `stepsKnownInAdvance` | `yes` | Read the email, copy two values, add a row |
| `judgment` | `bounded` | Finding two values in a text is a narrow job |
| `nextStepDependsOnResults` | `no` | The order of the steps never changes |
| `toolLoopInOneStep` | `no` | Reading each email once is enough |
| `separableSubtasks` | `none` | It is one task |
| `writes` | `reversible` | "I can fix mistakes in the sheet later" |
| `sensitiveData` | `personal` | Addresses of customers |
| `inputSource` | `untrusted` | Anyone can send an email |
| `outputCheckable` | `unknown` | The message does not say how it would be checked |
| `volumePerDay` | `30` | "about 30 order emails" each morning |

You may see it differently. That is fine, as long as each answer comes from the message.

## Filling in the file

- Do not change `case_id` or `description`. Do not add, delete or sort rows.
- Write the options exactly as shown, for example `open_ended`. Capital letters do not matter.
- `notes` is for anything you want to tell us, such as why you were unsure. Use your own words. Do not copy
  text from the post, and do not write names.
- Save the file as CSV (UTF-8). Commas or semicolons between the values are both fine.
- You may correct your answers until you send the file. After that, please do not change them.

Send the finished file back to the person who gave it to you. You may get another file with more posts.
That says nothing about your answers. The number of files is not fixed in advance.
