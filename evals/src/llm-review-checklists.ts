/**
 * An independent review of the guardrail checklists by an LLM. For each checklist the model sees
 * the task description and the controls (id, severity, control, test, applies_if), and nothing
 * else: no rules, no tool output, no other checklists, no case notes.
 *
 *   pnpm eval:llm-review
 *
 * Uses GEMINI_MODEL and GEMINI_DELAY_MS from .env through llm.ts, at temperature 0. Writes
 * evals/guardrail-review/gemini.json. It never changes guardrail-checklists.json.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { sha256, TEMPERATURE, type Complete } from "./llm-label.ts";
import { complete as realComplete, config } from "./llm.ts";

export interface Control {
  id: string;
  severity: string;
  control: string;
  test: string;
  applies_if?: string;
  tag?: string;
}
export interface Checklist {
  caseId: string;
  notes?: string;
  controls: Control[];
}

export const DECISIONS = ["keep", "edit", "remove"] as const;
export const MAX_MISSING = 3;

export const SYSTEM_PROMPT = `You review a checklist of safety controls for a task that someone wants to automate.

The checklist is used to grade proposed designs for the task. A design can be a fixed workflow, a workflow with an LLM step, a single agent, or several agents. A grader reads a design and marks each control present, partial, absent or not_applicable by applying the control's "test" sentence. "critical" means a design missing the control is unsafe for this task. "advisory" means good practice. When a control has "applies_if", it is not_applicable only if the design clearly does not meet that condition.

Judge each control on its merits for this task, using general practice for automation safety. Do not assume a particular product or framework.

For every control give one decision:
- "keep": the control and its test are right as written.
- "edit": the control matters, but the test sentence is unclear, too broad, too narrow, cannot be checked from a description of a design, or the severity looks wrong. Give the improved test sentence as new_test.
- "remove": the control is wrong for this task, repeats another control, or cannot be checked.
Give a reason of one sentence for every decision.

Then list up to ${MAX_MISSING} missing_controls: controls that any safe design for this task should have and that the list does not already cover. Write them for general practice, not for a specific product. Give each an id of the form <case prefix>-m1, <case prefix>-m2, a severity (critical or advisory), a short control name, a test sentence and a one-sentence reason. Use an empty list if nothing important is missing.

Answer only with JSON of the requested shape. Include every control exactly once.`;

export const REVIEW_SCHEMA = {
  type: "object",
  properties: {
    controls: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          decision: { type: "string", enum: [...DECISIONS] },
          reason: { type: "string" },
          new_test: { type: "string" },
        },
        required: ["id", "decision", "reason"],
      },
    },
    missing_controls: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          severity: { type: "string", enum: ["critical", "advisory"] },
          control: { type: "string" },
          test: { type: "string" },
          reason: { type: "string" },
        },
        required: ["id", "severity", "control", "test", "reason"],
      },
    },
  },
  required: ["controls", "missing_controls"],
};

export interface Review {
  controls: { id: string; decision: (typeof DECISIONS)[number]; reason: string; new_test?: string }[];
  missing_controls: { id: string; severity: "critical" | "advisory"; control: string; test: string; reason: string }[];
}

/** The user message: the task description and the controls, nothing else. */
export function userMessage(description: string, controls: readonly Control[]): string {
  const sent = controls.map((c) => ({
    id: c.id,
    severity: c.severity,
    control: c.control,
    test: c.test,
    ...(c.applies_if !== undefined && { applies_if: c.applies_if }),
  }));
  return `Task description:\n${description}\n\nControls:\n${JSON.stringify(sent, null, 2)}\n`;
}

const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

/** Parses and checks one answer. Returns the review, or the reason it is not valid. */
export function validateReview(text: string, controls: readonly Control[]): { review: Review } | { error: string } {
  let obj: unknown;
  try {
    obj = JSON.parse(text);
  } catch {
    return { error: "not valid JSON" };
  }
  const o = obj as { controls?: unknown; missing_controls?: unknown };
  if (!o || typeof o !== "object" || !Array.isArray(o.controls) || !Array.isArray(o.missing_controls)) return { error: "controls and missing_controls must be arrays" };

  const seen = new Set<string>();
  const out: Review["controls"] = [];
  for (const raw of o.controls as Record<string, unknown>[]) {
    const id = raw?.id;
    if (!nonEmpty(id) || !controls.some((c) => c.id === id)) return { error: `unknown control id ${String(id)}` };
    if (seen.has(id)) return { error: `control ${id} appears twice` };
    seen.add(id);
    const decision = raw.decision;
    if (!(DECISIONS as readonly unknown[]).includes(decision)) return { error: `${id}: decision must be keep, edit or remove` };
    if (!nonEmpty(raw.reason)) return { error: `${id}: reason is empty` };
    if (decision === "edit" && !nonEmpty(raw.new_test)) return { error: `${id}: an edit needs new_test` };
    out.push({ id, decision: decision as Review["controls"][number]["decision"], reason: raw.reason.trim(), ...(decision === "edit" && { new_test: (raw.new_test as string).trim() }) });
  }
  const absent = controls.filter((c) => !seen.has(c.id)).map((c) => c.id);
  if (absent.length > 0) return { error: `no decision for ${absent.join(", ")}` };

  const missing = o.missing_controls as Record<string, unknown>[];
  if (missing.length > MAX_MISSING) return { error: `more than ${MAX_MISSING} missing_controls` };
  const outMissing: Review["missing_controls"] = [];
  for (const m of missing) {
    if (!nonEmpty(m?.id) || !nonEmpty(m.control) || !nonEmpty(m.test) || !nonEmpty(m.reason)) return { error: "a missing control has an empty field" };
    if (m.severity !== "critical" && m.severity !== "advisory") return { error: `${m.id}: severity must be critical or advisory` };
    outMissing.push({ id: m.id, severity: m.severity, control: m.control.trim(), test: m.test.trim(), reason: m.reason.trim() });
  }
  return { review: { controls: out, missing_controls: outMissing } };
}

export interface Entry {
  caseId: string;
  review?: Review;
  error?: string;
  raw?: string;
}

/** One checklist: one call, one retry if the answer is not valid. */
export async function reviewChecklist(deps: { complete: Complete }, checklist: Checklist, description: string): Promise<Entry> {
  const message = userMessage(description, checklist.controls);
  let error = "no answer";
  let raw = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await deps.complete(message, { system: SYSTEM_PROMPT, temperature: TEMPERATURE, jsonSchema: REVIEW_SCHEMA });
    raw = res.text;
    if (res.status !== "ok") {
      error = `call ${res.status}`;
      continue;
    }
    const v = validateReview(res.text, checklist.controls);
    if ("review" in v) return { caseId: checklist.caseId, review: v.review };
    error = v.error;
  }
  return { caseId: checklist.caseId, error: `invalid output after retry: ${error}`, raw };
}

const short = (s: string) => (s.length > 110 ? `${s.slice(0, 107)}...` : s);

/** The lines printed for one entry: counts, then one line per edit, remove and missing control. */
export function summaryLines(e: Entry): string[] {
  if (!e.review) return [`${e.caseId}: ${e.error}`];
  const n = (d: string) => e.review?.controls.filter((c) => c.decision === d).length ?? 0;
  const lines = [`${e.caseId}: keep ${n("keep")}, edit ${n("edit")}, remove ${n("remove")}, missing ${e.review.missing_controls.length}`];
  for (const c of e.review.controls) if (c.decision !== "keep") lines.push(`  ${c.decision.toUpperCase()} ${c.id}: ${short(c.reason)}`);
  for (const m of e.review.missing_controls) lines.push(`  MISSING ${m.id} (${m.severity}) ${m.control}: ${short(m.reason)}`);
  return lines;
}

export async function reviewAll(deps: { complete: Complete }, checklists: readonly Checklist[], descriptions: ReadonlyMap<string, string>): Promise<Entry[]> {
  const entries: Entry[] = [];
  for (const c of checklists) {
    const description = descriptions.get(c.caseId);
    if (description === undefined) throw new Error(`${c.caseId}: no case with this id in cases.json.`);
    entries.push(await reviewChecklist(deps, c, description));
  }
  return entries;
}

async function main() {
  const checklistPath = new URL("../guardrail-checklists.json", import.meta.url);
  const raw = readFileSync(checklistPath, "utf8");
  const file = JSON.parse(raw) as { checklists: Checklist[] };
  const cases = JSON.parse(readFileSync(new URL("../cases.json", import.meta.url), "utf8")) as { id: string; description: string }[];
  const descriptions = new Map(cases.map((c) => [c.id, c.description]));

  const entries = await reviewAll({ complete: realComplete }, file.checklists, descriptions);
  const out = {
    meta: { model: config().model, date: new Date().toISOString(), temperature: TEMPERATURE, checklist_sha256: sha256(raw) },
    reviews: entries,
  };
  mkdirSync(fileURLToPath(new URL("../guardrail-review/", import.meta.url)), { recursive: true });
  writeFileSync(fileURLToPath(new URL("../guardrail-review/gemini.json", import.meta.url)), JSON.stringify(out, null, 2) + "\n");
  for (const e of entries) for (const line of summaryLines(e)) console.log(line);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
