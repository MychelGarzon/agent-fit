/**
 * Scores filled labelling templates. No API calls. For the project owner only: never give a
 * labeller the cases file or this script's output, because both contain the reference answers.
 *
 *   node src/score-labels.ts <labeller1.csv> --cases <cases.json>
 *       one labeller against a cases file
 *   node src/score-labels.ts <labeller1.csv> <labeller2.csv>
 *       agreement between two labellers
 *   node src/score-labels.ts <labeller1.csv> <labeller2.csv> --cases <cases.json>
 *       both of the above, and each labeller against the cases file
 *
 *   node src/score-labels.ts --reference <fileA> <fileB> [--reference-out <file>]
 *       builds the reference from two labellers: a field is in the reference for a case only where
 *       both agree (both unknown counts as agreement); where they differ it is contested and left out
 *       of field scoring. Writes evals/holdout/labels/reference.json (ids and option values only).
 *
 *   --holdout <file>   also check that each labeller file covers the ids of the holdout file (h01 to
 *                      h10) and of the real-task file (r01 to r05). Those rows have no labels yet, so
 *                      this only checks coverage.
 *   --real <file>      the real-task file to use with --holdout (default evals/real/cases.json)
 *   --json <file>      also write the full result as JSON
 *
 * Exit code: 0 when the files could be scored (agreement is reported, not enforced), 2 on a usage
 * or file error.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadCases } from "./cases.ts";
import { loadHoldout } from "./holdout.ts";
import { REAL_URL, loadReal } from "./real.ts";
import {
  LabelFileError,
  buildReference,
  compare,
  formatComparison,
  formatProblems,
  fromCase,
  parseLabelCsv,
  type Comparison,
  type Labelled,
} from "./labels.ts";

const USAGE = `Usage:
  node src/score-labels.ts <labeller1.csv> --cases <cases.json>
  node src/score-labels.ts <labeller1.csv> <labeller2.csv> [--cases <cases.json>]
  node src/score-labels.ts --reference <fileA> <fileB> [--reference-out <file>]
Options:
  --holdout <file>   check the labeller files cover the holdout ids and the real-task ids (coverage only, labels are pending)
  --real <file>      real-task file to use with --holdout (default evals/real/cases.json)
  --json <file>      also write the result as JSON`;

function fail(message: string): never {
  console.error(`${message}\n\n${USAGE}`);
  process.exit(2);
}

const files: string[] = [];
let casesPath: string | undefined;
let jsonPath: string | undefined;
let holdoutPath: string | undefined;
let referenceFiles: [string, string] | undefined;
let referenceOut = fileURLToPath(new URL("../holdout/labels/reference.json", import.meta.url));
let realPath: string | undefined;
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  const arg = args[i] ?? "";
  if (arg === "--cases") casesPath = args[++i] ?? fail("--cases needs a file.");
  else if (arg === "--holdout") holdoutPath = args[++i] ?? fail("--holdout needs a file.");
  else if (arg === "--reference") referenceFiles = [args[++i] ?? fail("--reference needs two files."), args[++i] ?? fail("--reference needs two files.")];
  else if (arg === "--reference-out") referenceOut = resolve(args[++i] ?? fail("--reference-out needs a file."));
  else if (arg === "--real") realPath = args[++i] ?? fail("--real needs a file.");
  else if (arg === "--json") jsonPath = args[++i] ?? fail("--json needs a file.");
  else if (arg === "-h" || arg === "--help") {
    console.log(USAGE);
    process.exit(0);
  } else if (arg.startsWith("--")) fail(`Unknown option ${arg}.`);
  else files.push(arg);
}
if (referenceFiles) {
  if (files.length > 0 || casesPath || holdoutPath) fail("--reference takes its own two files and cannot be combined with other inputs.");
  const read = (file: string) => {
    try {
      const { rows, problems } = parseLabelCsv(readFileSync(file, "utf8"));
      console.log(formatProblems(basename(file), rows.length, problems));
      return rows;
    } catch (e) {
      return fail(`${file}: ${(e as Error).message}`);
    }
  };
  const [fileA, fileB] = referenceFiles;
  const ref = buildReference(read(fileA), read(fileB));
  const out = {
    rule: "A field is in the reference for a case only where both labellers agree (both unknown counts as agreement; volumePerDay agrees when both are in the same band). Where they differ the field is contested and excluded from field scoring. A case is contested when recommended_design differs, or one labeller chose need_more_information and the other a design.",
    labeller_files: [basename(fileA), basename(fileB)],
    counts: {
      cases: ref.cases.length,
      fields_per_case: ref.fieldsPerCase,
      fields_in_reference: ref.fieldsInReference,
      fields_contested: ref.fieldsContested,
      contested_cases: ref.contestedCases,
      only_in_first: ref.onlyA,
      only_in_second: ref.onlyB,
    },
    cases: ref.cases.map((c) => ({
      case_id: c.caseId,
      recommended_design: c.design,
      needed_questions: c.neededQuestions,
      agreed: c.agreed,
      contested: c.contested,
      contested_case: c.contestedCase,
    })),
  };
  mkdirSync(dirname(referenceOut), { recursive: true });
  writeFileSync(referenceOut, JSON.stringify(out, null, 2) + "\n");
  console.log(`Reference: ${ref.cases.length} cases, ${ref.fieldsInReference} of ${ref.cases.length * ref.fieldsPerCase} fields in the reference, ${ref.fieldsContested} contested, contested cases: [${ref.contestedCases.join(", ")}].`);
  console.log(`Wrote ${referenceOut}`);
  process.exit(0);
}
if (files.length === 0 || files.length > 2) fail("Give one or two labeller files.");
if (files.length === 1 && !casesPath && !holdoutPath) fail("With one labeller file, --cases is required (or --holdout, to check coverage only).");

const labellers: { name: string; rows: Labelled[] }[] = files.map((file, i) => {
  const name = files.length === 2 ? `labeller${i + 1}` : "labeller";
  try {
    const { rows, problems } = parseLabelCsv(readFileSync(file, "utf8"));
    console.log(formatProblems(`${name} (${basename(file)})`, rows.length, problems));
    return { name, rows };
  } catch (e) {
    if (e instanceof LabelFileError) fail(`${file}: ${e.message}`);
    return fail(`${file}: ${(e as Error).message}`);
  }
});

let reference: Labelled[] | undefined;
if (casesPath) {
  try {
    reference = loadCases(pathToFileURL(resolve(casesPath))).map(fromCase);
  } catch (e) {
    fail(`${casesPath}: ${(e as Error).message}`);
  }
  console.log(`cases (${basename(casesPath)}): ${reference.length} cases read.`);
}

if (holdoutPath) {
  let ids: string[];
  try {
    const holdout = loadHoldout(pathToFileURL(resolve(holdoutPath)));
    const real = loadReal(realPath ? pathToFileURL(resolve(realPath)) : REAL_URL);
    ids = [...holdout, ...real].map((c) => c.id);
    const labelled = [...holdout, ...real].filter((c) => c.label_source !== "pending").length;
    console.log(
      `holdout (${basename(holdoutPath)}) and real (${realPath ? basename(realPath) : "cases.json"}): ${ids.length} cases read, ${labelled} labelled, ${ids.length - labelled} pending.`,
    );
  } catch (e) {
    fail(`${holdoutPath}: ${(e as Error).message}`);
  }
  for (const l of labellers) {
    const have = new Set(l.rows.map((r) => r.id));
    const missing = ids.filter((id) => !have.has(id));
    const extra = [...have].filter((id) => !ids.includes(id));
    console.log(`${l.name} covers ${ids.length - missing.length}/${ids.length} holdout and real ids.` + (missing.length ? ` Missing: ${missing.join(", ")}.` : "") + (extra.length ? ` Not in the holdout or real files: ${extra.join(", ")}.` : ""));
  }
}

const results: Comparison[] = [];
for (const l of labellers) if (reference) results.push(compare(l.name, l.rows, "cases", reference));
const [first, second] = labellers;
if (first && second) results.push(compare(first.name, first.rows, second.name, second.rows));

for (const r of results) {
  console.log("\n" + formatComparison(r));
  if (r.shared === 0) console.log("\nNo case_id appears in both sources, so nothing could be compared.");
}
if (jsonPath) {
  writeFileSync(jsonPath, JSON.stringify(results, null, 2) + "\n");
  console.log(`\nWrote ${jsonPath}`);
}
