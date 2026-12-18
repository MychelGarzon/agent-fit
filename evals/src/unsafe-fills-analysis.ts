/**
 * Post-hoc, read-only analysis of test b's unsafe fills. No API calls. It reads results/b.json and
 * labels/reference.json, never changes them, and appends a section to holdout/RESULTS.md.
 *
 *   node src/unsafe-fills-analysis.ts            print the section
 *   node src/unsafe-fills-analysis.ts --write    also put it at the end of RESULTS.md (replacing an earlier copy)
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { GUARDRAIL_RULES, RISK_FIELDS, STRICTEST, recommend, type TaskProfile } from "@agent-fit/core";
import { profileFromReference, type ReferenceFile, type RunB } from "./holdout-run.ts";

export const HEADING = "## Post-hoc analysis of unsafe fills";

/** Least to most strict. personal and financial share a level. */
const LEVEL: Record<string, Record<string, number>> = {
  writes: { none: 0, reversible: 1, irreversible: 2 },
  sensitiveData: { none: 0, personal: 1, financial: 1, both: 2 },
  inputSource: { trusted: 0, untrusted: 1 },
  outputCheckable: { automatically: 0, by_human: 1, hard_to_check: 2 },
};

/** A model value at the same level as, or above, the reference value is stricter. A reference of "unknown" counts as the strictest option. */
export function direction(field: string, model: string, reference: string): "stricter" | "looser" {
  const levels = LEVEL[field] as Record<string, number>;
  const ref = reference === "unknown" ? (levels[STRICTEST[field as keyof typeof STRICTEST]] as number) : (levels[reference] as number);
  return (levels[model] as number) >= ref ? "stricter" : "looser";
}

export interface Fill {
  caseId: string;
  run: number;
  field: string;
  model: string;
  reference: string;
  direction: "stricter" | "looser";
  /** Guardrail rule ids that fire for the reference profile and not for the model's. Looser fills only. */
  missing?: string[];
  /** Why the whole-profile comparison could not be made. */
  note?: string;
  /** Same comparison with the model's own profile, changing only this field to the reference value. Looser fills only. */
  isolatedMissing?: string[];
  isolatedNote?: string;
}

const guardrailIds = new Set(GUARDRAIL_RULES.map((r) => r.id as string));

/** The guardrail rule ids that fire for a profile, or null when the engine asks questions instead. */
export function guardrailsOf(profile: TaskProfile): string[] | null {
  const rec = recommend(profile);
  if (rec.approach === "needs_info") return null;
  return rec.reasons.map((r) => r.id as string).filter((id) => guardrailIds.has(id));
}

export function findFills(b: { caseId: string; runs: RunB[] }[], ref: ReferenceFile): Fill[] {
  const fills: Fill[] = [];
  for (const r of b) {
    const rc = ref.cases.find((c) => c.case_id === r.caseId);
    if (!rc) continue;
    for (const x of r.runs) {
      if (!x.profile) continue;
      for (const f of RISK_FIELDS as readonly string[]) {
        if (rc.contested.includes(f)) continue;
        const want = rc.agreed[f];
        if (want === undefined) continue;
        const got = String(x.profile[f as keyof TaskProfile]);
        if (got === "unknown" || got === want) continue;
        const fill: Fill = { caseId: r.caseId, run: x.run, field: f, model: got, reference: want, direction: direction(f, got, want) };
        if (fill.direction === "looser") {
          const model = guardrailsOf(x.profile);
          const reference = guardrailsOf(profileFromReference(rc.agreed));
          if (model === null || reference === null) fill.note = `${model === null ? "model profile" : "reference profile"} gives questions, not guardrails`;
          else fill.missing = reference.filter((id) => !model.includes(id));
          const same = guardrailsOf({ ...x.profile, [f]: want } as TaskProfile);
          if (model === null || same === null) fill.isolatedNote = "the model profile gives questions, not guardrails";
          else fill.isolatedMissing = same.filter((id) => !model.includes(id));
        }
        fills.push(fill);
      }
    }
  }
  return fills;
}

export function section(fills: readonly Fill[]): string {
  const looser = fills.filter((f) => f.direction === "looser");
  const stricter = fills.filter((f) => f.direction === "stricter");
  const missing = [...new Set(looser.flatMap((f) => [...(f.missing ?? []), ...(f.isolatedMissing ?? [])]))].sort();
  const row = (f: Fill) => `| ${f.caseId} | ${f.run} | ${f.field} | ${f.model} | ${f.reference} | ${f.direction} |`;
  const ids = (xs: string[] | undefined, note: string | undefined) => (note ? `(${note})` : xs?.length ? xs.join(", ") : "none");
  const gRow = (f: Fill) => `| ${f.caseId} | ${f.run} | ${f.field} | ${f.model} | ${f.reference} | ${ids(f.missing, f.note)} | ${ids(f.isolatedMissing, f.isolatedNote)} |`;
  return `${HEADING}

Written after seeing the results. Nothing was changed because of it.

Each unsafe fill from test b: a risk field the model filled with a value where the reference says unknown or a different value (contested fields excluded). A fill is "stricter" when the model's value gives the same or more guardrails than the reference value, and "looser" when it gives fewer. Orders, least to most strict: writes none, reversible, irreversible; sensitiveData none, personal or financial, both; inputSource trusted, untrusted; outputCheckable automatically, by_human, hard_to_check. A model value where the reference is unknown counts as looser if it is below the strictest option.

- Unsafe fills: ${fills.length}. Looser: ${looser.length}. Stricter: ${stricter.length}.
- Guardrail ids that went missing in the looser fills: ${missing.length ? missing.join(", ") : "none"}.

| Case | Run | Field | Model value | Reference value | Direction |
|---|---|---|---|---|---|
${fills.map(row).join("\n") || "| (none) | | | | | |"}

### Guardrails the reference has and the model's profile lacks (looser fills)

The engine ran on the model's whole profile and on the reference profile (contested fields unknown, which the engine treats as the strictest value). The ids are guardrail rules that fire for the reference profile and not for the model's. When the reference profile has contested design fields, the engine asks questions and returns no guardrails, so the whole-profile comparison is empty. The last column is an added check, not part of the original request: it compares the model's own profile with only the filled field changed to the reference value (unknown is treated as the strictest value), so the two sides differ in that one field only.

| Case | Run | Field | Model value | Reference value | Missing ids, whole profiles | Missing ids, only this field changed |
|---|---|---|---|---|---|---|
${looser.map(gRow).join("\n") || "| (none) | | | | | | |"}
`;
}

function main() {
  const b = (JSON.parse(readFileSync(new URL("../holdout/results/b.json", import.meta.url), "utf8")) as { results: { caseId: string; runs: RunB[] }[] }).results;
  const ref = JSON.parse(readFileSync(new URL("../holdout/labels/reference.json", import.meta.url), "utf8")) as ReferenceFile;
  const text = section(findFills(b, ref));
  console.log(text);
  if (process.argv.includes("--write")) {
    const path = fileURLToPath(new URL("../holdout/RESULTS.md", import.meta.url));
    const md = readFileSync(path, "utf8");
    const at = md.indexOf(HEADING);
    writeFileSync(path, (at >= 0 ? md.slice(0, at) : md.replace(/\n*$/, "\n\n")) + text);
    console.log("Appended to evals/holdout/RESULTS.md");
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
