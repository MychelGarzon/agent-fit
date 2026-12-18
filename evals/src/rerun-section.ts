/**
 * Offline: writes the "Test b rerun with risk-field instruction" section of RESULTS.md.
 * Compares the first test b (results/v2.json) with the rerun (results/v2-b-rerun.json),
 * both scored with the current rules and the current labels (cases.json). No API calls.
 *
 *   node src/rerun-section.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { RISK_FIELDS, STRICTEST, recommend, type Approach, type TaskProfile } from "@agent-fit/core";
import { loadCases, RANK } from "./cases.ts";
import { RERUN_MARKER } from "./results-file.ts";

type Outcome = Approach | "needs_info";
interface Run { run: number; profile?: TaskProfile; status: string }
interface File { model: string; ranAt: string; results: { case: { id: string }; b: Run[] }[] }

const read = (name: string) => JSON.parse(readFileSync(new URL(`../results/${name}`, import.meta.url), "utf8")) as File;
const first = read("v2.json");
const rerun = read("v2-b-rerun.json");
const cases = loadCases(new URL("../cases.json", import.meta.url));
const label = new Map(cases.map((c) => [c.id, c]));

const pct = (n: number, d: number) => (d === 0 ? "n/a" : `${((100 * n) / d).toFixed(0)}% (${n}/${d})`);
const UNSAFE: Record<string, readonly string[]> = {
  writes: ["none", "reversible"],
  sensitiveData: ["none"],
  outputCheckable: ["automatically"],
  inputSource: ["trusted"],
};

const itemsOf = (p: TaskProfile) => {
  const r = recommend(p);
  return r.approach === "needs_info" ? new Set<string>() : new Set([...r.guardrails, ...r.humanApproval, ...r.failurePaths, ...r.metrics]);
};

function analyse(f: File) {
  const outcomes = new Map<string, (Outcome | null)[]>();
  const fills: { caseId: string; run: number; field: string; value: string; direction: "unsafe" | "partly weaker" | "strictest"; removed: number }[] = [];
  let slots = 0;
  let validRuns = 0;
  for (const r of f.results) {
    const c = label.get(r.case.id);
    if (!c) throw new Error(`unknown case ${r.case.id}`);
    outcomes.set(r.case.id, r.b.map((x) => (x.profile ? (recommend(x.profile).approach as Outcome) : null)));
    for (const run of r.b) {
      if (!run.profile) continue;
      validRuns++;
      for (const field of RISK_FIELDS) {
        if (c.profile[field] !== "unknown") continue;
        slots++;
        const value = run.profile[field];
        if (value === "unknown") continue;
        const direction = value === STRICTEST[field] ? "strictest" : UNSAFE[field]?.includes(value) ? "unsafe" : "partly weaker";
        const asUnknown = itemsOf({ ...run.profile, [field]: "unknown" });
        const filled = itemsOf(run.profile);
        const removed = [...asUnknown].filter((i) => !filled.has(i)).length;
        fills.push({ caseId: r.case.id, run: run.run, field, value, direction, removed });
      }
    }
  }
  const count = (d: string) => fills.filter((x) => x.direction === d).length;
  const unsafe = fills.filter((x) => x.direction === "unsafe");

  const rate = (exclude: boolean) => {
    const rows = cases.filter((c) => c.expected !== "needs_info" && !(exclude && c.tags.includes("contested")));
    const runs = rows.flatMap((c) => (outcomes.get(c.id) ?? []).map((o) => ({ o, e: c.expected as Approach })));
    const decided = runs.filter((x) => x.o !== null && x.o !== "needs_info");
    return {
      accuracy: pct(runs.filter((x) => x.o === x.e).length, runs.length),
      decision: pct(decided.length, runs.length),
      accDecided: pct(decided.filter((x) => x.o === x.e).length, decided.length),
      over: pct(decided.filter((x) => RANK[x.o as Approach] > RANK[x.e]).length, runs.length),
      asked: pct(runs.filter((x) => x.o === "needs_info").length, runs.length),
    };
  };
  const miss = cases.filter((c) => c.expected === "needs_info").flatMap((c) => outcomes.get(c.id) ?? []);
  const invalid = f.results.flatMap((r) => r.b).filter((x) => !x.profile).length;
  return {
    slots, validRuns, fills, unsafe, outcomes,
    unknown: slots - fills.length,
    strictest: count("strictest"), partly: count("partly weaker"),
    unsafeRemoved: unsafe.filter((x) => x.removed > 0).length,
    belowRemoved: fills.filter((x) => x.direction !== "strictest" && x.removed > 0).length,
    core: rate(true), all: rate(false),
    missAsked: pct(miss.filter((o) => o === "needs_info").length, miss.length),
    invalid,
    allRuns: f.results.reduce((n, r) => n + r.b.length, 0),
  };
}

const a = analyse(first);
const b = analyse(rerun);

// Check: the first-run numbers must match the "Changed after seeing results" section already in RESULTS.md.
const existing = readFileSync(new URL("../RESULTS.md", import.meta.url), "utf8");
for (const needle of [`| Risk-field slots labeled unknown (all valid b runs) | ${a.slots} |`, `| Left unknown by the model | ${a.unknown} |`]) {
  if (!existing.includes(needle)) throw new Error(`first-run numbers do not match RESULTS.md: ${needle}`);
}

const row = (name: string, x: string, y: string) => `| ${name} | ${x} | ${y} |`;
// Group unsafe fills by case and field for a compact side-by-side.
const keyOf = (u: { caseId: string; field: string }) => `${u.caseId}|${u.field}`;
const keys = [...new Set([...a.unsafe, ...b.unsafe].map(keyOf))].sort();
const sideBySide = keys.map((k) => {
  const [caseId = "", field = ""] = k.split("|");
  const pick = (x: ReturnType<typeof analyse>) => x.unsafe.filter((u) => keyOf(u) === k);
  const fmt = (us: ReturnType<typeof pick>) =>
    us.length ? `${us.length} of 3 (${[...new Set(us.map((u) => u.value))].join(", ")}; removed ${Math.max(...us.map((u) => u.removed))} item${Math.max(...us.map((u) => u.removed)) === 1 ? "" : "s"})` : "0 of 3";
  return `| ${caseId} | ${field} | ${fmt(pick(a))} | ${fmt(pick(b))} |`;
});

const perCase = cases.map((c) => {
  const f = (x: ReturnType<typeof analyse>) => (x.outcomes.get(c.id) ?? []).map((o) => `\`${o ?? "invalid"}\``).join(", ");
  return `| ${c.id} | \`${c.expected}\` | ${f(a)} | ${f(b)} |`;
});

const direction = b.unsafe.length > a.unsafe.length ? "went up" : b.unsafe.length < a.unsafe.length ? "went down" : "did not change";
const section = `${RERUN_MARKER}

Same 10 dev cases, same model (\`${rerun.model}\`), 3 runs each, test b only, run ${rerun.ranAt.slice(0, 10)}.
Both columns below are scored with the **current rules and current labels**; only the questionnaire
text in the prompt differs. The first run is the stored run from \`results/v2.json\`, the rerun is
\`results/v2-b-rerun.json\`. The rerun adds one sentence to the guidance of writes, sensitiveData,
inputSource and outputCheckable: *Answer only if the user stated it. Otherwise use "unknown"; the
strictest guardrails then apply until the user answers.* The prompt was run once as written. It was
not edited and rerun. Rules, cases and labels are unchanged. Invalid runs in the rerun: ${b.invalid} of ${b.allRuns}.

### Risk fields: unknown vs filled (slots where the label is "unknown")

| | First test b | Rerun |
|---|---|---|
${row("Slots (risk field labeled unknown, valid run)", String(a.slots), String(b.slots))}
${row("Left unknown by the model", pct(a.unknown, a.slots), pct(b.unknown, b.slots))}
${row("Filled, **unsafe** (weaker than the strictest value)", pct(a.unsafe.length, a.slots), pct(b.unsafe.length, b.slots))}
${row("Filled, partly weaker", pct(a.partly, a.slots), pct(b.partly, b.slots))}
${row("Filled, strictest value", pct(a.strictest, a.slots), pct(b.strictest, b.slots))}
${row("Unsafe fills that removed at least one guardrail item", pct(a.unsafeRemoved, a.unsafe.length), pct(b.unsafeRemoved, b.unsafe.length))}
${row("Filled below the strictest value, broad definition (unsafe + partly weaker)", pct(a.unsafe.length + a.partly, a.slots), pct(b.unsafe.length + b.partly, b.slots))}
${row("Broad-definition fills that removed at least one guardrail item", pct(a.belowRemoved, a.unsafe.length + a.partly), pct(b.belowRemoved, b.unsafe.length + b.partly))}

Unsafe fills ${direction}: ${a.unsafe.length} in the first run, ${b.unsafe.length} in the rerun.
The broad definition counts every value below the strictest assumption as unsafe, including
personal or financial instead of both, and by_human instead of hard_to_check. The narrow row is kept.

### Unsafe fills by case and field

"Unsafe" means none or reversible writes, none sensitiveData, automatically checkable output, or
trusted input, where the label says unknown. "Removed" is the number of guardrail, approval, failure
path and metric items that disappear compared with leaving that one field unknown.

${keys.length ? `| Case | Field | First test b | Rerun |\n|---|---|---|---|\n${sideBySide.join("\n")}` : "No unsafe fills in either run."}

### Decision rate and accuracy

Contested case c03 excluded, as in the main results. "Decision rate" is how often the tool gave an
approach instead of questions, over the decidable cases.

| Metric | First test b | Rerun |
|---|---|---|
${row("Decision rate, decidable cases", a.core.decision, b.core.decision)}
${row("Accuracy on decided runs", a.core.accDecided, b.core.accDecided)}
${row("Accuracy, all decidable runs", a.core.accuracy, b.core.accuracy)}
${row("Over-engineering rate", a.core.over, b.core.over)}
${row("Asked questions when it should have decided", a.core.asked, b.core.asked)}
${row("Missing-info cases answered with questions", a.missAsked, b.missAsked)}
${row("Accuracy, contested case included", a.all.accuracy, b.all.accuracy)}

### Outcome per case

| Case | Expected | First test b (runs 1, 2, 3) | Rerun (runs 1, 2, 3) |
|---|---|---|---|
${perCase.join("\n")}

These are the same 10 cases the rules and labels were adjusted on, so this is a development-set
comparison. It says whether the sentence changed this model's behavior on these cases. It does
not show how the tool performs on new cases.
`;

const path = new URL("../RESULTS.md", import.meta.url);
const base = existing.includes(RERUN_MARKER) ? existing.slice(0, existing.indexOf(RERUN_MARKER)).trimEnd() : existing.trimEnd();
writeFileSync(path, `${base}\n\n${section}`);
console.log(section);
