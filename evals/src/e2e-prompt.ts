import { z } from "zod";
import { QUESTIONNAIRE, TaskProfileSchema, type TaskProfile } from "@agent-fit/core";

/**
 * End to end: the model fills a TaskProfile from the description, then the rules run.
 * The model gets the tool's own questionnaire (questions, guidance, options), the same text
 * the MCP get_questions tool will return, plus the instruction to use "unknown" rather than guess.
 * It does not see the rules or the expected approach.
 */
export function e2ePrompt(description: string): string {
  const fields = QUESTIONNAIRE.map(
    (g) => `- ${g.field}: ${g.question}\n  Options: ${[...g.options, "unknown"].join(", ")}\n  Guidance: ${g.guidance}`,
  ).join("\n");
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
${QUESTIONNAIRE.map((g) => g.field).join(", ")}`;
}

export type ParsedProfile =
  | { ok: true; profile: TaskProfile }
  | { ok: false; error: string };

/** Takes the first {...} block in the reply and validates it strictly against TaskProfileSchema. */
export function parseProfile(text: string): ParsedProfile {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return { ok: false, error: "no JSON object in reply" };
  let json: unknown;
  try {
    json = JSON.parse(text.slice(start, end + 1));
  } catch {
    return { ok: false, error: "reply is not valid JSON" };
  }
  // A model may write numbers as strings ("10"); accept that for volumePerDay only.
  if (json && typeof json === "object" && "volumePerDay" in json) {
    const v = (json as Record<string, unknown>).volumePerDay;
    if (typeof v === "string" && v !== "unknown" && v.trim() !== "" && !Number.isNaN(Number(v))) {
      (json as Record<string, unknown>).volumePerDay = Number(v);
    }
  }
  const parsed = TaskProfileSchema.safeParse(json);
  if (!parsed.success) return { ok: false, error: `profile fails schema: ${z.prettifyError(parsed.error).slice(0, 200)}` };
  return { ok: true, profile: parsed.data };
}
