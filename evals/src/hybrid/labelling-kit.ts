/**
 * The labelling kit for the v0.2 holdout: instructions a person can follow without this repo, and
 * sheets with one link per row. The design definitions and questions come from core, so they cannot
 * drift from what is evaluated. Prints counts only.
 *
 *   node src/hybrid/labelling-kit.ts                           writes labelling-v0.2/INSTRUCTIONS.md
 *   node src/hybrid/labelling-kit.ts --batch <n> --out <csv>   a sheet with batch n of the collected posts
 *   node src/hybrid/labelling-kit.ts --selected --out <csv>    a sheet with the final cases, for a second labeller
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { APPROACHES, APPROACH_DEFINITIONS, QUESTIONNAIRE, type Approach } from "@agent-fit/core";
import { toCsv } from "../csv.ts";
import { labellerGuidance } from "../labelling-kit.ts";
import { requiredColumns } from "../labels.ts";
import { V02_LABELS, loadPassBar, loadPosts, loadSelection, type Post } from "./spec.ts";

export const COLUMNS: readonly string[] = [...requiredColumns(V02_LABELS), "notes"];

/** One invented example per design. They are not in the dev cases, and none is a real post. */
const EXAMPLES: Record<Approach, string> = {
  workflow: "Every night, copy the day's sales from the till system into a spreadsheet.",
  workflow_with_llm_step: "When a support email arrives, let a model pick one of six topics, then file the email under that topic.",
  workflow_with_agent_step:
    "When a new book is added to the library, let a model look through several catalogues until it finds the right entry, then save the record and print the shelf label.",
  single_agent: "Find out why our online sales dropped last month, looking wherever the clues lead.",
  multi_agent: "Prepare a merger file, where the part that reads the legal papers must never see the salary data.",
};

export function instructionsText(): string {
  const designs = APPROACHES.map((a) => `| \`${a}\` | ${APPROACH_DEFINITIONS[a]} | ${EXAMPLES[a]} |`).join("\n");
  const fields = QUESTIONNAIRE.map((g, i) => {
    const options = g.field === "volumePerDay" ? "a number, or `unknown`" : [...g.options, "unknown"].map((o) => `\`${o}\``).join(", ");
    return `**${i + 1}. \`${g.field}\`**\n\n${g.question}\n\n- Write: ${options}\n- Help: ${labellerGuidance(g)}`;
  }).join("\n\n");

  return `# Labelling task: how would you build it?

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

1. Open the link in the \`description\` column.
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

Write \`not_a_task\` in \`recommended_design\` if:

- the post does not say what should be automated, for example a question about a price or a login problem
- the page is gone, or you cannot read its language

Then leave the other cells of that row empty, say why in \`notes\` in a few words, and go to the next row.

### Part B. Choose a design

Write one of these exact words in \`recommended_design\`:

| Write | Meaning | Example |
|---|---|---|
${designs}

If you could not choose without asking the author something that would change your answer, write
\`need_more_information\`. Then write in \`needed_questions\` which of the ten questions in Part C you would
ask, using their names with spaces between them, for example \`judgment writes\`. If you chose a design,
leave \`needed_questions\` empty.

### Part C. Answer the ten questions

Fill in every one of the ten columns, also when you wrote \`need_more_information\`.

- Write an option only if the message says it. Saying it in other words counts.
- If the message does not say, write \`unknown\`. \`unknown\` is a good answer. An empty cell is not.
- Answer each question on its own. Do not change your design to fit your answers, or your answers to fit
  your design.

${fields}

For \`volumePerDay\`, write a number only if the message gives or clearly implies one. "Every night" is 1.

## A finished row

For an invented post that says "Each morning I get about 30 order emails from customers. I want the order
number and address copied into our sheet. I can fix mistakes in the sheet later.":

| Column | Answer | Why |
|---|---|---|
| \`recommended_design\` | \`workflow_with_llm_step\` | The steps are always the same, and reading free text needs a model |
| \`needed_questions\` | (empty) | A design was chosen |
| \`stepsKnownInAdvance\` | \`yes\` | Read the email, copy two values, add a row |
| \`judgment\` | \`bounded\` | Finding two values in a text is a narrow job |
| \`nextStepDependsOnResults\` | \`no\` | The order of the steps never changes |
| \`toolLoopInOneStep\` | \`no\` | Reading each email once is enough |
| \`separableSubtasks\` | \`none\` | It is one task |
| \`writes\` | \`reversible\` | "I can fix mistakes in the sheet later" |
| \`sensitiveData\` | \`personal\` | Addresses of customers |
| \`inputSource\` | \`untrusted\` | Anyone can send an email |
| \`outputCheckable\` | \`unknown\` | The message does not say how it would be checked |
| \`volumePerDay\` | \`30\` | "about 30 order emails" each morning |

You may see it differently. That is fine, as long as each answer comes from the message.

## Filling in the file

- Do not change \`case_id\` or \`description\`. Do not add, delete or sort rows.
- Write the options exactly as shown, for example \`open_ended\`. Capital letters do not matter.
- \`notes\` is for anything you want to tell us, such as why you were unsure. Use your own words. Do not copy
  text from the post, and do not write names.
- Save the file as CSV (UTF-8). Commas or semicolons between the values are both fine.
- You may correct your answers until you send the file. After that, please do not change them.

Send the finished file back to the person who gave it to you. You may get another file with more posts.
That says nothing about your answers. The number of files is not fixed in advance.
`;
}

/** Only the id and the link. The stage and the date are not shown. */
export const sheet = (posts: readonly Post[]): string =>
  toCsv([COLUMNS, ...posts.map((p) => [p.id, p.url, ...COLUMNS.slice(2).map(() => "")])]);

/** Batch n (from 1) of the posts, in collection order. */
export const batch = (posts: readonly Post[], n: number, size: number): Post[] => posts.slice((n - 1) * size, n * size);

const INSTRUCTIONS = fileURLToPath(new URL("../../labelling-v0.2/INSTRUCTIONS.md", import.meta.url));

function main() {
  const args = process.argv.slice(2);
  const get = (flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
  if (args.length === 0) {
    writeFileSync(INSTRUCTIONS, instructionsText());
    console.log("Wrote labelling-v0.2/INSTRUCTIONS.md");
    return;
  }
  const out = get("--out");
  const n = Number(get("--batch"));
  if (!out || args.includes("--selected") === args.includes("--batch") || (args.includes("--batch") && !(Number.isInteger(n) && n > 0))) {
    console.error("Use --batch <n> --out <csv>, or --selected --out <csv>. With no arguments, the instructions are written.");
    process.exit(2);
  }
  const { posts } = loadPosts();
  const ids = args.includes("--selected") ? new Set(loadSelection().selected.map((s) => s.id)) : undefined;
  const rows = ids ? posts.filter((p) => ids.has(p.id)) : batch(posts, n, loadPassBar().batchSize);
  if (rows.length === 0) throw new Error("There are no posts for that sheet.");
  writeFileSync(resolve(out), sheet(rows));
  console.log(`Wrote ${rows.length} rows (id and link only).`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
