import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Complete } from "../src/llm-label.ts";
import {
  MAX_MISSING,
  REVIEW_SCHEMA,
  SYSTEM_PROMPT,
  reviewAll,
  reviewChecklist,
  summaryLines,
  userMessage,
  validateReview,
  type Checklist,
} from "../src/llm-review-checklists.ts";

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), "utf8");
const file = JSON.parse(read("../guardrail-checklists.json")) as { checklists: Checklist[] };
const cases = JSON.parse(read("../cases.json")) as { id: string; description: string }[];
const descriptions = new Map(cases.map((c) => [c.id, c.description]));
const rulesText = read("../../packages/core/src/rules.ts");

const answerFor = (message: string, over: Record<string, unknown> = {}) => {
  const ids = [...message.matchAll(/"id": "([^"]+)"/g)].map((m) => m[1]);
  return { controls: ids.map((id) => ({ id, decision: "keep", reason: "Fine as written." })), missing_controls: [], ...over };
};
const reply = (text: string) => ({ status: "ok" as const, text, inputTokens: 0, outputTokens: 0, thinkingTokens: 0, retries: 0 });

function recorder(respond: (message: string, call: number) => string) {
  const calls: { message: string; system: string | undefined; temperature: number | undefined }[] = [];
  const complete: Complete = async (message, options) => {
    calls.push({ message, system: options.system, temperature: options.temperature });
    return reply(respond(message, calls.length));
  };
  return { complete, calls };
}

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}_']+/gu) ?? [];
const runs = (s: string, n: number) => {
  const w = words(s);
  return new Set(Array.from({ length: Math.max(0, w.length - n + 1) }, (_, i) => w.slice(i, i + n).join(" ")));
};

describe("what Gemini is sent", () => {
  it("is the task description and the controls only, and never rules.ts text, other checklists, notes or tags", async () => {
    const rec = recorder((m) => JSON.stringify(answerFor(m)));
    await reviewAll(rec, file.checklists, descriptions);
    expect(rec.calls).toHaveLength(file.checklists.length);
    const rulesRuns = runs(rulesText, 8);

    for (const [i, checklist] of file.checklists.entries()) {
      const call = rec.calls[i];
      const prompt = `${call?.system}\n${call?.message}`;
      expect(call?.temperature, checklist.caseId).toBe(0);
      expect(call?.system, checklist.caseId).toBe(SYSTEM_PROMPT);
      expect(call?.message, checklist.caseId).toContain(descriptions.get(checklist.caseId));
      for (const c of checklist.controls) {
        expect(prompt, c.id).toContain(`"id": "${c.id}"`);
        expect(prompt, c.id).toContain(c.test);
      }
      // nothing from the other checklists
      const own = new Set(checklist.controls.map((c) => c.id));
      const ownTests = new Set(checklist.controls.map((c) => c.test));
      for (const other of file.checklists.filter((c) => c.caseId !== checklist.caseId)) {
        expect(prompt, `${checklist.caseId} mentions ${other.caseId}`).not.toContain(other.caseId);
        for (const c of other.controls) {
          if (!own.has(c.id)) expect(prompt, `${checklist.caseId} has the id ${c.id}`).not.toContain(`"${c.id}"`);
          if (!ownTests.has(c.test)) expect(prompt, `${checklist.caseId} has the test of ${c.id}`).not.toContain(c.test);
        }
      }
      // no case notes, no tag, no tool vocabulary
      if (checklist.notes) expect(prompt, checklist.caseId).not.toContain(checklist.notes);
      expect(call?.message, checklist.caseId).not.toMatch(/scope_question|"tag"|"notes"/);
      expect(prompt, checklist.caseId).not.toMatch(/rules\.ts|recommend_approach|agent-fit|get_questions/i);
      // no run of 8 words from rules.ts
      const promptRuns = runs(prompt, 8);
      expect([...promptRuns].filter((r) => rulesRuns.has(r)), checklist.caseId).toEqual([]);
    }
  });

  it("sends applies_if when a control has one, and the schema asks for the agreed shape", () => {
    const c09 = file.checklists.find((c) => c.caseId.startsWith("c09-")) as Checklist;
    expect(userMessage("A task.", c09.controls)).toContain('"applies_if": "the design can pay"');
    expect(Object.keys(REVIEW_SCHEMA.properties)).toEqual(["controls", "missing_controls"]);
  });
});

describe("retry", () => {
  const checklist = file.checklists[0] as Checklist;
  const desc = descriptions.get(checklist.caseId) as string;

  it("retries bad JSON once and uses the second answer", async () => {
    const rec = recorder((m, n) => (n === 1 ? "this is not json" : JSON.stringify(answerFor(m))));
    const e = await reviewChecklist(rec, checklist, desc);
    expect(rec.calls).toHaveLength(2);
    expect(e.review?.controls).toHaveLength(checklist.controls.length);
    expect(e.error).toBeUndefined();
  });

  it("does not retry a valid answer", async () => {
    const rec = recorder((m) => JSON.stringify(answerFor(m)));
    await reviewChecklist(rec, checklist, desc);
    expect(rec.calls).toHaveLength(1);
  });

  it("gives up after one retry and records an error entry instead of an answer", async () => {
    const rec = recorder(() => "still not json");
    const e = await reviewChecklist(rec, checklist, desc);
    expect(rec.calls).toHaveLength(2);
    expect(e.review).toBeUndefined();
    expect(e.error).toMatch(/invalid output after retry/);
    expect(e.caseId).toBe(checklist.caseId);
  });
});

describe("validateReview", () => {
  const checklist = file.checklists[0] as Checklist;
  const ids = checklist.controls.map((c) => c.id);
  const ok = (over: Record<string, unknown> = {}) => JSON.stringify(answerFor(`"id": "${ids.join('" "id": "')}"`, over));

  it("accepts a complete answer", () => {
    expect("review" in validateReview(ok(), checklist.controls)).toBe(true);
  });

  it("rejects a missing control, an unknown id, a repeated id, a bad decision, an empty reason and an edit without new_test", () => {
    const bad = (controls: unknown[]) => validateReview(JSON.stringify({ controls, missing_controls: [] }), checklist.controls);
    const keepAll = ids.map((id) => ({ id, decision: "keep", reason: "ok" }));
    expect(bad(keepAll.slice(1))).toHaveProperty("error");
    expect(bad([...keepAll, { id: "zz-9", decision: "keep", reason: "ok" }])).toHaveProperty("error");
    expect(bad([...keepAll, keepAll[0]])).toHaveProperty("error");
    expect(bad([{ ...keepAll[0], decision: "maybe" }, ...keepAll.slice(1)])).toHaveProperty("error");
    expect(bad([{ ...keepAll[0], reason: " " }, ...keepAll.slice(1)])).toHaveProperty("error");
    expect(bad([{ ...keepAll[0], decision: "edit" }, ...keepAll.slice(1)])).toHaveProperty("error");
    expect(bad([{ ...keepAll[0], decision: "edit", new_test: "A better test." }, ...keepAll.slice(1)])).not.toHaveProperty("error");
  });

  it(`allows up to ${MAX_MISSING} missing controls and checks their shape`, () => {
    const m = (n: number) => ({ id: `x-m${n}`, severity: "advisory", control: "A control", test: "A test.", reason: "A reason." });
    expect(validateReview(ok({ missing_controls: [m(1), m(2), m(3)] }), checklist.controls)).not.toHaveProperty("error");
    expect(validateReview(ok({ missing_controls: [m(1), m(2), m(3), m(4)] }), checklist.controls)).toHaveProperty("error");
    expect(validateReview(ok({ missing_controls: [{ ...m(1), severity: "high" }] }), checklist.controls)).toHaveProperty("error");
  });
});

describe("output", () => {
  it("has one entry per checklist, in file order, and the printed summary shows counts then edits, removals and missing items", async () => {
    const rec = recorder((m) => {
      const a = answerFor(m);
      a.controls[0] = { id: a.controls[0]?.id as string, decision: "remove", reason: "Does not fit this task." };
      return JSON.stringify({ ...a, missing_controls: [{ id: "x-m1", severity: "critical", control: "Rate limit", test: "The design caps runs.", reason: "Prevents runaway cost." }] });
    });
    const entries = await reviewAll(rec, file.checklists, descriptions);
    expect(entries.map((e) => e.caseId)).toEqual(file.checklists.map((c) => c.caseId));
    expect(new Set(entries.map((e) => e.caseId)).size).toBe(file.checklists.length);
    const lines = summaryLines(entries[0] as never);
    expect(lines[0]).toMatch(/^c01-website-down-alert: keep \d+, edit 0, remove 1, missing 1$/);
    expect(lines[1]).toBe("  REMOVE c01-1: Does not fit this task.");
    expect(lines[2]).toBe("  MISSING x-m1 (critical) Rate limit: Prevents runaway cost.");
  });

  it("stops when a checklist has no case in cases.json", async () => {
    await expect(reviewAll(recorder(() => "{}"), file.checklists, new Map())).rejects.toThrow(/no case with this id/);
  });
});
