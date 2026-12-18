/**
 * Agreement between the two LLM labellers (claude.csv and gemini.csv) on the holdout and real
 * cases, using the scorer's own two-labeller comparison. Writes evals/holdout/labels/agreement-llm.md.
 * The report holds case ids and option values only: no post text and no task text.
 *
 *   node src/agreement-llm.ts
 *       claude.csv vs gemini.csv, written to agreement-llm.md
 *   node src/agreement-llm.ts --a claude-v2.csv --b gemini.csv --out agreement-llm-v2.md --reference
 *       other files, and a section with the reference rule and its counts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { buildReference, compare, parseLabelCsv, type Comparison, type Labelled, type Reference } from "./labels.ts";

const pct = (n: number, d: number) => (d === 0 ? "n/a" : `${((100 * n) / d).toFixed(0)}% (${n}/${d})`);
const cell = (s: string) => s.replace(/\|/g, "\\|") || "(empty)";

/** Cases where the designs differ, including one labeller asking for more information and the other choosing a design. */
export function contestedCases(a: readonly Labelled[], b: readonly Labelled[]): string[] {
  const byB = new Map(b.map((r) => [r.id, r]));
  return a
    .filter((x) => {
      const y = byB.get(x.id);
      return y !== undefined && x.design !== null && y.design !== null && x.design !== y.design;
    })
    .map((x) => x.id)
    .sort();
}

export function agreementReport(c: Comparison, contested: readonly string[], unreadable: readonly string[], reference?: Reference): string {
  const L: string[] = [];
  const itemName = (item: string) => (item === "design" ? "recommended_design" : item);
  L.push("# Agreement between the two LLM labellers");
  L.push("");
  L.push(`contested_cases: [${contested.join(", ")}]`);
  L.push("");
  L.push(`${c.aName} and ${c.bName} compared on the ${c.shared} cases both labelled, from h01 to h10 and r01 to r05. This file holds ids and option values only.`);
  L.push(`contested_cases are the cases where recommended_design differs, including one labeller choosing need_more_information and the other a design.`);
  if (c.onlyA.length) L.push(`Not compared, only in ${c.aName}: ${c.onlyA.join(", ")}`);
  if (c.onlyB.length) L.push(`Not compared, only in ${c.bName}: ${c.onlyB.join(", ")}`);
  if (c.descriptionMismatch.length) L.push(`The description column differs between the two files for: ${c.descriptionMismatch.join(", ")}`);
  if (unreadable.length) L.push(`Cells that could not be read (not scored): ${unreadable.join(", ")}`);
  L.push("");
  L.push("## Design");
  L.push("");
  L.push(`- Agreement on recommended_design: ${pct(c.design.agree, c.design.n)}`);
  L.push(`- Cohen's kappa: ${c.design.kappa === null ? "n/a (undefined when chance agreement is 1)" : c.design.kappa.toFixed(2)}`);
  L.push(`- Where both chose need_more_information: ${c.questions.n} case(s), same needed_questions in ${pct(c.questions.exact, c.questions.n)}`);
  L.push("- With this few cases a kappa is a rough guide, not a precise estimate.");
  L.push("");
  L.push("## Per-field agreement");
  L.push("");
  L.push(`| field | agree | different value | ${c.aName} unknown only | ${c.bName} unknown only |`);
  L.push("|---|---|---|---|---|");
  for (const f of c.fields) L.push(`| ${f.field} | ${pct(f.agree, f.n)} | ${f.differentValue} | ${f.aUnknown} | ${f.bUnknown} |`);
  L.push(`| all fields | ${pct(c.fieldsTotal.agree, c.fieldsTotal.n)} | | | |`);
  L.push("");
  L.push("volumePerDay is compared by band (unknown, at or below 200 a day, above 200 a day); the tables below show the raw values.");
  L.push("");
  L.push("## Differences");
  const items = [...new Set(c.disagreements.map((d) => d.item))];
  if (items.length === 0) L.push("", "None.");
  for (const item of items) {
    L.push("", `### ${itemName(item)}`, "", `| case_id | ${c.aName} | ${c.bName} |`, "|---|---|---|");
    for (const d of c.disagreements.filter((x) => x.item === item)) L.push(`| ${d.caseId} | ${cell(d.a)} | ${cell(d.b)} |`);
  }
  if (reference) {
    L.push("", "## Reference rule", "");
    L.push("A field is part of the reference for a case only where both labellers agree. Both \"unknown\" counts as agreement, and volumePerDay agrees when both are in the same band.");
    L.push("Where they differ, the field is contested and is excluded from field scoring.");
    L.push("A case whose recommended_design differs, or where one labeller chose need_more_information and the other a design, is a contested case. Contested cases are reported separately and are not scored as a whole.");
    L.push("");
    const total = reference.cases.length * reference.fieldsPerCase;
    L.push(`- Cases: ${reference.cases.length}, with ${reference.fieldsPerCase} questionnaire fields each (${total} fields)`);
    L.push(`- Fields in the reference: ${reference.fieldsInReference} (${pct(reference.fieldsInReference, total)})`);
    L.push(`- Fields contested: ${reference.fieldsContested} (${pct(reference.fieldsContested, total)})`);
    L.push(`- Contested cases: ${reference.contestedCases.length} [${reference.contestedCases.join(", ")}]`);
    L.push("- The field counts cover the nine questionnaire fields. recommended_design and needed_questions are handled through contested cases.");
    const rows = reference.cases.filter((x) => x.contested.length > 0);
    L.push("", "### Contested fields by case", "", "| case_id | contested |", "|---|---|");
    for (const r of rows) L.push(`| ${r.caseId} | ${r.contested.join(", ")} |`);
    if (rows.length === 0) L.push("| (none) | |");
  }
  return L.join("\n") + "\n";
}

function main() {
  const args = process.argv.slice(2);
  const get = (flag: string, fallback: string) => (args.includes(flag) ? (args[args.indexOf(flag) + 1] ?? fallback) : fallback);
  const fileA = get("--a", "claude.csv");
  const fileB = get("--b", "gemini.csv");
  const out = get("--out", "agreement-llm.md");
  const nameA = basename(fileA, ".csv");
  const nameB = basename(fileB, ".csv");
  const labels = (name: string) => parseLabelCsv(readFileSync(new URL(`../holdout/labels/${name}`, import.meta.url), "utf8"));
  const wanted = (r: Labelled) => /^[hr]\d{2}$/.test(r.id);
  const a = labels(fileA);
  const b = labels(fileB);
  const rowsA = a.rows.filter(wanted);
  const rowsB = b.rows.filter(wanted);
  const c = compare(nameA, rowsA, nameB, rowsB);
  const contested = contestedCases(rowsA, rowsB);
  const unreadable = [
    ...a.problems.filter((p) => p.kind !== "duplicate_case").map((p) => `${nameA} ${p.caseId}/${p.column}`),
    ...b.problems.filter((p) => p.kind !== "duplicate_case").map((p) => `${nameB} ${p.caseId}/${p.column}`),
  ];
  const reference = args.includes("--reference") ? buildReference(rowsA, rowsB) : undefined;
  writeFileSync(fileURLToPath(new URL(`../holdout/labels/${out}`, import.meta.url)), agreementReport(c, contested, unreadable, reference));
  console.log(`Wrote ${out}: ${c.shared} cases, design agreement ${pct(c.design.agree, c.design.n)}, kappa ${c.design.kappa === null ? "n/a" : c.design.kappa.toFixed(2)}, all fields ${pct(c.fieldsTotal.agree, c.fieldsTotal.n)}.`);
  console.log(`contested_cases: [${contested.join(", ")}]`);
  if (reference) console.log(`reference: ${reference.fieldsInReference} fields in, ${reference.fieldsContested} contested, ${reference.contestedCases.length} contested case(s)`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
