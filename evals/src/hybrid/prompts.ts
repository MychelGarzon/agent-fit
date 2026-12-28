/**
 * Prompts for the v0.2 holdout run. The wording is the v0.1 wording (e2e-prompt.ts, baseline-prompt.ts),
 * with the questionnaire or the approach list passed in, so runs b and d differ only in the questionnaire.
 *
 *   b: the current questionnaire (ten fields)
 *   c: the current approach list (five approaches)
 *   d: the npm 0.1.0 questionnaire (nine fields). A test checks that this is the exact v0.1 prompt.
 */
import { z } from "zod";
import { APPROACHES, APPROACH_DEFINITIONS, QUESTIONNAIRE, TaskProfileSchema, type Approach, type TaskProfile } from "@agent-fit/core";
import { core010 } from "../core-v010.ts";

interface Guide {
  readonly field: string;
  readonly question: string;
  readonly guidance: string;
  readonly options: readonly string[];
}

export function profilePrompt(questionnaire: readonly Guide[], description: string): string {
  const fields = questionnaire
    .map((g) => `- ${g.field}: ${g.question}\n  Options: ${[...g.options, "unknown"].join(", ")}\n  Guidance: ${g.guidance}`)
    .join("\n");
  return `You are filling in a structured profile of a task someone wants to automate.
The profile will be used to recommend how to build it.

Task description from the user:
<task>
${description}
</task>

Fill in every field below. Use "unknown" for any field the description does not tell you.
Do not guess. A wrong answer is worse than "unknown", because unknown answers are asked back to the user.
For volumePerDay, give a number only if the description supports one.

Fields:
${fields}

Reply with only a JSON object with exactly these keys:
${questionnaire.map((g) => g.field).join(", ")}`;
}

export const promptB = (description: string) => profilePrompt(QUESTIONNAIRE, description);
export const promptD = (description: string) => profilePrompt(core010.QUESTIONNAIRE, description);

export function promptC(description: string): string {
  const defs = APPROACHES.map((a, i) => `${i + 1}. ${a}: ${APPROACH_DEFINITIONS[a]}`).join("\n");
  return `You are helping decide how to build an automated task.

There are five possible approaches:

${defs}

Task:
<task>
${description}
</task>

Which approach should be used to build this task? Answer with exactly one approach name and a one-line reason, in this format:

APPROACH: <one of ${APPROACHES.join(", ")}>
REASON: <one line>`;
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

/** Takes the first {...} block and validates it, as in v0.1: unknown keys and values are invalid, a left-out field is "unknown". */
function parseWith<T>(schema: z.ZodType<T>, text: string): Parsed<T> {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return { ok: false, error: "no JSON object in reply" };
  let json: Record<string, unknown>;
  try {
    json = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return { ok: false, error: "reply is not valid JSON" };
  }
  // A model may write numbers as strings ("10"); accept that for volumePerDay only.
  const v = json.volumePerDay;
  if (typeof v === "string" && v !== "unknown" && v.trim() !== "" && !Number.isNaN(Number(v))) json.volumePerDay = Number(v);
  const parsed = schema.safeParse(json);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, error: `profile fails schema: ${z.prettifyError(parsed.error).slice(0, 200)}` };
}

export type Profile010 = ReturnType<typeof core010.TaskProfileSchema.parse>;
export const parseB = (text: string): Parsed<TaskProfile> => parseWith(TaskProfileSchema, text);
export const parseD = (text: string): Parsed<Profile010> => parseWith(core010.TaskProfileSchema, text);

export function parseC(text: string): Parsed<{ approach: Approach; reason: string | null }> {
  const name = /^\s*APPROACH:\s*`?([a-z_]+)`?\s*$/im.exec(text)?.[1];
  const approach = APPROACHES.find((a) => a === name);
  if (!approach) return { ok: false, error: "reply did not name one of the five approaches" };
  return { ok: true, value: { approach, reason: /^\s*REASON:\s*(.+)$/im.exec(text)?.[1]?.trim() ?? null } };
}
