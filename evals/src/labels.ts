/**
 * Parsing and scoring of labeller answers. No API calls, no network.
 *
 * A labeller fills in the template: for each task description, a recommended design (or
 * "need more information" plus the fields they would ask about) and a value for each questionnaire
 * field, with "unknown" where the description does not say.
 *
 * Two things can be compared: a labeller against a cases file (the reference), or two labellers.
 * The scorer is for the project owner. A labeller must never be given the cases file or its output.
 */
import {
  DEFAULT_REVIEW_THRESHOLD_PER_DAY,
  FIELD_VALUES,
  type Approach,
  type EnumField,
  type ProfileField,
} from "@agent-fit/core";
import type { EvalCase } from "./cases.ts";
import { parseCsv } from "./csv.ts";

/** "not_a_task" exists only in v0.2 files: the post does not describe something to automate. */
export type Design = Approach | "needs_info" | "not_a_task";

/** Which designs and fields a label file has. Written out here, so old files still parse when core gains a field. */
export interface LabelSpec {
  readonly designs: readonly Design[];
  readonly fields: readonly ProfileField[];
}
export const V01_LABELS: LabelSpec = {
  designs: ["workflow", "workflow_with_llm_step", "single_agent", "multi_agent", "needs_info"],
  fields: ["stepsKnownInAdvance", "judgment", "nextStepDependsOnResults", "separableSubtasks", "writes", "sensitiveData", "inputSource", "outputCheckable", "volumePerDay"],
};
export const DESIGNS: readonly Design[] = V01_LABELS.designs;
export const FIELDS: readonly ProfileField[] = V01_LABELS.fields;
export const requiredColumns = (spec: LabelSpec): string[] => ["case_id", "description", "recommended_design", "needed_questions", ...spec.fields];
export const REQUIRED_COLUMNS: readonly string[] = requiredColumns(V01_LABELS);

/** One case as one labeller (or the reference) answered it. null means "not answered or not valid". */
export interface Labelled {
  id: string;
  description: string;
  design: Design | null;
  /** Fields the labeller would ask about. null when the design cell was not valid. */
  questions: ProfileField[] | null;
  fields: Record<ProfileField, string | null>;
}

export interface Problem {
  /** 1-based position among the data rows. */
  row: number;
  caseId: string;
  column: string;
  kind: "missing" | "invalid" | "duplicate_case";
  value: string;
}

export class LabelFileError extends Error {}

const NEEDS_INFO_ALIASES = new Set([
  "need_more_information",
  "needs_more_information",
  "need_more_info",
  "needs_more_info",
  "need_information",
  "needs_information",
  "need_info",
  "needs_info",
]);

const key = (raw: string) => raw.trim().toLowerCase().replace(/[\s-]+/g, "_");

export function normalizeDesign(raw: string, spec: LabelSpec = V01_LABELS): Design | "invalid" | "empty" {
  const k = key(raw);
  if (k === "") return "empty";
  if (NEEDS_INFO_ALIASES.has(k)) return "needs_info";
  return (spec.designs as readonly string[]).includes(k) ? (k as Design) : "invalid";
}

export function normalizeField(field: ProfileField, raw: string): string | "invalid" | "empty" {
  const k = key(raw);
  if (k === "") return "empty";
  if (k === "unknown") return "unknown";
  if (field === "volumePerDay") {
    const n = Number(k.replace(",", "."));
    return /^\d+([.,]\d+)?$/.test(raw.trim()) && Number.isFinite(n) ? String(n) : "invalid";
  }
  return (FIELD_VALUES[field as EnumField] as readonly string[]).includes(k) ? k : "invalid";
}

/** Splits a needed_questions cell. Field names are matched ignoring case. Anything else is invalid. */
export function normalizeQuestions(raw: string, spec: LabelSpec = V01_LABELS): { fields: ProfileField[]; invalid: string[] } {
  const fields: ProfileField[] = [];
  const invalid: string[] = [];
  for (const token of raw.split(/[\s;,|]+/).filter((t) => t !== "")) {
    const match = spec.fields.find((f) => f.toLowerCase() === token.toLowerCase());
    if (!match) invalid.push(token);
    else if (!fields.includes(match)) fields.push(match);
  }
  return { fields, invalid };
}

/** Volume is compared by band, because that is all the rules use. */
export function volumeKey(value: string | null): string | null {
  if (value === null) return null;
  if (value === "unknown") return "unknown";
  return Number(value) > DEFAULT_REVIEW_THRESHOLD_PER_DAY ? "above_threshold" : "at_or_below_threshold";
}

export function parseLabelCsv(text: string, spec: LabelSpec = V01_LABELS): { rows: Labelled[]; problems: Problem[] } {
  const table = parseCsv(text);
  const header = table[0]?.map((h) => h.trim().toLowerCase()) ?? [];
  if (header.length === 0) throw new LabelFileError("The file is empty.");
  const missing = requiredColumns(spec).filter((c) => !header.includes(c.toLowerCase()));
  if (missing.length > 0) throw new LabelFileError(`Missing columns: ${missing.join(", ")}.`);
  const col = (name: string) => header.indexOf(name.toLowerCase());

  const rows: Labelled[] = [];
  const problems: Problem[] = [];
  const seen = new Set<string>();

  table.slice(1).forEach((cells, index) => {
    const row = index + 1;
    const get = (name: string) => cells[col(name)]?.trim() ?? "";
    const caseId = get("case_id");
    if (caseId === "") return; // a blank row left in a spreadsheet
    if (seen.has(caseId)) {
      problems.push({ row, caseId, column: "case_id", kind: "duplicate_case", value: caseId });
      return;
    }
    seen.add(caseId);
    const flag = (column: string, kind: "missing" | "invalid", value = "") => problems.push({ row, caseId, column, kind, value });

    const d = normalizeDesign(get("recommended_design"), spec);
    if (d === "empty") flag("recommended_design", "missing");
    if (d === "invalid") flag("recommended_design", "invalid", get("recommended_design"));
    const design = d === "empty" || d === "invalid" ? null : d;

    const q = normalizeQuestions(get("needed_questions"), spec);
    for (const bad of q.invalid) flag("needed_questions", "invalid", bad);

    const fields = {} as Record<ProfileField, string | null>;
    for (const f of spec.fields) {
      const v = normalizeField(f, get(f));
      if (v === "empty") flag(f, "missing");
      if (v === "invalid") flag(f, "invalid", get(f));
      fields[f] = v === "empty" || v === "invalid" ? null : v;
    }
    rows.push({ id: caseId, description: get("description"), design, questions: design === null ? null : q.fields, fields });
  });
  return { rows, problems };
}

/** The reference answers from a cases file, in the same shape as a labeller's. */
export function fromCase(c: EvalCase): Labelled {
  const fields = {} as Record<ProfileField, string | null>;
  for (const f of FIELDS) fields[f] = String(c.profile[f]);
  return {
    id: c.id,
    description: c.description,
    design: c.expected,
    questions: c.expected === "needs_info" ? ((c.expectedQuestions ?? []) as ProfileField[]) : [],
    fields,
  };
}

// ---------- comparison ----------

export interface Disagreement {
  caseId: string;
  item: string;
  a: string;
  b: string;
  kind: "different_value" | "a_unknown" | "b_unknown" | "design" | "questions";
}

export interface FieldAgreement {
  field: ProfileField;
  n: number;
  agree: number;
  differentValue: number;
  aUnknown: number;
  bUnknown: number;
}

export interface Comparison {
  aName: string;
  bName: string;
  shared: number;
  onlyA: string[];
  onlyB: string[];
  descriptionMismatch: string[];
  design: { n: number; agree: number; kappa: number | null };
  questions: { n: number; exact: number; meanOverlap: number | null };
  fields: FieldAgreement[];
  fieldsTotal: { n: number; agree: number };
  disagreements: Disagreement[];
}

const normText = (s: string) => s.normalize("NFKC").replace(/\s+/g, " ").trim();

/** Cohen's kappa for two raters over the same items. null when chance agreement is 1 (kappa is undefined). */
export function cohensKappa(pairs: readonly (readonly [string, string])[]): number | null {
  const n = pairs.length;
  if (n === 0) return null;
  const categories = [...new Set(pairs.flat())];
  const observed = pairs.filter(([x, y]) => x === y).length / n;
  const chance = categories.reduce(
    (sum, c) => sum + (pairs.filter(([x]) => x === c).length / n) * (pairs.filter(([, y]) => y === c).length / n),
    0,
  );
  return chance === 1 ? null : (observed - chance) / (1 - chance);
}

const jaccard = (x: readonly string[], y: readonly string[]) => {
  const union = new Set([...x, ...y]);
  if (union.size === 0) return 1;
  return x.filter((v) => y.includes(v)).length / union.size;
};

const list = (xs: readonly string[]) => (xs.length ? [...xs].sort().join(" ") : "(none)");

export function compare(aName: string, a: readonly Labelled[], bName: string, b: readonly Labelled[], spec: LabelSpec = V01_LABELS): Comparison {
  const byA = new Map(a.map((r) => [r.id, r]));
  const byB = new Map(b.map((r) => [r.id, r]));
  const ids = [...byA.keys()].filter((id) => byB.has(id)).sort();
  const disagreements: Disagreement[] = [];
  const descriptionMismatch: string[] = [];

  const designPairs: [string, string][] = [];
  const overlaps: number[] = [];
  let exactQuestions = 0;
  const fieldStats = new Map<ProfileField, FieldAgreement>(
    spec.fields.map((f) => [f, { field: f, n: 0, agree: 0, differentValue: 0, aUnknown: 0, bUnknown: 0 }]),
  );

  for (const id of ids) {
    const x = byA.get(id);
    const y = byB.get(id);
    if (!x || !y) continue;
    if (normText(x.description) !== normText(y.description)) descriptionMismatch.push(id);

    if (x.design !== null && y.design !== null) {
      designPairs.push([x.design, y.design]);
      if (x.design !== y.design) disagreements.push({ caseId: id, item: "design", a: x.design, b: y.design, kind: "design" });
      if (x.design === "needs_info" && y.design === "needs_info" && x.questions && y.questions) {
        overlaps.push(jaccard(x.questions, y.questions));
        if (list(x.questions) === list(y.questions)) exactQuestions++;
        else disagreements.push({ caseId: id, item: "needed_questions", a: list(x.questions), b: list(y.questions), kind: "questions" });
      }
    }

    for (const f of spec.fields) {
      const stat = fieldStats.get(f);
      const va = f === "volumePerDay" ? volumeKey(x.fields[f]) : x.fields[f];
      const vb = f === "volumePerDay" ? volumeKey(y.fields[f]) : y.fields[f];
      if (!stat || va === null || vb === null) continue;
      stat.n++;
      if (va === vb) {
        stat.agree++;
        continue;
      }
      const kind = va === "unknown" ? "a_unknown" : vb === "unknown" ? "b_unknown" : "different_value";
      if (kind === "a_unknown") stat.aUnknown++;
      else if (kind === "b_unknown") stat.bUnknown++;
      else stat.differentValue++;
      disagreements.push({ caseId: id, item: f, a: x.fields[f] ?? "", b: y.fields[f] ?? "", kind });
    }
  }

  const fields = [...fieldStats.values()];
  return {
    aName,
    bName,
    shared: ids.length,
    onlyA: [...byA.keys()].filter((id) => !byB.has(id)).sort(),
    onlyB: [...byB.keys()].filter((id) => !byA.has(id)).sort(),
    descriptionMismatch,
    design: {
      n: designPairs.length,
      agree: designPairs.filter(([p, q]) => p === q).length,
      kappa: cohensKappa(designPairs),
    },
    questions: {
      n: overlaps.length,
      exact: exactQuestions,
      meanOverlap: overlaps.length ? overlaps.reduce((s, v) => s + v, 0) / overlaps.length : null,
    },
    fields,
    fieldsTotal: { n: fields.reduce((s, f) => s + f.n, 0), agree: fields.reduce((s, f) => s + f.agree, 0) },
    disagreements,
  };
}

// ---------- reference ----------

/** One case in the reference: the values both labellers agree on, and the names of what they do not. */
export interface ReferenceCase {
  caseId: string;
  /** The design both labellers chose, or null when they differ or one cell could not be read. */
  design: Design | null;
  /** The questions both labellers would ask, when both chose needs_info and agree. */
  neededQuestions: ProfileField[] | null;
  /** The questionnaire fields both agree on. volumePerDay is the band, not the raw number. */
  agreed: Partial<Record<ProfileField, string>>;
  /** recommended_design, needed_questions and questionnaire fields that are not in the reference. */
  contested: string[];
  /** The design differs, or one chose needs_info and the other a design, or a design cell is unreadable. */
  contestedCase: boolean;
}

export interface Reference {
  cases: ReferenceCase[];
  onlyA: string[];
  onlyB: string[];
  /** Questionnaire fields per case. The counts below use only these. */
  fieldsPerCase: number;
  fieldsInReference: number;
  fieldsContested: number;
  contestedCases: string[];
}

/**
 * The reference rule: a field is part of the reference for a case only where both labellers agree
 * (both "unknown" is agreement; volumePerDay agrees when both are in the same band). Where they differ,
 * or a cell could not be read, the field is contested and excluded from field scoring.
 */
export function buildReference(a: readonly Labelled[], b: readonly Labelled[]): Reference {
  const byA = new Map(a.map((r) => [r.id, r]));
  const byB = new Map(b.map((r) => [r.id, r]));
  const ids = [...byA.keys()].filter((id) => byB.has(id)).sort();
  const cases: ReferenceCase[] = [];

  for (const id of ids) {
    const x = byA.get(id);
    const y = byB.get(id);
    if (!x || !y) continue;
    const contested: string[] = [];
    const agreed: Partial<Record<ProfileField, string>> = {};

    const designsKnown = x.design !== null && y.design !== null;
    const sameDesign = designsKnown && x.design === y.design;
    if (!sameDesign) contested.push("recommended_design");
    let neededQuestions: ProfileField[] | null = null;
    if (sameDesign && x.design === "needs_info") {
      if (x.questions && y.questions && list(x.questions) === list(y.questions)) neededQuestions = [...x.questions].sort();
      else contested.push("needed_questions");
    }

    for (const f of FIELDS) {
      const va = f === "volumePerDay" ? volumeKey(x.fields[f]) : x.fields[f];
      const vb = f === "volumePerDay" ? volumeKey(y.fields[f]) : y.fields[f];
      if (va !== null && vb !== null && va === vb) agreed[f] = va;
      else contested.push(f);
    }
    cases.push({ caseId: id, design: sameDesign ? (x.design as Design) : null, neededQuestions, agreed, contested, contestedCase: !sameDesign });
  }

  const fieldsInReference = cases.reduce((n, c) => n + Object.keys(c.agreed).length, 0);
  return {
    cases,
    onlyA: [...byA.keys()].filter((id) => !byB.has(id)).sort(),
    onlyB: [...byB.keys()].filter((id) => !byA.has(id)).sort(),
    fieldsPerCase: FIELDS.length,
    fieldsInReference,
    fieldsContested: cases.length * FIELDS.length - fieldsInReference,
    contestedCases: cases.filter((c) => c.contestedCase).map((c) => c.caseId),
  };
}

// ---------- report ----------

const pct = (n: number, d: number) => (d === 0 ? "n/a" : `${((100 * n) / d).toFixed(0)}% (${n}/${d})`);

export function formatProblems(name: string, rows: number, problems: readonly Problem[]): string {
  const lines = [`${name}: ${rows} cases read.`];
  const by = (kind: Problem["kind"]) => problems.filter((p) => p.kind === kind);
  if (problems.length === 0) return lines.join("\n");
  const missing = by("missing");
  const invalid = by("invalid");
  const dups = by("duplicate_case");
  if (missing.length) lines.push(`  ${missing.length} empty cells (not scored): ${missing.slice(0, 12).map((p) => `${p.caseId}/${p.column}`).join(", ")}${missing.length > 12 ? ", ..." : ""}`);
  if (invalid.length) lines.push(`  ${invalid.length} invalid values (not scored): ${invalid.slice(0, 12).map((p) => `${p.caseId}/${p.column}="${p.value}"`).join(", ")}${invalid.length > 12 ? ", ..." : ""}`);
  if (dups.length) lines.push(`  ${dups.length} repeated case_id (the first row is used): ${dups.map((p) => p.caseId).join(", ")}`);
  return lines.join("\n");
}

export function formatComparison(c: Comparison): string {
  const out: string[] = [];
  out.push(`== ${c.aName}  vs  ${c.bName} ==`);
  out.push(`Cases in both: ${c.shared}`);
  if (c.onlyA.length) out.push(`Only in ${c.aName}: ${c.onlyA.join(", ")}`);
  if (c.onlyB.length) out.push(`Only in ${c.bName}: ${c.onlyB.join(", ")}`);
  if (c.descriptionMismatch.length) out.push(`WARNING: the description differs between the two sources for: ${c.descriptionMismatch.join(", ")}`);

  out.push("");
  out.push(`Design agreement: ${pct(c.design.agree, c.design.n)}   Cohen's kappa: ${c.design.kappa === null ? "n/a" : c.design.kappa.toFixed(2)}`);
  out.push(
    `Questions, where both say need more information: ${c.questions.n} case(s), exact match ${pct(c.questions.exact, c.questions.n)}, mean overlap ${c.questions.meanOverlap === null ? "n/a" : c.questions.meanOverlap.toFixed(2)}`,
  );

  out.push("");
  out.push("Field agreement (volumePerDay is compared by band: unknown, at or below 200 a day, above):");
  const w = Math.max(...c.fields.map((f) => f.field.length), 10);
  out.push(`  ${"field".padEnd(w)}  ${"agree".padEnd(12)} different  ${c.aName.slice(0, 8).padEnd(8)}=unknown  ${c.bName.slice(0, 8).padEnd(8)}=unknown`);
  for (const f of c.fields) {
    out.push(`  ${f.field.padEnd(w)}  ${pct(f.agree, f.n).padEnd(12)} ${String(f.differentValue).padEnd(9)} ${String(f.aUnknown).padEnd(17)} ${f.bUnknown}`);
  }
  out.push(`  ${"all fields".padEnd(w)}  ${pct(c.fieldsTotal.agree, c.fieldsTotal.n)}`);

  out.push("");
  out.push(`Disagreements (${c.disagreements.length}):`);
  if (c.disagreements.length === 0) out.push("  none");
  for (const d of c.disagreements) {
    out.push(`  ${d.caseId}  ${d.item}: ${c.aName}="${d.a}"  ${c.bName}="${d.b}"  [${d.kind}]`);
  }
  return out.join("\n");
}
