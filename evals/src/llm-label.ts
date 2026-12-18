/**
 * A blind LLM labeller. It fills in the labelling template the way a human labeller does: it sees
 * the labelling instructions (as the system prompt) and one case text at a time, and nothing else.
 * No rules, no tool output, no expected answers, no other labellers' answers, no URL.
 *
 *   pnpm eval:llm-label
 *
 * Reads GEMINI_MODEL and GEMINI_DELAY_MS from .env through llm.ts, at temperature 0, one call per
 * case (plus one retry when the answer is not valid). Writes evals/holdout/labels/gemini.csv and
 * gemini.meta.json. It prints counts only, never the labels.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeDesign, normalizeField, normalizeQuestions, FIELDS } from "./labels.ts";
import { parseCsv, toCsv } from "./csv.ts";
import { TEMPLATE_COLUMNS } from "./labelling-kit.ts";
import { loadHoldout } from "./holdout.ts";
import { REAL_MISSING_MESSAGE, loadReal } from "./real.ts";
import { complete as realComplete, config, type CompleteOptions, type Completion } from "./llm.ts";

export const TEMPERATURE = 0;
/** The columns the model fills in: everything after case_id and description. */
export const LABEL_COLUMNS: readonly string[] = TEMPLATE_COLUMNS.slice(2);
export const REPLACED_NOTE = "invalid output replaced";

export const LABEL_SCHEMA = {
  type: "object",
  properties: Object.fromEntries(LABEL_COLUMNS.map((c) => [c, { type: "string" }])),
  required: [...LABEL_COLUMNS],
};

export type Complete = (prompt: string, options: CompleteOptions) => Promise<Completion>;
export type Row = Record<string, string>;

/** The value to write when a column's answer is still invalid after the retry. */
const fallback = (column: string) => (column === "needed_questions" ? "" : "unknown");

/**
 * Checks one model answer against the options in the instructions. Returns the cleaned value for
 * every valid column and the names of the columns that are invalid or missing.
 */
export function validateLabel(text: string): { values: Row; bad: string[] } {
  const values: Row = {};
  const bad: string[] = [];
  let obj: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) obj = parsed as Record<string, unknown>;
  } catch {
    // not JSON: every column below is missing
  }
  const get = (c: string): string | undefined => {
    const v = obj[c];
    return typeof v === "string" ? v : typeof v === "number" ? String(v) : undefined;
  };

  const design = get("recommended_design");
  const d = design === undefined ? "empty" : normalizeDesign(design);
  if (d === "empty" || d === "invalid") bad.push("recommended_design");
  else values.recommended_design = d === "needs_info" ? "need_more_information" : d;

  const q = get("needed_questions");
  if (q === undefined) bad.push("needed_questions");
  else {
    const { fields, invalid } = normalizeQuestions(q);
    const chose = values.recommended_design !== undefined && values.recommended_design !== "need_more_information";
    if (invalid.length > 0 || (chose && fields.length > 0)) bad.push("needed_questions");
    else values.needed_questions = fields.join(" ");
  }

  for (const f of FIELDS) {
    const raw = get(f);
    const v = raw === undefined ? "empty" : normalizeField(f, raw);
    if (v === "empty" || v === "invalid") bad.push(f);
    else values[f] = v;
  }

  values.notes = (get("notes") ?? "").trim();
  return { values, bad };
}

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];

/** True when the notes repeat a run of 6 words from the post that the description does not already show. */
export function quotesPost(notes: string, post: string, description: string): boolean {
  const n = words(notes);
  const p = ` ${words(post).join(" ")} `;
  const d = ` ${words(description).join(" ")} `;
  for (let i = 0; i + 6 <= n.length; i++) {
    const run = ` ${n.slice(i, i + 6).join(" ")} `;
    if (p.includes(run) && !d.includes(run)) return true;
  }
  return false;
}

/** One case: one call, one retry if invalid, then "unknown" for what is still invalid. */
export async function labelCase(
  deps: { complete: Complete },
  system: string,
  caseText: string,
  description: string,
): Promise<{ row: Row; replaced: number; calls: number }> {
  let last = { values: {} as Row, bad: [...LABEL_COLUMNS.filter((c) => c !== "notes")] };
  let calls = 0;
  for (let attempt = 0; attempt < 2; attempt++) {
    calls++;
    const res = await deps.complete(caseText, { system, temperature: TEMPERATURE, jsonSchema: LABEL_SCHEMA });
    last = res.status === "ok" ? validateLabel(res.text) : { values: {}, bad: LABEL_COLUMNS.filter((c) => c !== "notes") };
    if (last.bad.length === 0) break;
  }
  const row: Row = {};
  for (const c of LABEL_COLUMNS) row[c] = last.bad.includes(c) ? fallback(c) : (last.values[c] ?? "");
  if (quotesPost(row.notes ?? "", caseText, description)) row.notes = "notes removed: they quoted the post";
  if (last.bad.length > 0) row.notes = [row.notes, REPLACED_NOTE].filter(Boolean).join("; ");
  return { row, replaced: last.bad.length, calls };
}

export interface CaseInput {
  id: string;
  /** The text the model reads: the full post, or the real-task text. Nothing else. */
  text: string;
  /** The description column of the committed template for this id. */
  description: string;
}

export async function labelAll(deps: { complete: Complete }, system: string, cases: readonly CaseInput[]) {
  const rows: string[][] = [];
  let replaced = 0;
  for (const c of cases) {
    const r = await labelCase(deps, system, c.text, c.description);
    replaced += r.replaced;
    rows.push([c.id, c.description, ...LABEL_COLUMNS.map((col) => r.row[col] ?? "")]);
    console.log(`${c.id}: done${r.replaced ? `, ${r.replaced} field(s) replaced` : ""}`);
  }
  return { rows, replaced };
}

/** Throws when a row's id or description is not the committed template's. */
export function checkAgainstTemplates(rows: readonly string[][], templates: ReadonlyMap<string, string>): void {
  if (rows.length !== templates.size) throw new Error(`Expected ${templates.size} rows, got ${rows.length}.`);
  for (const [i, id] of [...templates.keys()].entries()) {
    const row = rows[i];
    if (row?.[0] !== id) throw new Error(`Row ${i + 1}: expected case_id ${id}, got ${row?.[0]}.`);
    if (row[1] !== templates.get(id)) throw new Error(`${id}: the description differs from the committed template. Nothing written.`);
  }
}

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

function templateDescriptions(): Map<string, string> {
  const m = new Map<string, string>();
  for (const file of ["../holdout/template.csv", "../real/template.csv"]) {
    if (!existsSync(new URL(file, import.meta.url))) throw new Error(file.includes("real") ? REAL_MISSING_MESSAGE : `${file} is missing`);
    for (const r of parseCsv(readFileSync(new URL(file, import.meta.url), "utf8")).slice(1)) m.set(r[0] ?? "", r[1] ?? "");
  }
  return m;
}

async function main() {
  const instructionsPath = new URL("../labelling/INSTRUCTIONS.md", import.meta.url);
  const system = readFileSync(instructionsPath, "utf8");
  const templates = templateDescriptions();
  const hashes = JSON.parse(readFileSync(new URL("../holdout/hashes.json", import.meta.url), "utf8")) as { id: string; sha256: string }[];

  const cases: CaseInput[] = [];
  for (const c of loadHoldout()) {
    const file = new URL(`../holdout/local/${c.id}.txt`, import.meta.url);
    if (!existsSync(file)) throw new Error(`${c.id}: no local text. Run pnpm eval:fetch-holdout first.`);
    const text = readFileSync(file, "utf8");
    if (sha256(text) !== hashes.find((h) => h.id === c.id)?.sha256) throw new Error(`${c.id}: the local text does not match hashes.json. Stopped.`);
    cases.push({ id: c.id, text, description: templates.get(c.id) ?? "" });
  }
  for (const c of loadReal()) cases.push({ id: c.id, text: c.text, description: templates.get(c.id) ?? "" });

  const { model } = config();
  const { rows, replaced } = await labelAll({ complete: realComplete }, system, cases);
  checkAgainstTemplates(rows, templates);

  const dir = fileURLToPath(new URL("../holdout/labels/", import.meta.url));
  mkdirSync(dirname(dir + "x"), { recursive: true });
  writeFileSync(`${dir}gemini.csv`, toCsv([[...TEMPLATE_COLUMNS], ...rows]));
  writeFileSync(
    `${dir}gemini.meta.json`,
    JSON.stringify(
      { model, date: new Date().toISOString(), temperature: TEMPERATURE, instructions_sha256: sha256(system), rows: rows.length, fields_replaced: replaced },
      null,
      2,
    ) + "\n",
  );
  console.log(`Wrote ${rows.length} rows. Fields replaced by "unknown" because of invalid output: ${replaced}.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
