/**
 * Fills the holdout groups from the first labeller's sheets, by the rule in COLLECTION-RULE.md.
 * No model, no engine. Prints counts and ids only.
 *
 *   node src/hybrid/select.ts            says how full the groups are and what to do next
 *   node src/hybrid/select.ts --write    writes selection.json, once labelling has stopped
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseLabelCsv, type Labelled } from "../labels.ts";
import { DIR, GROUPS, V02_LABELS, loadPassBar, loadPosts, type Group, type PassBar, type Post, type Selection } from "./spec.ts";

/** Reads one labeller's sheets. A sheet with an unusable cell is refused, so nothing is guessed. */
export function readSheets(texts: readonly string[]): Labelled[] {
  const rows: Labelled[] = [];
  const bad: string[] = [];
  for (const text of texts) {
    const parsed = parseLabelCsv(text, V02_LABELS);
    const skipped = new Set(parsed.rows.filter((r) => r.design === "not_a_task").map((r) => r.id));
    for (const p of parsed.problems) if (!(p.kind === "missing" && skipped.has(p.caseId))) bad.push(`${p.caseId}/${p.column} (${p.kind})`);
    for (const r of parsed.rows) {
      if (rows.some((x) => x.id === r.id)) bad.push(`${r.id} is in two sheets`);
      rows.push(r);
    }
  }
  if (bad.length > 0) throw new Error(`Ask the labeller to fix these cells: ${bad.join(", ")}.`);
  return rows;
}

const isGroup = (d: string | null): d is Group => (GROUPS as readonly (string | null)[]).includes(d);

/** The first posts, in collection order, that fit a group fill it. */
export function select(posts: readonly Post[], labels: readonly Labelled[], bar: PassBar): Selection {
  const byId = new Map(labels.map((l) => [l.id, l]));
  const labelled = posts.slice(0, labels.length);
  const gap = labelled.find((p) => !byId.has(p.id));
  if (gap) throw new Error(`Posts must be labelled in order, without gaps. ${gap.id} has no label, or a label has an id that was not collected.`);

  const room: Record<Group, number> = { ...bar.groups };
  const labelCounts: Record<string, number> = {};
  const selected: Selection["selected"] = [];
  for (const p of labelled) {
    const design = byId.get(p.id)?.design ?? null;
    labelCounts[String(design)] = (labelCounts[String(design)] ?? 0) + 1;
    if (isGroup(design) && room[design] > 0) {
      room[design]--;
      selected.push({ id: p.id, group: design });
    }
  }
  return {
    note: "Groups have fixed sizes and stage 2 searches for hybrids, so this set is enriched. It does not show how common any design is.",
    labelled: labelled.length,
    labelCounts,
    selected,
    short: Object.fromEntries(Object.entries(room).filter(([, n]) => n > 0)),
  };
}

export type Next = "complete" | "label_more" | "collect_stage_2" | "stop_short";
/** What the collection rule says to do now. "complete" and "stop_short" both end labelling. */
export function nextStep(s: Selection, collected: number, stagesDone: number): Next {
  if (Object.keys(s.short).length === 0) return "complete";
  if (s.labelled < collected) return "label_more";
  return stagesDone < 2 ? "collect_stage_2" : "stop_short";
}

const SAY: Record<Next, string> = {
  complete: "All groups are full. Labelling stops. Run again with --write.",
  label_more: "Some groups are short. Send the next batch.",
  collect_stage_2: "Some groups are short and all posts are labelled. Collect stage 2.",
  stop_short: "The limit is reached and some groups are short. Labelling stops. Run again with --write. The verdict can only be \"not enough evidence\".",
};

export function firstLabels(): Labelled[] {
  const dir = new URL("labels/", DIR);
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => /^first-\d+\.csv$/.test(f)).sort() : [];
  if (files.length === 0) throw new Error("No labels/first-*.csv yet.");
  return readSheets(files.map((f) => readFileSync(new URL(f, dir), "utf8")));
}

function main() {
  const { posts, collected } = loadPosts();
  const s = select(posts, firstLabels(), loadPassBar());
  const next = nextStep(s, posts.length, collected.length);
  console.log(`Labelled: ${s.labelled} of ${posts.length} collected.`);
  console.log(`Labels: ${Object.entries(s.labelCounts).map(([k, n]) => `${k} ${n}`).join(", ")}`);
  console.log(`Short: ${Object.entries(s.short).map(([k, n]) => `${k} ${n}`).join(", ") || "none"}`);
  if (!process.argv.includes("--write")) return console.log(SAY[next]);
  if (existsSync(new URL("frozen-v0.2.json", DIR))) throw new Error("The holdout is frozen.");
  if (next !== "complete" && next !== "stop_short") throw new Error(SAY[next]);
  writeFileSync(new URL("selection.json", DIR), JSON.stringify(s, null, 2) + "\n");
  console.log(`Wrote selection.json with ${s.selected.length} cases.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
