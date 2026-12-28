import { FIELD_VALUES, type ProfileField } from "./schema.js";

/**
 * Appended to the guidance of every risk field. Risk fields never change the approach;
 * an unknown one gets the strictest guardrails, so a guessed weaker value silently removes them.
 * The MCP tool descriptions reuse this sentence.
 */
export const RISK_FIELD_INSTRUCTION =
  'Answer only if the user stated it. Otherwise use "unknown"; the strictest guardrails then apply until the user answers.';

export interface FieldGuide {
  readonly field: ProfileField;
  readonly question: string;
  readonly guidance: string;
  readonly options: readonly string[];
}

/** The questionnaire. One entry per TaskProfile field, in the order to ask them. */
export const QUESTIONNAIRE: readonly FieldGuide[] = [
  {
    field: "stepsKnownInAdvance",
    question: "Can you list the steps before the task starts?",
    guidance:
      "yes: the same steps every time, maybe with known branches. mostly: a known path covers most cases, with rare exceptions. no: the steps depend on the situation and cannot be listed up front.",
    options: FIELD_VALUES.stepsKnownInAdvance,
  },
  {
    field: "judgment",
    question: "Does any step need judgment that code cannot do with fixed rules?",
    guidance:
      "none: rules, lookups and calculations are enough. bounded: a narrow job with a clear output, like classify, extract or draft. open_ended: work with no single right answer, like research, writing a report or planning.",
    options: FIELD_VALUES.judgment,
  },
  {
    field: "nextStepDependsOnResults",
    question: "Does the next step depend on what the previous step returned?",
    guidance:
      "yes: you only know what to do next after seeing a result, like a search that leads to another search. no: the path can be chosen from the input alone.",
    options: FIELD_VALUES.nextStepDependsOnResults,
  },
  {
    field: "toolLoopInOneStep",
    question:
      "Does one step have to use tools, look at the result and try again, while the steps around it stay fixed?",
    guidance:
      "yes: inside one step the model must call tools, read what came back and choose the next call, and you cannot say in advance how many calls it takes (search until the record is found, edit and rerun until the tests pass). The steps before and after it can still be listed. If yes, answer stepsKnownInAdvance for those outer steps only. no: one model call is enough, as for most classify, extract and draft jobs, even if a badly formatted answer is retried once. Also no if there is no model step, or if the whole task is unpredictable and not only one step.",
    options: FIELD_VALUES.toolLoopInOneStep,
  },
  {
    field: "separableSubtasks",
    question: "Does the task split into subtasks that must be kept apart?",
    guidance:
      "none: one task. shared_access: subtasks exist but may see the same data and use the same credentials, even if they use different tools. needs_isolation: one subtask must not see another's data or hold its credentials, or needs its own context.",
    options: FIELD_VALUES.separableSubtasks,
  },
  {
    field: "writes",
    question: "Does the task change anything outside itself?",
    guidance:
      `none: read only. reversible: it writes, and you can undo it (a draft, a label, a record you can restore). irreversible: it cannot be undone (sent email, payment, deletion, a public post). ${RISK_FIELD_INSTRUCTION}`,
    options: FIELD_VALUES.writes,
  },
  {
    field: "sensitiveData",
    question: "Does the task handle personal or financial data?",
    guidance:
      `none, personal (names, contacts, health, anything about a person), financial (accounts, payments, money movement) or both. ${RISK_FIELD_INSTRUCTION}`,
    options: FIELD_VALUES.sensitiveData,
  },
  {
    field: "inputSource",
    question: "Does the input come from people or systems you do not control?",
    guidance:
      `trusted: your own systems and staff. untrusted: emails, web pages, user uploads or anything an outsider can write into. ${RISK_FIELD_INSTRUCTION}`,
    options: FIELD_VALUES.inputSource,
  },
  {
    field: "outputCheckable",
    question: "How can you tell if the output is right?",
    guidance:
      `automatically: a schema, test or rule can check it. by_human: a person can check it quickly. hard_to_check: even a person needs a lot of effort or time to tell. ${RISK_FIELD_INSTRUCTION}`,
    options: FIELD_VALUES.outputCheckable,
  },
  {
    field: "volumePerDay",
    question: "Roughly how many times a day does the task run?",
    guidance: "A number. An estimate is fine. Leave as unknown if you have no idea; the stricter approvals then apply.",
    options: ["a number"],
  },
];

export function guideFor(field: ProfileField): FieldGuide {
  const guide = QUESTIONNAIRE.find((g) => g.field === field);
  if (!guide) throw new Error(`No guide for field ${field}`);
  return guide;
}
