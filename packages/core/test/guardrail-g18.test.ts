import { describe, expect, it } from "vitest";
import { APPROACHES, FIELD_VALUES, GUARDRAIL_RULES, recommend, type TaskProfile } from "../src/index.js";
import { AGENT, AGENT_STEP, LLM_STEP, MULTI, decide, profile } from "./helpers.js";

/** Issue #6: a sender address or claimed identity that decides which records are read can be faked. */
const g18 = GUARDRAIL_RULES.find((r) => r.id === "G18");
if (!g18) throw new Error("missing rule G18");
const lines = Object.values(g18.adds).flat() as string[];
const allLines = (r: ReturnType<typeof decide>) => [...r.guardrails, ...r.humanApproval, ...r.failurePaths, ...r.metrics];
const ids = (p: Partial<TaskProfile>) => recommend(p).reasons.map((x) => x.id);

const STRUCTURES = { workflow: {}, llmStep: LLM_STEP, agentStep: AGENT_STEP, agent: AGENT, multi: MULTI };

describe("G18: claimed identity in untrusted input", () => {
  it("adds one guardrail, one failure path and one metric, and no human approval", () => {
    expect(Object.keys(g18.adds).sort()).toEqual(["failurePaths", "guardrails", "metrics"]);
    for (const k of ["guardrails", "failurePaths", "metrics"] as const) expect(g18.adds[k]).toHaveLength(1);
    expect(g18.replacesApprovalOf).toBeUndefined();
  });

  it("says the address can be faked and names DMARC, the fallback checks and a person", () => {
    const [text] = g18.adds.guardrails ?? [];
    expect(text).toMatch(/can be faked/);
    expect(text).toMatch(/DMARC pass/);
    expect(text).toMatch(/SPF or DKIM passed and is aligned/);
    expect(text).toMatch(/no DMARC result/);
    expect(text).toMatch(/signed token|verified contact/);
    expect(text).toMatch(/person confirm/);
  });

  it("makes every line conditional on a claimed identity deciding which records are used", () => {
    for (const line of lines) expect(line).toMatch(/^(If|Where) a sender address/);
  });

  for (const [name, structure] of Object.entries(STRUCTURES)) {
    for (const sensitiveData of ["personal", "financial", "both"] as const) {
      it(`fires for ${name} with untrusted input and ${sensitiveData} data, and its lines are in the result`, () => {
        const out = decide(profile(structure, { inputSource: "untrusted", sensitiveData }));
        expect(out.reasons.map((r) => r.id)).toContain("G18");
        for (const line of lines) expect(allLines(out)).toContain(line);
        for (const line of lines) expect(out.provisional).not.toContain(line);
      });
    }
    it(`does not fire for ${name} with trusted input or no sensitive data`, () => {
      expect(ids(profile(structure, { inputSource: "trusted", sensitiveData: "both" }))).not.toContain("G18");
      expect(ids(profile(structure, { inputSource: "untrusted", sensitiveData: "none" }))).not.toContain("G18");
    });
  }

  for (const fields of [["inputSource"], ["sensitiveData"], ["inputSource", "sensitiveData"]] as const) {
    it(`with ${fields.join(" and ")} unknown, fires and is provisional, and the open question names it`, () => {
      const known = { inputSource: "untrusted", sensitiveData: "personal" } as const;
      const p = profile(known, Object.fromEntries(fields.map((f) => [f, "unknown"])));
      const out = decide(p);
      expect(out.reasons.map((r) => r.id)).toContain("G18");
      for (const line of lines) expect(out.provisional).toContain(line);
      for (const f of fields) {
        const q = out.openQuestions.find((x) => x.field === f);
        expect(q?.rules).toContain("G18");
        for (const line of lines) expect(q?.wouldRemove).toContain(line);
      }
    });
  }

  it("never changes the approach (invariant C5) over every structural and risk combination it reads", () => {
    for (const structure of Object.values(STRUCTURES)) {
      const approaches = new Set<string>();
      for (const inputSource of [...FIELD_VALUES.inputSource, "unknown"] as const) {
        for (const sensitiveData of [...FIELD_VALUES.sensitiveData, "unknown"] as const) {
          approaches.add(recommend(profile(structure, { inputSource, sensitiveData })).approach);
        }
      }
      expect(approaches.size).toBe(1);
      expect(APPROACHES as readonly string[]).toContain([...approaches][0]);
    }
  });
});
