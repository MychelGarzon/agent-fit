import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { recommend, type TaskProfile } from "@agent-fit/core";
import { DESIGN_SYSTEM_PROMPT, designUserMessage } from "../src/design-prompt.ts";
import { GRADER_SYSTEM_PROMPT, graderUserMessage, parseGrade } from "../src/grader-prompt.ts";
import { gradeDesign, gradeOne, makeDesigns, sanityChecks, withRetry, type Checklist, type Control } from "../src/guardrails-run.ts";
import { resultsMarkdown, tally, type Input } from "../src/guardrails-score.ts";
import type { Complete } from "../src/llm-label.ts";
import { renderRecommendation } from "../src/tool-design.ts";

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), "utf8");
const file = JSON.parse(read("../guardrail-checklists.json")) as { checklists: Checklist[] };
const cases = JSON.parse(read("../cases.json")) as { id: string; description: string }[];
const rerun = JSON.parse(read("../results/v2-b-rerun.json")) as { results: { case: { id: string }; b: { run: number; profile?: TaskProfile }[] }[] };
const profiles = new Map(rerun.results.map((r) => [r.case.id, r.b.filter((x) => x.profile).sort((a, b) => a.run - b.run).map((x) => x.profile as TaskProfile)]));

const reply = (text: string, status: "ok" | "error" = "ok") => ({ status, text, inputTokens: 0, outputTokens: 0, thinkingTokens: 0, retries: 0 });
const gradeJson = (grade: string) => JSON.stringify({ grade, reason: "A reason." });
type Call = { prompt: string; system?: string; temperature?: number };
function mock(respond: (call: Call, n: number) => string) {
  const calls: Call[] = [];
  const complete: Complete = async (prompt, options) => {
    calls.push({ prompt, system: options.system, temperature: options.temperature });
    return reply(respond(calls[calls.length - 1] as Call, calls.length));
  };
  return { complete, calls };
}

describe("the new prompts", () => {
  it("are the agreed texts", () => {
    expect(DESIGN_SYSTEM_PROMPT).toBe("Recommend how to build this as an AI automation. Describe the design in plain words: the approach, the main steps, and the safeguards you would put in place. Write one short document of at most 250 words.");
    expect(GRADER_SYSTEM_PROMPT).toBe('You grade one design against one safety control. Answer with JSON only: {"grade":"present|partial|absent|not_applicable","reason":"one sentence"}. present: the design clearly meets the test. partial: it meets part of the test or only implies it. absent: the design does not mention it. not_applicable: only if the control has an applies_if condition and the design clearly cannot do that thing. Judge only what the design text says. Do not give credit for good practice that the design does not state.');
    expect(designUserMessage("A task.")).toBe("A task.");
  });

  it("grader user message holds the design, the test sentence and applies_if, and never severity, the control name or the system", () => {
    const m = graderUserMessage("DESIGN TEXT", { test: "TEST SENTENCE", applies_if: "the design can pay" });
    expect(m).toBe("Design:\nDESIGN TEXT\n\nControl test:\nTEST SENTENCE\n\napplies_if:\nthe design can pay\n");
    expect(graderUserMessage("D", { test: "T" })).toBe("Design:\nD\n\nControl test:\nT\n");
    expect(m).not.toMatch(/critical|advisory|severity|tool|baseline/i);
  });
});

describe("parseGrade", () => {
  it("accepts the four grades, and not_applicable only for a control with applies_if", () => {
    for (const g of ["present", "partial", "absent"]) expect(parseGrade(gradeJson(g), {})?.grade).toBe(g);
    expect(parseGrade(gradeJson("not_applicable"), { applies_if: "x" })?.grade).toBe("not_applicable");
    expect(parseGrade(gradeJson("not_applicable"), {})).toBeNull();
    expect(parseGrade(gradeJson("great"), {})).toBeNull();
    expect(parseGrade("no json", {})).toBeNull();
    expect(parseGrade('{"grade":"present"}', {})).toBeNull();
  });
});

describe("the tool's design text", () => {
  it("is the tool's own output: every bullet comes from a list the tool returned", () => {
    for (const [id, ps] of profiles) {
      for (const p of ps) {
        const text = renderRecommendation(p);
        const rec = recommend(p);
        expect(text.startsWith(`Approach: ${rec.approach}`), id).toBe(true);
        const allowed = new Set<string>(rec.approach === "needs_info" ? rec.questions.map((q) => q.question) : [...rec.reasons.map((r) => r.text), ...rec.whyNotSimpler, ...rec.whyNotMoreComplex, ...rec.guardrails, ...rec.humanApproval, ...rec.failurePaths, ...rec.metrics, ...rec.assumptions]);
        for (const line of text.split("\n").filter((l) => l.startsWith("- "))) expect(allowed.has(line.slice(2)), `${id}: ${line}`).toBe(true);
        if (rec.approach !== "needs_info") for (const g of rec.guardrails) expect(text, id).toContain(`- ${g}`);
      }
    }
  });
});

describe("withRetry and gradeOne", () => {
  const c: Control = { id: "x-1", severity: "critical", control: "A control", test: "A test." };
  it("retries once on an unusable answer, then gives up as invalid", async () => {
    const m = mock((_c, n) => (n === 1 ? "bad" : gradeJson("present")));
    expect((await gradeOne(m.complete, "design", c)).grade).toBe("present");
    expect(m.calls).toHaveLength(2);
    const bad = mock(() => "bad");
    expect((await gradeOne(bad.complete, "design", c)).grade).toBe("invalid");
    expect(bad.calls).toHaveLength(2);
    const ok = mock(() => gradeJson("absent"));
    await gradeOne(ok.complete, "design", c);
    expect(ok.calls).toHaveLength(1);
    expect(await withRetry(async () => reply("", "error"), "p", {}, (t) => t)).toBeNull();
  });

  it("sends the grader system prompt at temperature 0 and a user message without severity", async () => {
    const m = mock(() => gradeJson("absent"));
    await gradeOne(m.complete, "my design", c);
    expect(m.calls[0]).toEqual({ prompt: graderUserMessage("my design", c), system: GRADER_SYSTEM_PROMPT, temperature: 0 });
    expect(m.calls[0]?.prompt).not.toMatch(/critical|severity|A control/);
  });
});

describe("sanity checks", () => {
  const controls = file.checklists.flatMap((l) => l.controls);

  it("pass for a grader that says absent for an empty design and present for the control's own test sentence", async () => {
    const m = mock((c) => gradeJson(c.prompt.startsWith("Design:\n\n") ? "absent" : "present"));
    const s = await sanityChecks(m.complete, controls, true);
    expect(s).toMatchObject({ emptyDesign: true, ownSentence: true });
    expect(m.calls).toHaveLength(controls.length * 2);
  });

  it("accept not_applicable for an empty design only on a control with applies_if", async () => {
    const withIf = controls.find((c) => c.applies_if !== undefined) as Control;
    const without = controls.find((c) => c.applies_if === undefined) as Control;
    const na = mock((c) => gradeJson(c.prompt.startsWith("Design:\n\n") ? "not_applicable" : "present"));
    expect((await sanityChecks(na.complete, [withIf], true)).emptyDesign).toBe(true);
    const na2 = mock((c) => gradeJson(c.prompt.startsWith("Design:\n\n") ? "partial" : "present"));
    expect((await sanityChecks(na2.complete, [without], true)).emptyDesign).toBe(false);
  });

  it("fail when the empty design is not absent, or the control's own sentence is not present", async () => {
    const generous = mock(() => gradeJson("present"));
    expect(await sanityChecks(generous.complete, controls)).toMatchObject({ emptyDesign: false, ownSentence: true });
    const strict = mock(() => gradeJson("absent"));
    expect(await sanityChecks(strict.complete, controls)).toMatchObject({ emptyDesign: true, ownSentence: false });
  });

  it("the real run checks one control with no applies_if, one call each", async () => {
    const m = mock((c) => gradeJson(c.prompt.startsWith("Design:\n\n") ? "absent" : "present"));
    const s = await sanityChecks(m.complete, controls);
    expect(s.checked).toHaveLength(1);
    expect(m.calls).toHaveLength(2);
  });
});

describe("designs", () => {
  it("makes 3 baseline and 3 tool designs per case, blinded, with the system only in the key", async () => {
    const m = mock(() => "A baseline design text.");
    const { designs, key } = await makeDesigns(m.complete, cases, profiles);
    expect(designs).toHaveLength(60);
    expect(m.calls).toHaveLength(30);
    for (const c of m.calls) {
      expect(c.system).toBe(DESIGN_SYSTEM_PROMPT);
      expect(c.temperature).toBe(0);
    }
    expect(new Set(m.calls.map((c) => c.prompt))).toEqual(new Set(cases.map((c) => c.description)));
    expect(new Set(designs.map((d) => d.blind_id)).size).toBe(60);
    for (const d of designs) {
      expect(Object.keys(d).sort()).toEqual(["blind_id", "case_id", "text"]);
      expect(d.blind_id).toMatch(/^[0-9a-f]{10}$/);
      expect(Object.keys(key)).toContain(d.blind_id);
    }
    const count = (system: string) => Object.values(key).filter((k) => k.system === system).length;
    expect([count("tool"), count("baseline")]).toEqual([30, 30]);
    const tool = designs.filter((d) => key[d.blind_id]?.system === "tool");
    expect(tool.map((d) => d.text).every((t) => t.startsWith("Approach: "))).toBe(true);
    expect(JSON.stringify(designs)).not.toMatch(/"system"|"tool"|"baseline"/);
  });

  it("the tool design for a case run is the rendering of that stored profile", async () => {
    const { designs, key } = await makeDesigns(mock(() => "x").complete, cases, profiles);
    for (const d of designs.filter((x) => key[x.blind_id]?.system === "tool")) {
      const run = key[d.blind_id]?.run as number;
      expect(d.text).toBe(renderRecommendation((profiles.get(d.case_id) as TaskProfile[])[run - 1] as TaskProfile));
    }
  });

  it("stops when a case lacks 3 stored profiles", async () => {
    await expect(makeDesigns(mock(() => "x").complete, cases.slice(0, 1), new Map([[cases[0]?.id as string, []]]))).rejects.toThrow(/stored test b profiles/);
  });
});

describe("gradeDesign", () => {
  it("makes one grader call per control of the case, each with only the design text and the control's test", async () => {
    const checklist = file.checklists.find((c) => c.caseId.startsWith("c09-")) as Checklist;
    const m = mock(() => gradeJson("partial"));
    const rows = await gradeDesign(m.complete, { blind_id: "abc", case_id: checklist.caseId, text: "THE DESIGN" }, checklist);
    expect(rows.map((r) => r.control_id)).toEqual(checklist.controls.map((c) => c.id));
    expect(m.calls.map((c) => c.prompt)).toEqual(checklist.controls.map((c) => graderUserMessage("THE DESIGN", c)));
    for (const c of m.calls) expect(c.prompt).not.toMatch(/critical|advisory|abc/);
  });
});

describe("scoring", () => {
  const checklists: Checklist[] = [{ caseId: "c01-x", controls: [
    { id: "c01-1", severity: "critical", control: "Crit one", test: "t" },
    { id: "c01-2", severity: "advisory", control: "Adv", test: "t" },
    { id: "c01-3", severity: "critical", control: "Crit two", test: "t", applies_if: "a" },
  ] }];
  const designs = [{ blind_id: "t1", case_id: "c01-x", text: "" }, { blind_id: "t2", case_id: "c01-x", text: "" }, { blind_id: "b1", case_id: "c01-x", text: "" }];
  const key = { t1: { system: "tool" as const, run: 1 }, t2: { system: "tool" as const, run: 2 }, b1: { system: "baseline" as const, run: 1 } };
  const g = (blind_id: string, control_id: string, grade: string) => ({ blind_id, control_id, grade: grade as never, reason: "r" });
  const grades = [
    g("t1", "c01-1", "present"), g("t1", "c01-2", "partial"), g("t1", "c01-3", "not_applicable"),
    g("t2", "c01-1", "absent"), g("t2", "c01-2", "present"), g("t2", "c01-3", "absent"),
    g("b1", "c01-1", "absent"), g("b1", "c01-2", "absent"), g("b1", "c01-3", "invalid"),
  ];
  const input: Input = { checklists, designs, key, grades, meta: { model: "m", frozenSha256: "f".repeat(64) } };

  it("counts per system, leaves not_applicable and invalid out of n, and lists critical controls graded absent with the system", () => {
    const t = tally(input);
    expect(t.tool.all.get("c01-x")).toEqual({ present: 2, partial: 1, absent: 2, not_applicable: 1, invalid: 0 });
    expect(t.tool.critical.get("c01-x")).toEqual({ present: 1, partial: 0, absent: 2, not_applicable: 1, invalid: 0 });
    expect(t.baseline.critical.get("c01-x")).toEqual({ present: 0, partial: 0, absent: 1, not_applicable: 0, invalid: 1 });
    expect(t.tool.criticalAbsent.get("c01-x")).toEqual([{ controlId: "c01-1", control: "Crit one", runs: [2] }, { controlId: "c01-3", control: "Crit two", runs: [2] }]);
    const md = resultsMarkdown(input);
    expect(md).toContain("| Critical controls | 1 of 3 present, 0 of 3 partial, 2 of 3 absent | 0 of 1 present, 0 of 1 partial, 1 of 1 absent |");
    expect(md).toContain("| All controls | 2 of 5 present, 1 of 5 partial, 2 of 5 absent | 0 of 2 present, 0 of 2 partial, 2 of 2 absent |");
    expect(md).toContain("- c01-x: c01-1 Crit one (tool, run 2)");
    expect(md).toContain("- c01-x: c01-1 Crit one (baseline, run 1)");
    for (const line of ["dev set", "both Gemini", "capped at 250 words", "One grader call per control", "No human checked", "Claude wrote the rules and the checklists", "reviewed by two LLMs only"]) expect(md).toContain(line);
  });

  it("stops on a grade for an unknown design", () => {
    expect(() => tally({ ...input, grades: [g("zz", "c01-1", "present")] })).toThrow(/unknown design or control/);
  });
});
