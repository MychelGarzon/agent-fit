/**
 * Fresh guardrail checklists for the 15 holdout cases (h01-h10, r01-r05), written by Gemini from
 * the task text alone. Each call sends only CHECKLIST_WRITER_PROMPT (system) and the task text
 * (user): no rules, no older checklists, no tool output.
 *
 *   pnpm eval:llm-checklists
 *
 * Output: evals/guardrail-checklists-holdout.json, same schema as guardrail-checklists.json.
 * h-case text comes from the git-ignored evals/holdout/local/hNN.txt, r-case text from
 * evals/real/cases.json. An answer with fewer than 4 or more than 8 controls (or any other
 * invalid shape) is retried once, then the script stops without writing the file.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CHECKLIST_WRITER_PROMPT, CHECKLIST_WRITER_SCHEMA, MAX_CONTROLS, MIN_CONTROLS, writerUserMessage } from "./checklist-writer-prompt.ts";
import { type Complete, TEMPERATURE } from "./llm-label.ts";
import { complete as realComplete, config } from "./llm.ts";

export const HOLDOUT_CHECKLIST_URL = new URL("../guardrail-checklists-holdout.json", import.meta.url);
export const CASE_IDS = ["h01", "h02", "h03", "h04", "h05", "h06", "h07", "h08", "h09", "h10", "r01", "r02", "r03", "r04", "r05"];

export interface WrittenControl {
  id: string;
  severity: "critical" | "advisory";
  control: string;
  test: string;
  applies_if?: string;
}

const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

/** Parses and checks one answer; ids are rewritten to <caseId>-<n> in the order given. */
export function parseControls(caseId: string, text: string): { controls: WrittenControl[] } | { error: string } {
  let obj: unknown;
  try {
    obj = JSON.parse(text);
  } catch {
    return { error: "not valid JSON" };
  }
  const list = (obj as { controls?: unknown })?.controls;
  if (!Array.isArray(list)) return { error: "controls must be an array" };
  if (list.length < MIN_CONTROLS || list.length > MAX_CONTROLS) return { error: `${list.length} controls, need ${MIN_CONTROLS} to ${MAX_CONTROLS}` };
  const controls: WrittenControl[] = [];
  for (const [i, raw] of (list as Record<string, unknown>[]).entries()) {
    if (!nonEmpty(raw?.text)) return { error: `control ${i + 1}: text is empty` };
    if (raw.severity !== "critical" && raw.severity !== "advisory") return { error: `control ${i + 1}: severity must be critical or advisory` };
    const a = raw.applies_if;
    if (a !== null && a !== undefined && !nonEmpty(a)) return { error: `control ${i + 1}: applies_if must be a sentence or null` };
    const sentence = raw.text.trim();
    controls.push({
      id: `${caseId}-${i + 1}`,
      severity: raw.severity,
      control: sentence,
      test: sentence,
      ...(nonEmpty(a) && { applies_if: a.trim() }),
    });
  }
  return { controls };
}

export async function writeChecklist(deps: { complete: Complete }, caseId: string, taskText: string): Promise<{ caseId: string; controls: WrittenControl[] }> {
  let error = "no answer";
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await deps.complete(writerUserMessage(taskText), { system: CHECKLIST_WRITER_PROMPT, temperature: TEMPERATURE, jsonSchema: CHECKLIST_WRITER_SCHEMA });
    if (res.status !== "ok") {
      error = `call ${res.status}`;
      continue;
    }
    const v = parseControls(caseId, res.text);
    if ("controls" in v) return { caseId, controls: v.controls };
    error = v.error;
  }
  throw new Error(`${caseId}: invalid output after one retry (${error}).`);
}

export function taskTexts(): Map<string, string> {
  const out = new Map<string, string>();
  for (const id of CASE_IDS.filter((c) => c.startsWith("h"))) out.set(id, readFileSync(new URL(`../holdout/local/${id}.txt`, import.meta.url), "utf8").trim());
  const real = JSON.parse(readFileSync(new URL("../real/cases.json", import.meta.url), "utf8")) as { cases: { id: string; text: string }[] };
  for (const c of real.cases) out.set(c.id, c.text);
  return out;
}

export function buildFile(model: string, checklists: { caseId: string; controls: WrittenControl[] }[]) {
  return {
    version: 1,
    status: "written_by_llm",
    writer: { name: "gemini", model },
    human_reviewed: false,
    note: "Written by Gemini from the task text alone, with no access to the rules, the tool output or the older checklists. Each control's test sentence is the control sentence Gemini wrote. Not edited by a person.",
    grading: "A grader reads a design and marks each control present, partial, absent or not_applicable by applying the control's test sentence. A control with an applies_if condition is not_applicable when the design clearly does not meet that condition.",
    checklists: checklists.map((c) => ({ caseId: c.caseId, status: "written_by_llm", controls: c.controls })),
  };
}

async function main() {
  const texts = taskTexts();
  const done: { caseId: string; controls: WrittenControl[] }[] = [];
  for (const id of CASE_IDS) {
    const text = texts.get(id);
    if (!text) throw new Error(`${id}: no task text found.`);
    done.push(await writeChecklist({ complete: realComplete }, id, text));
    console.log(`${id}: ${done.at(-1)?.controls.length} controls`);
  }
  const file = buildFile(config().model, done);
  JSON.parse(JSON.stringify(file));
  writeFileSync(fileURLToPath(HOLDOUT_CHECKLIST_URL), JSON.stringify(file, null, 2) + "\n");
  console.log("Wrote evals/guardrail-checklists-holdout.json");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
