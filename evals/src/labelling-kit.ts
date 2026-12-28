/**
 * Builds the v0.1 blinded labelling kit for an outside labeller from the text of core as npm 0.1.0 had
 * it (core-v010.ts), because the committed kit is frozen. The v0.2 kit is in hybrid/labelling-kit.ts.
 *
 *   node src/labelling-kit.ts
 *       writes evals/labelling/INSTRUCTIONS.md and evals/labelling/template.csv (header only)
 *   node src/labelling-kit.ts --holdout <holdout/cases.json> --out <file.csv>
 *       the same for the holdout file. The description column holds the post link and the excerpt.
 *   node src/labelling-kit.ts --real <real/cases.json> --out <file.csv>
 *       the same for the real-task file. The description column holds the text only.
 *   node src/labelling-kit.ts --cases <cases.json> --out <file.csv>
 *       writes a copy of the template with one row per case holding ONLY case_id and description,
 *       ready to give to a labeller. Profiles, expected answers and tags are never written.
 *
 * Core's guidance for some fields ends with a sentence addressed to an AI caller about how unknown
 * values are treated. It describes how the recommendation tool behaves, so it is removed here.
 * The instructions must not describe the tool, its rules or any expected answer.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadCases } from "./cases.ts";
import { core010 } from "./core-v010.ts";
import { holdoutDescription, loadHoldout } from "./holdout.ts";
import { loadReal } from "./real.ts";
import { toCsv } from "./csv.ts";

const { APPROACHES, APPROACH_DEFINITIONS, QUESTIONNAIRE, RISK_FIELD_INSTRUCTION } = core010;

export const TEMPLATE_COLUMNS: readonly string[] = [
  "case_id",
  "description",
  "recommended_design",
  "needed_questions",
  ...QUESTIONNAIRE.map((g) => g.field),
  "notes",
];

/** Core's guidance, minus the sentences that describe how the tool treats unknown values. */
export function labellerGuidance(g: { readonly guidance: string }): string {
  return g.guidance
    .replace(RISK_FIELD_INSTRUCTION, "")
    .replace(/;? ?the stricter approvals then apply\./, ".")
    .replace(/\s+/g, " ")
    .trim();
}

export function instructionsText(): string {
  const designs = APPROACHES.map((a) => `| \`${a}\` | ${APPROACH_DEFINITIONS[a]} |`).join("\n");
  const fields = QUESTIONNAIRE.map((g) => {
    const options = g.field === "volumePerDay" ? "a number, or `unknown`" : [...g.options, "unknown"].map((o) => `\`${o}\``).join(", ");
    return `- **\`${g.field}\`**: ${g.question}\n  Options: ${options}.\n  ${labellerGuidance(g)}`;
  }).join("\n");

  return `# Labelling task: how would you build it?

Thank you for helping. You will read short descriptions of tasks that someone wants to automate.
For each one you say how you would build it, and what the description tells you about it.

Please work alone and from your own judgment. Apart from opening the post link where a row has one (see
below), do not look anything up, do not ask an AI assistant, and do not discuss the descriptions with
anyone until everyone has finished. There are no trick questions.
If you are unsure, say so in the \`notes\` column.

## Rows with a post link

Some rows start with \`Post:\` and a link, followed by \`Excerpt:\`. The description is a forum post, and the
excerpt is only its opening. For these rows:

- Open the link and read the original post, the first message of the page.
- Read only that post. Ignore every reply and any comment below it. Do not use them to decide anything.
- Imagine the questions are put to the person who wrote the original post, and answer from what that post says.
- If the row also says the excerpt is a paraphrase, trust the live post over the excerpt wherever they differ.

## What to do

You get a spreadsheet, \`template.csv\`, with one row per task. For each row do two things.

### A. Choose a design

Write one of these exact words in \`recommended_design\`:

| Write | Meaning |
|---|---|
${designs}

(An LLM is a large language model, the kind of AI behind chat assistants.)

Or write \`need_more_information\` if you could not choose without asking the person who wrote the
description something that would change your answer. In that case, in \`needed_questions\` write the names
of the fields below that you would ask about, separated by spaces, for example \`judgment writes\`.
If you chose a design, leave \`needed_questions\` empty.

### B. Fill in the questionnaire

For each field below, write one of its options, but only where the description states it. If the
description does not say, write \`unknown\`. Do not guess from what is usual or likely. If the description
says it in other words, that counts as stated. Imagine the questions are put to the person who wrote the task.

${fields}

For \`volumePerDay\`, write a number only if the description gives or clearly implies one ("every night" is 1).
Otherwise write \`unknown\`.

## How to fill in the cells

- Do not change \`case_id\` or \`description\`. Do not add or delete rows.
- Every field column needs an answer. \`unknown\` is an answer; an empty cell is not.
- Write options as shown above, for example \`open_ended\`. Capital letters do not matter.
- \`notes\` is free text. Use it for anything you want to tell us, such as why you were unsure.
- Save as CSV (UTF-8). Commas or semicolons as separators are both fine.

Send the finished file back to the person who gave it to you.
`;
}

export function templateCsv(): string {
  return toCsv([TEMPLATE_COLUMNS]);
}

/** A template with one row per case, holding only the id and the description. */
export function blindedCsv(cases: readonly { id: string; description: string }[]): string {
  const blank = TEMPLATE_COLUMNS.slice(2).map(() => "");
  return toCsv([TEMPLATE_COLUMNS, ...cases.map((c) => [c.id, c.description, ...blank])]);
}

const dir = fileURLToPath(new URL("../labelling/", import.meta.url));

function main() {
  const args = process.argv.slice(2);
  const get = (flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
  const casesPath = get("--cases");
  const holdoutPath = get("--holdout");
  const realPath = get("--real");
  const out = get("--out");
  if (casesPath || holdoutPath || realPath || out) {
    if ([casesPath, holdoutPath, realPath].filter(Boolean).length !== 1 || !out) {
      console.error("Use one of --cases <cases.json>, --holdout <holdout/cases.json> or --real <real/cases.json>, together with --out <file.csv>.");
      process.exit(2);
    }
    const cases = holdoutPath
      ? loadHoldout(pathToFileURL(resolve(holdoutPath))).map((c) => ({ id: c.id, description: holdoutDescription(c) }))
      : realPath
        ? loadReal(pathToFileURL(resolve(realPath))).map((c) => ({ id: c.id, description: c.text }))
        : loadCases(pathToFileURL(resolve(casesPath as string)));
    mkdirSync(dirname(resolve(out)), { recursive: true });
    writeFileSync(resolve(out), blindedCsv(cases));
    console.log(`Wrote ${cases.length} blinded rows (case_id and description only) to ${out}`);
    return;
  }
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}INSTRUCTIONS.md`, instructionsText());
  writeFileSync(`${dir}template.csv`, templateCsv());
  console.log(`Wrote ${dir}INSTRUCTIONS.md and ${dir}template.csv`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
