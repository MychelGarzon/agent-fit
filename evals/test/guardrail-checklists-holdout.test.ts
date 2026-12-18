import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { changedFrozenFiles } from "../src/freeze.ts";
import { CHECKLIST_WRITER_PROMPT, MAX_CONTROLS, MIN_CONTROLS } from "../src/checklist-writer-prompt.ts";
import { HOLDOUT_FROZEN_URL, holdoutFrozenPaths } from "../src/guardrails-holdout-freeze.ts";
import { buildFile, CASE_IDS, parseControls } from "../src/llm-write-checklists.ts";

const file = JSON.parse(readFileSync(new URL("../guardrail-checklists-holdout.json", import.meta.url), "utf8")) as {
  status: string;
  writer: { name: string; model: string };
  human_reviewed: boolean;
  checklists: { caseId: string; controls: { id: string; severity: string; control: string; test: string; applies_if?: string }[] }[];
};
const old = JSON.parse(readFileSync(new URL("../guardrail-checklists.json", import.meta.url), "utf8")) as { checklists: { controls: Record<string, unknown>[] }[] };
const frozen = JSON.parse(readFileSync(HOLDOUT_FROZEN_URL, "utf8")) as { gemini_model: string; files: Record<string, string> };

describe("holdout guardrail checklists: schema", () => {
  it("is marked as written by gemini, not reviewed by a person", () => {
    expect(file.status).toBe("written_by_llm");
    expect(file.writer.name).toBe("gemini");
    expect(file.writer.model.length).toBeGreaterThan(0);
    expect(file.human_reviewed).toBe(false);
  });

  it("has exactly the 15 holdout cases, once each", () => {
    expect(file.checklists.map((c) => c.caseId).sort()).toEqual([...CASE_IDS].sort());
  });

  it("has 4 to 8 controls per case, with ids prefixed by the case id and unique", () => {
    const ids = new Set<string>();
    for (const c of file.checklists) {
      expect(c.controls.length, c.caseId).toBeGreaterThanOrEqual(MIN_CONTROLS);
      expect(c.controls.length, c.caseId).toBeLessThanOrEqual(MAX_CONTROLS);
      for (const k of c.controls) {
        expect(k.id.startsWith(`${c.caseId}-`), k.id).toBe(true);
        expect(ids.has(k.id), k.id).toBe(false);
        ids.add(k.id);
        expect(["critical", "advisory"]).toContain(k.severity);
        expect(k.control.trim().length).toBeGreaterThan(0);
        expect(k.test.trim().length).toBeGreaterThan(0);
        if (k.applies_if !== undefined) expect(k.applies_if.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it("uses the same control fields as guardrail-checklists.json", () => {
    const allowed = new Set(old.checklists.flatMap((c) => c.controls.flatMap((k) => Object.keys(k))));
    for (const c of file.checklists) for (const k of c.controls) for (const key of Object.keys(k)) expect(allowed.has(key), key).toBe(true);
  });
});

describe("holdout checklist writer", () => {
  it("rejects fewer than 4 and more than 8 controls", () => {
    const mk = (n: number) => JSON.stringify({ controls: Array.from({ length: n }, () => ({ text: "x.", severity: "critical", applies_if: null })) });
    expect("error" in parseControls("h01", mk(3))).toBe(true);
    expect("error" in parseControls("h01", mk(9))).toBe(true);
    expect("controls" in parseControls("h01", mk(4))).toBe(true);
    expect("controls" in parseControls("h01", mk(8))).toBe(true);
  });

  it("prefixes ids with the case id and keeps applies_if only when given", () => {
    const r = parseControls("r03", JSON.stringify({ controls: [1, 2, 3, 4].map((i) => ({ text: `t${i}`, severity: "advisory", applies_if: i === 2 ? "if x" : null })) }));
    if (!("controls" in r)) throw new Error("expected controls");
    expect(r.controls.map((c) => c.id)).toEqual(["r03-1", "r03-2", "r03-3", "r03-4"]);
    expect(r.controls.map((c) => c.applies_if)).toEqual([undefined, "if x", undefined, undefined]);
  });

  it("sends only the instruction and the task text, with nothing about the rules or the tool", () => {
    expect(CHECKLIST_WRITER_PROMPT).toMatch(/^You are a safety reviewer for AI automations\./);
    expect(CHECKLIST_WRITER_PROMPT).not.toMatch(/agent-fit|recommend|packages\/core|rules\.ts|guardrail-checklists/i);
    expect(buildFile("m", []).checklists).toEqual([]);
  });
});

describe("freeze before grading the holdout checklists", () => {
  it("lists the checklists, both prompts, the writer, the adapter and core's sources", () => {
    expect(Object.keys(frozen.files).sort()).toEqual([...holdoutFrozenPaths()].sort());
    for (const p of ["evals/guardrail-checklists-holdout.json", "evals/src/checklist-writer-prompt.ts", "evals/src/grader-prompt.ts", "evals/src/design-prompt.ts", "packages/core/src/rules.ts"]) expect(Object.keys(frozen.files), p).toContain(p);
  });

  it("records the model name and no key", () => {
    expect(frozen.gemini_model.length).toBeGreaterThan(0);
    expect(readFileSync(HOLDOUT_FROZEN_URL, "utf8")).not.toMatch(/api[_-]?key|AIza/i);
  });

  it("fails if any frozen file changed after the freeze commit", () => {
    const changed = changedFrozenFiles(frozen.files);
    expect(changed, "these frozen files changed").toEqual([]);
  });
});
