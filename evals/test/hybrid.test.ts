import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APPROACHES, APPROACH_DEFINITIONS, FIELD_VALUES, QUESTIONNAIRE, recommend } from "@agent-fit/core";
import { loadCases } from "../src/cases.ts";
import { parseCsv } from "../src/csv.ts";
import { SUPERSEDED, V020_FROZEN, readRepo, type Read } from "../src/frozen-archive.ts";
import type { Outcome, RunB, RunC } from "../src/holdout-run.ts";
import { RULE, firstMessage, number, stage1, stage2, topicOf, type GetJson } from "../src/hybrid/collect.ts";
import { LabellersSchema, frozenCode } from "../src/hybrid/freeze.ts";
import { COLUMNS, batch, instructionsText, sheet } from "../src/hybrid/labelling-kit.ts";
import { parseB, parseC, parseD, promptB, promptC, promptD } from "../src/hybrid/prompts.ts";
import { checkStart, runA, runB, runC, runD } from "../src/hybrid/run.ts";
import { loopField, majority, passBar, resultsMarkdown, type Input } from "../src/hybrid/score.ts";
import { nextStep, readSheets, select } from "../src/hybrid/select.ts";
import { GROUPS, HYBRID, V02_LABELS, loadPassBar, type Group, type Post, type Selection } from "../src/hybrid/spec.ts";
import type { Labelled } from "../src/labels.ts";
import type { Completion } from "../src/llm.ts";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const bar = loadPassBar();
const reply = (text: string): Completion => ({ status: "ok", text, inputTokens: 1, outputTokens: 1, thinkingTokens: 0, retries: 0 });
const posts = (n: number): Post[] => Array.from({ length: n }, (_, i) => ({ id: `p${String(i + 1).padStart(3, "0")}`, url: `https://community.n8n.io/t/x/${1000 + i}`, created: "2026-08-01", stage: 1 as const }));

const PROFILE = { stepsKnownInAdvance: "yes", judgment: "bounded", nextStepDependsOnResults: "no", toolLoopInOneStep: "yes", separableSubtasks: "none", writes: "none", sensitiveData: "none", inputSource: "trusted", outputCheckable: "automatically", volumePerDay: "10" };
const label = (id: string, design: Labelled["design"], over: Partial<Labelled["fields"]> = {}): Labelled => ({ id, description: "d", design, questions: [], fields: { ...PROFILE, ...over } });

describe("prompts", () => {
  const TASK = "Copy new orders from the inbox into the sheet every morning.";

  it("run d uses the exact v0.1 prompt (hash recorded before core changed)", () => {
    expect(sha(promptD(TASK))).toBe("5417bad2891afcac4ece75106340b7f52f2f1dca96364f8232e94a3e4704a371");
    expect(promptD(TASK)).not.toContain("toolLoopInOneStep");
  });

  it("run b differs from run d only by the new question and its key", () => {
    const g = QUESTIONNAIRE.find((q) => q.field === "toolLoopInOneStep");
    const entry = `- ${g?.field}: ${g?.question}\n  Options: no, yes, unknown\n  Guidance: ${g?.guidance}\n`;
    expect(promptB(TASK)).toContain(entry);
    expect(promptB(TASK).replace(entry, "").replace("toolLoopInOneStep, ", "")).toBe(promptD(TASK));
  });

  it("run c is the v0.1 baseline prompt with five approaches", () => {
    const five = promptC(TASK);
    for (const a of APPROACHES) expect(five).toContain(`${a}: ${APPROACH_DEFINITIONS[a]}`);
    const four = five
      .replace("There are five possible", "There are four possible")
      .replace(`3. ${HYBRID}: ${APPROACH_DEFINITIONS[HYBRID]}\n`, "")
      .replace("4. single_agent", "3. single_agent")
      .replace("5. multi_agent", "4. multi_agent")
      .replace(`${HYBRID}, `, "");
    expect(sha(four)).toBe("defc5079104d2998de8d34c35188f3ddadced56d813957fdf1ef18ce13b898d7");
  });

  it("parses replies strictly", () => {
    expect(parseB(`Here: ${JSON.stringify(PROFILE)}`)).toMatchObject({ ok: true, value: { toolLoopInOneStep: "yes", volumePerDay: 10 } });
    expect(parseD(JSON.stringify(PROFILE)).ok).toBe(false); // 0.1.0 does not know the new field
    expect(parseB("no json").ok).toBe(false);
    expect(parseC(`APPROACH: ${HYBRID}\nREASON: One step loops.`)).toEqual({ ok: true, value: { approach: HYBRID, reason: "One step loops." } });
    expect(parseC("Maybe a workflow").ok).toBe(false);
  });
});

describe("collection", () => {
  const rule = readFileSync(new URL("../holdout-v0.2/COLLECTION-RULE.md", import.meta.url), "utf8");
  const CAT = { id: 7, name: "Help me Build my Workflow", slug: "help-build" };
  const topic = (id: number, date: string, more = {}) => ({ id, slug: `t${id}`, title: "SECRET TITLE", created_at: `${date}T10:00:00.000Z`, category_id: 7, ...more });

  it("the written rule and the code say the same", () => {
    for (const s of [RULE.category, RULE.from, RULE.to, ...RULE.searches.map((x) => `\`${x}\``), `${RULE.perSearch} newest topics`]) expect(rule).toContain(s);
    expect(rule).toContain(`up to ${bar.maxPostsStage1} posts`);
    expect(rule).toContain(`up to ${bar.maxPostsTotal - bar.maxPostsStage1} more posts`);
    expect(rule).toContain(`never goes above ${bar.maxPostsTotal}`);
    expect(rule).toContain(`batches of ${bar.batchSize}`);
    expect(RULE.searches.length * RULE.perSearch).toBe(bar.maxPostsTotal - bar.maxPostsStage1);
    expect(rule).toMatch(/enriched for hybrids/);
  });

  it("stage 1 takes the newest topics in the window, without pinned or v0.1 topics", async () => {
    const pages = [
      [topic(1, "2025-01-01", { pinned: true }), topic(9, "2026-12-05"), topic(8, "2026-11-30"), topic(7, "2026-11-02")],
      [topic(6, "2026-08-01"), topic(5, "2026-06-01"), topic(4, "2026-05-31")],
      [topic(3, "2026-05-01")],
    ];
    const asked: string[] = [];
    const get: GetJson = async (p) => {
      asked.push(p);
      return p === "/site.json" ? { categories: [CAT] } : { topic_list: { topics: pages[Number(/page=(\d+)/.exec(p)?.[1])] ?? [] } };
    };
    expect((await stage1(get, new Set([7]), 80)).map((t) => t.topic)).toEqual([8, 6, 5]);
    expect(asked).toHaveLength(3); // it stops at the first topic before the window
    expect((await stage1(get, new Set(), 2)).map((t) => t.topic)).toEqual([8, 7]);
  });

  it("stage 2 runs the searches in order, takes at most 14 each and skips what is already there", async () => {
    const queries: string[] = [];
    const get: GetJson = async (p) => {
      if (p === "/site.json") return { categories: [CAT] };
      const q = new URL(p, RULE.host).searchParams.get("q") ?? "";
      queries.push(q);
      const start = queries.length * 10; // neighbouring searches overlap
      return { topics: Array.from({ length: 20 }, (_, i) => topic(start + i, "2026-07-01")).concat(topic(999, "2026-07-01", { category_id: 1 })) };
    };
    const got = await stage2(get, new Set([29]), 70);
    expect(queries.map((q) => q.split(" #")[0])).toEqual([...RULE.searches]);
    expect(queries[0]).toContain("in:first after:2026-06-01 before:2026-12-01");
    const ids = got.map((t) => t.topic);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain(29);
    expect(ids).not.toContain(999);
    expect(ids.slice(0, 14)).toEqual(Array.from({ length: 14 }, (_, i) => 28 - i));
    expect((await stage2(get, new Set(), 5))).toHaveLength(5);
  });

  it("stores links and dates, never a title", () => {
    const out = number([{ topic: 5, url: "https://community.n8n.io/t/t5/5", created: "2026-07-01" }], 80, 2);
    expect(out).toEqual([{ id: "p081", url: "https://community.n8n.io/t/t5/5", created: "2026-07-01", stage: 2 }]);
    expect(topicOf("https://community.n8n.io/t/some-slug-12/238847")).toBe(238847);
  });

  it("reads only the first message", async () => {
    const get: GetJson = async () => ({ post_stream: { posts: [{ cooked: "<p>first</p>" }, { cooked: "<p>reply</p>" }] } });
    expect((await firstMessage(get, 5)).text).toBe("first\n");
  });
});

describe("labelling instructions", () => {
  const text = instructionsText();

  it("the committed file is exactly what the generator writes (run `node src/hybrid/labelling-kit.ts` if this fails)", () => {
    expect(readFileSync(new URL("../labelling-v0.2/INSTRUCTIONS.md", import.meta.url), "utf8")).toBe(text);
  });

  it("contain every design, question and option as core words them", () => {
    for (const a of APPROACHES) expect(text).toContain(`| \`${a}\` | ${APPROACH_DEFINITIONS[a]} |`);
    for (const g of QUESTIONNAIRE) {
      expect(text).toContain(g.question);
      if (g.field !== "volumePerDay") for (const o of g.options) expect(text, `${g.field}/${o}`).toContain(`\`${o}\``);
    }
  });

  it("do not mention the project, its output, the groups or what we hope to find", () => {
    const forbidden = [/agent-fit/i, /\brepo(sitory)?\b/i, /guardrail/i, /approval/i, /strict/i, /provisional/i, /engine/i, /hold-?out/i, /baseline/i, /hybrid/i, /enriched/i, /\bquota/i, /\bscor/i, /\bexpected\b/i, /recommend_approach|get_questions|needs_info|openQuestions/, /\b(?:[ACG]\d{1,2}[abc]?|INFO-\d)\b/];
    for (const p of forbidden) expect(text, String(p)).not.toMatch(p);
  });

  it("ask for independent human work and exclude people who know the answers", () => {
    for (const s of ["Work alone", "Do not ask an AI assistant", "Do not look up the project", "do not continue"]) expect(text).toContain(s);
  });

  it("the finished example row is a valid answer", () => {
    const cells = Object.fromEntries([...text.matchAll(/^\| `(\w+)` \| (`[^`]*`|\(empty\)) \|.*\|$/gm)].map((m) => [m[1], (m[2] ?? "").replace(/[`]|\(empty\)/g, "")]));
    const row = COLUMNS.map((c) => (c === "case_id" ? "p001" : (cells[c] ?? "")));
    const [parsed] = readSheets([[COLUMNS.join(","), row.join(",")].join("\n")]);
    expect(parsed?.design).toBe("workflow_with_llm_step");
    expect(Object.values(parsed?.fields ?? {})).not.toContain(null);
  });

  it("a sheet holds only ids and links, in batches of 20", () => {
    const all = posts(45);
    expect([1, 2, 3, 4].map((n) => batch(all, n, bar.batchSize).length)).toEqual([20, 20, 5, 0]);
    const rows = parseCsv(sheet(batch(all, 3, bar.batchSize)));
    expect(rows[0]).toEqual([...COLUMNS]);
    expect(rows[1]).toEqual(["p041", "https://community.n8n.io/t/x/1040", ...COLUMNS.slice(2).map(() => "")]);
    expect(sheet(all)).not.toContain("2026");
  });
});

describe("label format", () => {
  it("matches core's fields, values and designs", () => {
    expect(V02_LABELS.fields).toEqual(QUESTIONNAIRE.map((g) => g.field));
    expect(V02_LABELS.designs).toEqual([...APPROACHES, "needs_info", "not_a_task"]);
    expect(FIELD_VALUES.toolLoopInOneStep).toEqual(["no", "yes"]);
  });

  const csv = (rows: Record<string, string>[]) => [COLUMNS, ...rows.map((r) => COLUMNS.map((c) => r[c] ?? ""))].map((r) => r.join(",")).join("\n");

  it("lets a not_a_task row be empty, and refuses any other gap or a repeated id", () => {
    expect(readSheets([csv([{ case_id: "p001", recommended_design: "not_a_task" }])])[0]?.design).toBe("not_a_task");
    expect(() => readSheets([csv([{ case_id: "p001", recommended_design: "workflow", ...PROFILE, writes: "" }])])).toThrow("p001/writes (missing)");
    expect(() => readSheets([csv([{ case_id: "p001", recommended_design: "robot", ...PROFILE }])])).toThrow("p001/recommended_design (invalid)");
    const ok = csv([{ case_id: "p001", recommended_design: "workflow", ...PROFILE }]);
    expect(() => readSheets([ok, ok])).toThrow("p001 is in two sheets");
  });
});

describe("filling the groups", () => {
  it("has the approved sizes and bars", () => {
    expect(bar.groups).toEqual({ workflow_with_agent_step: 8, workflow_with_llm_step: 6, workflow: 4, single_agent: 4, needs_info: 2 });
    expect([bar.maxPostsStage1, bar.maxPostsTotal]).toEqual([80, 150]);
    expect(bar.bars).toEqual({ minHybridsRight: 6, maxFalseHybrids: 1, maxFewerOthersRightThanD: 1, maxExtraNeedsInfoThanD: 1 });
  });

  it("gives a place to the first posts that fit, in collection order, whatever order the labels are in", () => {
    const p = posts(12);
    const labels = p.map((x, i) => label(x.id, i < 6 ? "workflow" : i < 8 ? "multi_agent" : i === 8 ? "not_a_task" : HYBRID));
    const s = select(p, [...labels].reverse(), bar);
    expect(s.selected.map((x) => x.id)).toEqual(["p001", "p002", "p003", "p004", "p010", "p011", "p012"]);
    expect(s.labelCounts).toEqual({ workflow: 6, multi_agent: 2, not_a_task: 1, [HYBRID]: 3 });
    expect(s.short).toEqual({ [HYBRID]: 5, workflow_with_llm_step: 6, single_agent: 4, needs_info: 2 });
  });

  it("refuses skipped posts", () => {
    const p = posts(3);
    expect(() => select(p, [label("p001", "workflow"), label("p003", "workflow")], bar)).toThrow(/p002 has no label/);
  });

  it("says what to do next: another batch, stage 2, or stop short at the limit", () => {
    const s = (short: Record<string, number>, labelled: number) => ({ note: "", labelled, labelCounts: {}, selected: [], short }) as Selection;
    expect(nextStep(s({}, 60), 80, 1)).toBe("complete");
    expect(nextStep(s({ workflow: 1 }, 60), 80, 1)).toBe("label_more");
    expect(nextStep(s({ [HYBRID]: 1 }, 80), 80, 1)).toBe("collect_stage_2");
    expect(nextStep(s({ [HYBRID]: 1 }, 150), 150, 2)).toBe("stop_short");
  });
});

describe("nothing runs before the freeze", () => {
  const model = "m";
  const frozen = (over: Record<string, string> = {}) => JSON.stringify({ gemini_model: model, files: { ...Object.fromEntries(Object.keys(SUPERSEDED).map((p) => [p, sha(String(readRepo(p)))])), ...over } });
  const withFiles = (over: Record<string, string | undefined>): Read => (p) => (p in over ? over[p] : p.startsWith("evals/holdout-v0.2/") ? undefined : readRepo(p));

  it("the runner refuses without a freeze, before it looks at the model or the key", () => {
    const config = () => { throw new Error("the model config was read"); };
    expect(() => checkStart(config, withFiles({}))).toThrow(/does not exist. No model and no rules run/);
  });

  it("the runner refuses a broken freeze, another model and existing results", () => {
    expect(() => checkStart(() => model, withFiles({ [V020_FROZEN]: frozen({ "packages/core/src/rules.ts": "0" }) }))).toThrow(/rules\.ts changed after the v0\.2 freeze/);
    expect(() => checkStart(() => "other", withFiles({ [V020_FROZEN]: frozen() }))).toThrow(/not the frozen model/);
    expect(() => checkStart(() => model, withFiles({ [V020_FROZEN]: frozen(), "evals/holdout-v0.2/results/b.json": "{}" }))).toThrow(/runs once/);
    expect(checkStart(() => model, withFiles({ [V020_FROZEN]: frozen() }))).toMatch(/^[0-9a-f]{64}$/);
  });

  it("the freeze covers the five superseded files, this run's code and the rules for it, and all of them exist", () => {
    const list = frozenCode();
    for (const p of [...Object.keys(SUPERSEDED), "evals/src/llm.ts", "evals/src/hybrid/score.ts", "evals/holdout-v0.2/pass-bar.json", "evals/holdout-v0.2/COLLECTION-RULE.md", "evals/labelling-v0.2/INSTRUCTIONS.md"]) expect(list).toContain(p);
    for (const p of list) expect(existsSync(new URL(`../../${p}`, import.meta.url)), p).toBe(true);
  });

  it("the freeze refuses a labeller who is not human, saw engine output or works on the project", () => {
    const ok = { human: true, sawEngineOutput: false, worksOnAgentFit: false, finished: "2027-01-15" };
    expect(LabellersSchema.safeParse({ first: ok, second: null }).success).toBe(true);
    for (const bad of [{ human: false }, { sawEngineOutput: true }, { worksOnAgentFit: true }]) expect(LabellersSchema.safeParse({ first: { ...ok, ...bad }, second: null }).success).toBe(false);
  });
});

describe("runs a to d, with a fake model", () => {
  const TEXT = "Every day somebody has to look for the right order until it is found and then save it.";
  const nine = Object.fromEntries(Object.entries(PROFILE).filter(([k]) => k !== "toolLoopInOneStep"));

  it("a puts the human profile into the current rules", () => {
    expect(runA([label("p001", HYBRID)])[0]).toMatchObject({ caseId: "p001", outcome: HYBRID, profile: { volumePerDay: 10 } });
  });

  it("b can give the agent step, d uses the old rules and cannot", async () => {
    expect((await runB(async () => reply(JSON.stringify(PROFILE)), TEXT, 1)).outcome).toBe(HYBRID);
    expect((await runD(async () => reply(JSON.stringify(nine)), TEXT, 1)).outcome).toBe("workflow_with_llm_step");
    expect(await runD(async () => reply(JSON.stringify(PROFILE)), TEXT, 1)).toMatchObject({ outcome: null, status: "unparseable" });
  });

  it("c names a design, and no run stores post text", async () => {
    const quoted = TEXT.split(" ").slice(0, 8).join(" ");
    const r = await runC(async () => reply(`APPROACH: ${HYBRID}\nREASON: They say ${quoted}.`), TEXT, 1);
    expect(r).toMatchObject({ outcome: HYBRID, reason: "[removed: repeated post or task text]" });
  });
});

describe("scoring", () => {
  const ids = GROUPS.flatMap((g) => Array.from({ length: bar.groups[g] }, () => g)).map((group, i) => ({ id: `p${String(i + 1).padStart(3, "0")}`, group }));
  const run = (outcome: Outcome | null, r: number, loop = "yes"): RunB => ({ run: r, outcome, status: outcome ? "ok" : "error", ...(outcome && { profile: { ...PROFILE, toolLoopInOneStep: loop, volumePerDay: 10 } as never }), retries: 0, tokens: { input: 0, output: 0, thinking: 0 } });
  const rows = (answer: (g: Group, i: number) => Outcome | null, loop?: string) => ids.map((c, i) => ({ caseId: c.id, runs: [1, 2, 3].map((r) => run(answer(c.group, i), r, loop)) }));
  const old = (g: Group): Outcome => (g === HYBRID ? "workflow_with_llm_step" : g);
  const input = (over: Partial<Input> = {}): Input => ({
    bar,
    selection: { note: "", labelled: 61, labelCounts: { [HYBRID]: 9, workflow: 20, not_a_task: 32 }, selected: ids, short: {} },
    first: ids.map((c) => label(c.id, c.group)),
    second: null,
    a: ids.map((c) => ({ caseId: c.id, outcome: c.group, profile: { ...PROFILE, volumePerDay: 10 } as never })),
    b: rows((g) => g),
    c: rows(old) as unknown as { caseId: string; runs: RunC[] }[],
    d: rows(old),
    meta: { model: "test-model", date: "2027-02-01T00:00:00.000Z", frozenJsonSha256: "f".repeat(64) },
    ...over,
  });
  const met = (i: Input) => passBar(i).bars.map((x) => x.met);

  it("counts an answer only when 2 of 3 runs agree", () => {
    expect(majority([{ outcome: "workflow" }, { outcome: null }, { outcome: "workflow" }], 2)).toBe("workflow");
    expect(majority([{ outcome: "workflow" }, { outcome: "single_agent" }, { outcome: null }], 2)).toBeNull();
    expect(majority([{ outcome: null }, { outcome: null }, { outcome: "workflow" }], 2)).toBeNull();
  });

  it("passes when all four bars are met, and each bar can fail on its own at its limit", () => {
    expect(passBar(input())).toMatchObject({ verdict: "passed" });
    // 6 of 8 hybrids passes, 5 does not.
    expect(met(input({ b: rows((g, i) => (i < 2 ? "workflow_with_llm_step" : g)) }))).toEqual([true, true, true, true]);
    expect(met(input({ b: rows((g, i) => (i < 3 ? "workflow_with_llm_step" : g)) }))).toEqual([false, true, true, true]);
    // One false hybrid passes, two do not (and those two are also wrong where d is right).
    expect(met(input({ b: rows((g, i) => (i === 8 ? HYBRID : g)) }))).toEqual([true, true, true, true]);
    expect(met(input({ b: rows((g, i) => (i === 8 || i === 9 ? HYBRID : g)) }))).toEqual([true, false, false, true]);
    // Two extra questions on decidable cases.
    expect(met(input({ b: rows((g, i) => (i < 2 ? "needs_info" : g)) }))).toEqual([true, true, true, false]);
    expect(passBar(input({ b: rows((g, i) => (i < 3 ? "workflow" : g)) })).verdict).toBe("not passed");
  });

  it("a short group can never pass", () => {
    const i = input();
    const short = input({ selection: { ...i.selection, labelled: 150, short: { [HYBRID]: 3 } } });
    expect(passBar(short).verdict).toBe("not enough evidence");
    const md = resultsMarkdown(short);
    expect(md).toContain("Verdict: **not enough evidence**");
    expect(md).toContain("`workflow_with_agent_step`: 3 missing");
    expect(md).toContain("after 150 posts");
  });

  it("separates hybrids missed through unknown from those missed through no", () => {
    expect(loopField(input({ b: rows(old, "unknown") })).missed).toEqual({ unknown: 24, no: 0, other: 0 });
    expect(loopField(input({ b: rows(old, "no") })).missed).toEqual({ unknown: 0, no: 24, other: 0 });
    expect(loopField(input()).same).toBe(72);
  });

  it("the report says the groups are small, the set is enriched and how the labels were made", () => {
    const md = resultsMarkdown(input());
    for (const s of ["in small groups: 8 `workflow_with_agent_step`", "enriched for hybrids. It does not show how common they are", "The groups are small", "One hybrid case is worth 12.5 points", "not comparable with", "There is one labeller, so no agreement can be reported", "| Right design | 24 of 24 (100%) cases | 72 of 72 (100%) | 48 of 72 (67%) | 48 of 72 (67%) |"]) expect(md).toContain(s);
    expect(md).not.toMatch(/undefined|NaN/);
  });

  it("reports agreement when a second person labelled the cases", () => {
    const second = ids.map((c, i) => label(c.id, i === 0 ? "single_agent" : c.group, i === 1 ? { toolLoopInOneStep: "no" } : {}));
    const md = resultsMarkdown(input({ second }));
    expect(md).toContain("Same design: **23 of 24 (96%)**");
    expect(md).toContain("`toolLoopInOneStep`: 23 of 24 (96%)");
    expect(md).toContain("| p001 | `workflow_with_agent_step` | `single_agent` |");
  });
});

describe("v0.2 dev cases (rules only, no model)", () => {
  const cases = loadCases(new URL("../cases-v0.2.json", import.meta.url));

  it("has 5 hybrids, 5 near misses and 2 vague ones", () => {
    const n = (t: string) => cases.filter((c) => c.tags.includes(t)).length;
    expect([cases.length, n("hybrid"), n("near-miss"), n("vague")]).toEqual([12, 5, 5, 2]);
  });

  for (const c of cases) {
    it(`${c.id} -> ${c.expected}`, () => {
      const r = recommend(c.profile);
      expect(r.approach).toBe(c.expected);
      if (r.approach === "needs_info") expect(r.questions.map((q) => q.field)).toEqual(c.expectedQuestions);
    });
  }
});
