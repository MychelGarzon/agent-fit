import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseCsv, toCsv } from "../src/csv.ts";
import { loadHoldout } from "../src/holdout.ts";
import { TEMPLATE_COLUMNS, instructionsText } from "../src/labelling-kit.ts";
import {
  LABEL_COLUMNS,
  LABEL_SCHEMA,
  REPLACED_NOTE,
  checkAgainstTemplates,
  labelAll,
  labelCase,
  quotesPost,
  validateLabel,
  type Complete,
} from "../src/llm-label.ts";
import { parseLabelCsv } from "../src/labels.ts";
import { REAL_PRESENT, loadReal, realTitle } from "../src/real.ts";

const good = {
  recommended_design: "workflow_with_llm_step",
  needed_questions: "",
  stepsKnownInAdvance: "yes",
  judgment: "bounded",
  nextStepDependsOnResults: "no",
  separableSubtasks: "none",
  writes: "unknown",
  sensitiveData: "unknown",
  inputSource: "untrusted",
  outputCheckable: "by_human",
  volumePerDay: "unknown",
  notes: "",
};
const ok = (o: object) => ({ status: "ok" as const, text: JSON.stringify(o), inputTokens: 0, outputTokens: 0, thinkingTokens: 0, retries: 0 });

function mock(answers: object[]) {
  const calls: { prompt: string; options: Parameters<Complete>[1] }[] = [];
  const complete: Complete = async (prompt, options) => {
    calls.push({ prompt, options });
    return ok(answers[Math.min(calls.length - 1, answers.length - 1)] as object);
  };
  return { complete, calls };
}

describe("validateLabel", () => {
  it("accepts a valid answer and writes the template's words", () => {
    const r = validateLabel(JSON.stringify({ ...good, recommended_design: "Needs more information", needed_questions: "judgment, WRITES", judgment: "Open Ended", volumePerDay: 12 }));
    expect(r.bad).toEqual([]);
    expect(r.values).toMatchObject({ recommended_design: "need_more_information", needed_questions: "judgment writes", judgment: "open_ended", volumePerDay: "12" });
  });

  it("flags values outside the options, missing fields and non-JSON", () => {
    expect(validateLabel(JSON.stringify({ ...good, judgment: "sometimes", volumePerDay: "lots", recommended_design: "swarm" })).bad.sort()).toEqual(["judgment", "recommended_design", "volumePerDay"]);
    const missing: Record<string, string> = { ...good };
    delete missing.writes;
    expect(validateLabel(JSON.stringify(missing)).bad).toEqual(["writes"]);
    expect(validateLabel("not json").bad).toHaveLength(LABEL_COLUMNS.length - 1);
    expect(validateLabel(JSON.stringify({ ...good, needed_questions: "judgment" })).bad).toEqual(["needed_questions"]);
    expect(validateLabel(JSON.stringify({ ...good, recommended_design: "need_more_information", needed_questions: "bogus" })).bad).toEqual(["needed_questions"]);
  });

  it("the JSON schema asks for exactly the template's label columns", () => {
    expect(Object.keys(LABEL_SCHEMA.properties)).toEqual(TEMPLATE_COLUMNS.slice(2));
    expect(LABEL_SCHEMA.required).toEqual(TEMPLATE_COLUMNS.slice(2));
  });
});

describe("labelCase retry", () => {
  const bad = { ...good, judgment: "sometimes" };

  it("does not retry a valid answer", async () => {
    const m = mock([good]);
    const r = await labelCase(m, "SYS", "case text", "desc");
    expect(m.calls).toHaveLength(1);
    expect(r.replaced).toBe(0);
    expect(r.row.judgment).toBe("bounded");
    expect(r.row.notes).toBe("");
  });

  it("retries once and uses the second answer when it is valid", async () => {
    const m = mock([bad, good]);
    const r = await labelCase(m, "SYS", "case text", "desc");
    expect(m.calls).toHaveLength(2);
    expect(r.replaced).toBe(0);
    expect(r.row.judgment).toBe("bounded");
  });

  it("retries once, then writes unknown for the invalid field and notes it", async () => {
    const m = mock([bad]);
    const r = await labelCase(m, "SYS", "case text", "desc");
    expect(m.calls).toHaveLength(2);
    expect(r.replaced).toBe(1);
    expect(r.row.judgment).toBe("unknown");
    expect(r.row.stepsKnownInAdvance).toBe("yes");
    expect(r.row.notes).toContain(REPLACED_NOTE);
  });

  it("a failed call counts as invalid output for every field", async () => {
    const complete: Complete = async () => ({ status: "error", text: "", inputTokens: 0, outputTokens: 0, thinkingTokens: 0, retries: 0 });
    const r = await labelCase({ complete }, "SYS", "case text", "desc");
    expect(r.calls).toBe(2);
    expect(r.replaced).toBe(LABEL_COLUMNS.length - 1);
    expect(r.row.recommended_design).toBe("unknown");
    expect(r.row.needed_questions).toBe("");
  });

  it("removes notes that quote the post", async () => {
    const post = "I want the system to read every incoming supplier invoice and pay it automatically.";
    const m = mock([{ ...good, notes: "The post says read every incoming supplier invoice and pay it, so writes is irreversible." }]);
    const r = await labelCase(m, "SYS", post, "desc");
    expect(r.row.notes).toBe("notes removed: they quoted the post");
    expect(quotesPost("unclear whether payments are involved", post, "desc")).toBe(false);
  });
});

describe("the prompt", () => {
  it("is the instructions as the system prompt and only the case text as the user message, at temperature 0", async () => {
    const m = mock([good]);
    const system = instructionsText();
    await labelCase(m, system, "THE CASE TEXT", "desc");
    expect(m.calls).toEqual([{ prompt: "THE CASE TEXT", options: { system, temperature: 0, jsonSchema: LABEL_SCHEMA } }]);
  });

  it("the committed instructions carry no tool code, rules, results or labels", () => {
    const system = readFileSync(fileURLToPath(new URL("../labelling/INSTRUCTIONS.md", import.meta.url)), "utf8");
    expect(system).toBe(instructionsText());
    for (const word of [/guardrail/i, /recommend_approach/, /agent-fit/i, /needs_info/, /\bexpected\b/i]) expect(system).not.toMatch(word);
  });
});

describe.skipIf(!REAL_PRESENT)(realTitle("output file"), () => {
  const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), "utf8");
  const templates = new Map<string, string>();
  for (const f of REAL_PRESENT ? ["../holdout/template.csv", "../real/template.csv"] : ["../holdout/template.csv"]) for (const r of parseCsv(read(f)).slice(1)) templates.set(r[0] ?? "", r[1] ?? "");
  const cases = [...loadHoldout().map((c) => c.id), ...(REAL_PRESENT ? loadReal() : []).map((c) => c.id)].map((id) => ({ id, text: `stub text for ${id}`, description: templates.get(id) ?? "" }));

  it("has 15 unique ids in template order, with the template's descriptions, and the scorer can read it", async () => {
    const { rows, replaced } = await labelAll(mock([good]), "SYS", cases);
    expect(replaced).toBe(0);
    expect(rows).toHaveLength(15);
    expect(new Set(rows.map((r) => r[0])).size).toBe(15);
    expect(() => checkAgainstTemplates(rows, templates)).not.toThrow();
    const csv = toCsv([[...TEMPLATE_COLUMNS], ...rows]);
    expect(parseCsv(csv)[0]).toEqual([...TEMPLATE_COLUMNS]);
    const parsed = parseLabelCsv(csv);
    expect(parsed.rows).toHaveLength(15);
    expect(parsed.problems).toEqual([]);
  });

  it("stops when a description differs from the committed template", async () => {
    const { rows } = await labelAll(mock([good]), "SYS", cases);
    const changed = rows.map((r) => [...r]);
    (changed[3] as string[])[1] = "something else";
    expect(() => checkAgainstTemplates(changed, templates)).toThrow(/description differs/);
    expect(() => checkAgainstTemplates(rows.slice(0, 14), templates)).toThrow(/Expected 15 rows/);
  });
});
