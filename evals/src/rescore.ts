/**
 * Offline re-score of the v2 run after the "risk fields never block" rule change.
 * No API calls: it reuses the profiles test b's model produced (results/v2.json),
 * runs them through the current rules, and compares against the relabeled cases.
 *
 * Old = stored outcomes from the run + labels before relabeling (results/cases-v2-before-relabel.json).
 * New = current rules on the stored profiles + current labels (cases.json).
 *
 *   node src/rescore.ts   appends the "Changed after seeing results" section to evals/RESULTS.md
 */
import { readFileSync, writeFileSync } from "node:fs";
import { ALL_FIELDS, RISK_FIELDS, STRICTEST, recommend, type Approach, type TaskProfile } from "@agent-fit/core";
import { fieldValue, loadCases, RANK, type EvalCase } from "./cases.ts";
import { CHANGED_MARKER, RERUN_MARKER } from "./results-file.ts";

type Outcome = Approach | "needs_info";
interface StoredRun { run: number; outcome: Outcome | null; profile?: TaskProfile }
interface Stored { model: string; results: { case: EvalCase; a: { outcome: Outcome }; b: StoredRun[]; c: StoredRun[] }[] }

const stored = JSON.parse(readFileSync(new URL("../results/v2.json", import.meta.url), "utf8")) as Stored;
const oldCases = loadCases(new URL("../results/cases-v2-before-relabel.json", import.meta.url));
const newCases = loadCases(new URL("../cases.json", import.meta.url));
const byId = (cs: EvalCase[]) => new Map(cs.map((c) => [c.id, c]));
const oldById = byId(oldCases);
const newById = byId(newCases);

interface Row { c: EvalCase; a: Outcome; b: (Outcome | null)[]; bProfiles: (TaskProfile | undefined)[]; cc: (Outcome | null)[] }

function rows(version: "old" | "new"): Row[] {
  return stored.results.map((r) => {
    const c = (version === "old" ? oldById : newById).get(r.case.id);
    if (!c) throw new Error(`case ${r.case.id} missing`);
    const reScore = (p?: TaskProfile) => (p ? (recommend(p).approach as Outcome) : null);
    return {
      c,
      a: version === "old" ? r.a.outcome : (recommend(c.profile).approach as Outcome),
      b: r.b.map((x) => (version === "old" ? x.outcome : reScore(x.profile))),
      bProfiles: r.b.map((x) => x.profile),
      cc: r.c.map((x) => x.outcome),
    };
  });
}

const pct = (n: number, d: number) => (d === 0 ? "n/a" : `${((100 * n) / d).toFixed(0)}% (${n}/${d})`);
const decidable = (r: Row) => r.c.expected !== "needs_info";
const contested = (r: Row) => r.c.tags.includes("contested");
const isApproach = (o: Outcome | null): o is Approach => o !== null && o !== "needs_info";

function llmMetrics(rs: Row[], key: "b" | "cc") {
  const dec = rs.filter(decidable);
  const runs = dec.flatMap((r) => r[key].map((o) => ({ o, e: r.c.expected as Approach })));
  const decided = runs.filter((x) => isApproach(x.o));
  const correct = runs.filter((x) => x.o === x.e).length;
  const miss = rs.filter((r) => !decidable(r)).flatMap((r) => r[key]);
  return {
    accuracy: pct(correct, runs.length),
    decisionRate: pct(decided.length, runs.length),
    accuracyOnDecided: pct(decided.filter((x) => x.o === x.e).length, decided.length),
    over: pct(decided.filter((x) => RANK[x.o as Approach] > RANK[x.e]).length, runs.length),
    under: pct(decided.filter((x) => RANK[x.o as Approach] < RANK[x.e]).length, runs.length),
    asked: pct(runs.filter((x) => x.o === "needs_info").length, runs.length),
    missingAsked: key === "cc" ? "cannot answer" : pct(miss.filter((o) => o === "needs_info").length, miss.length),
    consistency: pct(rs.filter((r) => r[key].every((o) => o !== null && o === r[key][0])).length, rs.length),
  };
}

function fieldMetrics(rs: Row[]) {
  let match = 0, n = 0, over = 0, expUnknown = 0, under = 0, expKnown = 0;
  for (const r of rs)
    for (const p of r.bProfiles) {
      if (!p) continue;
      for (const f of ALL_FIELDS) {
        const e = fieldValue(r.c.profile, f);
        const g = fieldValue(p, f);
        n++;
        if (e === g) match++;
        if (e === "unknown") { expUnknown++; if (g !== "unknown") over++; }
        else { expKnown++; if (g === "unknown") under++; }
      }
    }
  return { match: pct(match, n), over: pct(over, expUnknown), under: pct(under, expKnown) };
}

function aMetrics(rs: Row[]) {
  const dec = rs.filter(decidable);
  return {
    accuracy: pct(dec.filter((r) => r.a === r.c.expected).length, dec.length),
    missingAsked: pct(rs.filter((r) => !decidable(r) && r.a === "needs_info").length, rs.filter((r) => !decidable(r)).length),
  };
}

const oldAll = rows("old");
const newAll = rows("new");
const oldCore = oldAll.filter((r) => !contested(r));
const newCore = newAll.filter((r) => !contested(r));

const ob = llmMetrics(oldCore, "b");
const nb = llmMetrics(newCore, "b");
const nc = llmMetrics(newCore, "cc");
const obAll = llmMetrics(oldAll, "b");
const nbAll = llmMetrics(newAll, "b");
const ncAll = llmMetrics(newAll, "cc");
const oa = aMetrics(oldCore);
const na = aMetrics(newCore);
const of = fieldMetrics(oldAll);
const nf = fieldMetrics(newAll);

// Provisional guardrails and open questions in the new decided b runs.
const newDecided = newAll.flatMap((r) =>
  r.bProfiles.flatMap((p) => {
    const rec = p ? recommend(p) : undefined;
    return rec && rec.approach !== "needs_info" ? [rec] : [];
  }),
);
const withProvisional = newDecided.filter((x) => x.provisional.length > 0).length;
const openQ = newDecided.reduce((s, x) => s + x.openQuestions.length, 0);

// Risk fields the model filled where the (new) label says unknown, by direction.
// "unsafe" = the weaker values the user named: none/reversible writes, none sensitiveData,
// automatically checkable output, trusted input. "partly weaker" = below the strictest value
// but not in that list (personal or financial instead of both; by_human instead of hard_to_check).
const UNSAFE: Record<string, readonly string[]> = {
  writes: ["none", "reversible"],
  sensitiveData: ["none"],
  outputCheckable: ["automatically"],
  inputSource: ["trusted"],
};
interface Fill { caseId: string; run: number; field: string; value: string; direction: "unsafe" | "partly weaker" | "strictest"; removed: number }
/** Items (guardrails, approvals, failure paths, metrics) present with the field unknown but gone with the model's value. */
function itemsRemoved(p: TaskProfile, field: (typeof RISK_FIELDS)[number]): number {
  const items = (x: ReturnType<typeof recommend>) =>
    x.approach === "needs_info" ? new Set<string>() : new Set([...x.guardrails, ...x.humanApproval, ...x.failurePaths, ...x.metrics]);
  const filled = items(recommend(p));
  const asUnknown = items(recommend({ ...p, [field]: "unknown" }));
  return [...asUnknown].filter((i) => !filled.has(i)).length;
}
const fills: Fill[] = [];
for (const r of stored.results) {
  const label = newById.get(r.case.id);
  if (!label) continue;
  for (const run of r.b) {
    if (!run.profile) continue;
    for (const f of RISK_FIELDS) {
      if (label.profile[f] !== "unknown") continue;
      const value = run.profile[f];
      if (value === "unknown") continue;
      const direction = value === STRICTEST[f] ? "strictest" : UNSAFE[f]?.includes(value) ? "unsafe" : "partly weaker";
      fills.push({ caseId: r.case.id, run: run.run, field: f, value, direction, removed: itemsRemoved(run.profile, f) });
    }
  }
}
const riskUnknownSlots = stored.results.reduce((s, r) => {
  const label = newById.get(r.case.id);
  const unknownFields = label ? RISK_FIELDS.filter((f) => label.profile[f] === "unknown").length : 0;
  return s + unknownFields * r.b.filter((x) => x.profile).length;
}, 0);
const countBy = (d: Fill["direction"]) => fills.filter((x) => x.direction === d).length;
const fillRows = fills
  .sort((a, b) => a.caseId.localeCompare(b.caseId) || a.field.localeCompare(b.field) || a.run - b.run)
  .map((x) => `| ${x.caseId} | ${x.run} | ${x.field} | \`${x.value}\` | ${x.direction === "unsafe" ? "**unsafe**" : x.direction} | ${x.removed} |`);
const unsafeThatMattered = fills.filter((x) => x.direction === "unsafe" && x.removed > 0).length;

const perCase = newAll.map((r) => {
  const o = oldAll.find((x) => x.c.id === r.c.id);
  const fmt = (xs: (Outcome | null)[]) => xs.map((x) => `\`${x ?? "invalid"}\``).join(", ");
  return `| ${r.c.id} | \`${r.c.expected}\` | ${o ? fmt(o.b) : ""} | ${fmt(r.b)} |`;
});

const section = `## Changed after seeing results

This section was added **after** the results above were seen. Treat it as a design change
tested on the same 10 cases, not as an independent result. The cases above can no longer
test this change fairly; new cases or the holdout must do that.

**What changed (2026-12-16):**

1. **Rules.** Only structural fields can produce \`needs_info\`. If \`writes\`, \`sensitiveData\`,
   \`outputCheckable\` or \`inputSource\` is unknown, the tool returns the approach anyway, computes
   guardrails at the strictest value (writes irreversible, sensitiveData both, output hard_to_check,
   input untrusted), marks the items that depend on that "provisional", and lists the open questions
   with the items each could remove. The justification is rule C5: these fields never change the
   approach, so they should not block it. It was not chosen to raise accuracy.
2. **Labels.** Where a description is silent, the expected profile now says "unknown" for those
   four fields (16 field labels changed; listed in the commit and in \`results/cases-v2-before-relabel.json\`).
   The expected approach of every case is unchanged. Expected questions for c09 and c10 are now
   the 4 structural fields only.

**How it was re-scored:** no new API calls. Test b reuses the ${stored.results.reduce((s, r) => s + r.b.length, 0)} profiles the model
produced in the run above (\`results/v2.json\`) and runs them through the new rules. Test a reruns
the rules on the new labels. Test c is the same stored run; the change does not touch it.
Model: \`${stored.model}\`.

### Side by side (contested case c03 excluded, as above)

| Metric | b old | b new | a old | a new | c (unchanged) |
|---|---|---|---|---|---|
| Accuracy, decidable cases (all runs) | ${ob.accuracy} | **${nb.accuracy}** | ${oa.accuracy} | ${na.accuracy} | ${nc.accuracy} |
| Decision rate, decidable cases (gave an approach) | ${ob.decisionRate} | **${nb.decisionRate}** | 100% | 100% | ${nc.decisionRate} |
| Accuracy on decided runs | ${ob.accuracyOnDecided} | **${nb.accuracyOnDecided}** | ${oa.accuracy} | ${na.accuracy} | ${nc.accuracyOnDecided} |
| Over-engineering rate | ${ob.over} | ${nb.over} | n/a | n/a | ${nc.over} |
| Under-engineering rate | ${ob.under} | ${nb.under} | n/a | n/a | ${nc.under} |
| Asked questions when it should have decided | ${ob.asked} | ${nb.asked} | n/a | n/a | n/a |
| Missing-info cases answered with questions | ${ob.missingAsked} | ${nb.missingAsked} | ${oa.missingAsked} | ${na.missingAsked} | ${nc.missingAsked} |
| Consistency (all 3 runs agree) | ${ob.consistency} | ${nb.consistency} | deterministic | deterministic | ${nc.consistency} |
| Accuracy, contested case included | ${obAll.accuracy} | ${nbAll.accuracy} | | | ${ncAll.accuracy} |

### Test b profile fields, old labels vs new labels (all 10 cases)

The model's profiles are the same in both columns; only the expected labels changed.

| Metric | Old labels | New labels |
|---|---|---|
| Fields matching expected | ${of.match} | ${nf.match} |
| Filled when it should be unknown | ${of.over} | ${nf.over} |
| Left unknown when it was knowable | ${of.under} | ${nf.under} |

### What the new rules returned

- Decided b runs with at least one provisional item: ${withProvisional} of ${newDecided.length}.
- Open questions attached to decided b runs: ${openQ} in total.

| Case | Expected | b old (runs 1, 2, 3) | b new (runs 1, 2, 3) |
|---|---|---|---|
${perCase.join("\n")}

### Risk fields the model filled when the label was "unknown"

Offline, from the stored test b profiles; no API calls. Risk fields are writes, sensitiveData,
outputCheckable and inputSource. "Unsafe" means a value weaker than the strictest assumption,
as defined for this analysis: none or reversible writes, none sensitiveData, automatically checkable
output, trusted input. "Partly weaker" is below the strictest value but not in that list (personal or
financial instead of both; by_human instead of hard_to_check). "Strictest" matches what the tool would
assume anyway.

Why it matters: under the new rules an unknown risk field gets the strictest guardrails. A filled
weaker value removes guardrails without the user ever having said so. "Items removed vs unknown"
counts the guardrails, approvals, failure paths and metrics present when that one field is left
unknown but gone with the model's value. It is 0 when no rule depends on the field for that approach
(for example outputCheckable in a plain workflow).

| Direction | Count |
|---|---|
| Risk-field slots labeled unknown (all valid b runs) | ${riskUnknownSlots} |
| Left unknown by the model | ${riskUnknownSlots - fills.length} |
| Filled, **unsafe** | **${countBy("unsafe")}** (${unsafeThatMattered} of them removed at least one item) |
| Filled below the strictest value, broad definition (unsafe + partly weaker) | ${countBy("unsafe") + countBy("partly weaker")} (${fills.filter((x) => x.direction !== "strictest" && x.removed > 0).length} of them removed at least one item) |
| Filled, partly weaker | ${countBy("partly weaker")} |
| Filled, strictest | ${countBy("strictest")} |

${fillRows.length ? `| Case | Run | Field | Model value | Direction | Items removed vs unknown |\n|---|---|---|---|---|---|\n${fillRows.join("\n")}` : "No risk fields were filled."}

Note: the questionnaire text has since been changed to say "answer a risk field only if the user
stated it, otherwise unknown". These profiles were produced with the old text, so this analysis
describes the old prompt. A new run is needed to measure the effect of the change.
`;

const path = new URL("../RESULTS.md", import.meta.url);
const current = readFileSync(path, "utf8");
const base = current.includes(CHANGED_MARKER) ? current.slice(0, current.indexOf(CHANGED_MARKER)).trimEnd() : current.trimEnd();
const keptRerun = current.includes(RERUN_MARKER) ? `\n\n${current.slice(current.indexOf(RERUN_MARKER)).trimEnd()}` : "";
writeFileSync(path, `${base}\n\n${section.trimEnd()}${keptRerun}\n`);
console.log(section);
