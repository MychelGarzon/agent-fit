import { describe, expect, it } from "vitest";
import { RULES, type TaskProfile } from "../src/index.js";
import { AGENT, AGENT_STEP, LLM_STEP, MULTI, decide, firedIds, profile } from "./helpers.js";

/**
 * One case per rule: a profile where it fires, and a near miss where it does not.
 * The near miss changes as little as possible.
 */
const ASKS = profile({ judgment: "bounded", stepsKnownInAdvance: "unknown", nextStepDependsOnResults: "unknown" });

const CASES: Record<string, { fires: TaskProfile; nearMiss: TaskProfile }> = {
  A1: { fires: profile(), nearMiss: profile(LLM_STEP) },
  A2: {
    fires: profile({ stepsKnownInAdvance: "no" }),
    nearMiss: profile({ stepsKnownInAdvance: "no", judgment: "bounded" }),
  },
  A3a: { fires: profile({ judgment: "bounded" }), nearMiss: profile({ judgment: "open_ended" }) },
  A3b: { fires: profile({ judgment: "open_ended" }), nearMiss: profile({ judgment: "bounded" }) },
  A4: {
    fires: profile({ stepsKnownInAdvance: "no", judgment: "bounded", nextStepDependsOnResults: "no" }),
    nearMiss: profile({ stepsKnownInAdvance: "no", judgment: "bounded", nextStepDependsOnResults: "yes" }),
  },
  A3c: { fires: profile(AGENT_STEP), nearMiss: profile(LLM_STEP) },
  A4b: {
    fires: profile(AGENT_STEP, { stepsKnownInAdvance: "no" }),
    nearMiss: profile(AGENT_STEP, { stepsKnownInAdvance: "no", nextStepDependsOnResults: "yes" }),
  },
  A5: { fires: profile(AGENT), nearMiss: profile(MULTI) },
  A6: { fires: profile(MULTI), nearMiss: profile(AGENT, { separableSubtasks: "shared_access" }) },
  C1a: {
    fires: profile({ nextStepDependsOnResults: "yes" }),
    nearMiss: profile({ stepsKnownInAdvance: "mostly", nextStepDependsOnResults: "yes" }),
  },
  C1b: {
    fires: profile({ stepsKnownInAdvance: "mostly", nextStepDependsOnResults: "yes" }),
    nearMiss: profile({ stepsKnownInAdvance: "mostly", nextStepDependsOnResults: "no" }),
  },
  C2: {
    fires: profile({ judgment: "open_ended" }),
    nearMiss: profile(AGENT, { judgment: "open_ended" }),
  },
  C3: { fires: profile({ separableSubtasks: "needs_isolation" }), nearMiss: profile(MULTI) },
  C4: {
    fires: profile(AGENT, { separableSubtasks: "shared_access" }),
    nearMiss: profile(LLM_STEP, { separableSubtasks: "shared_access" }),
  },
  C6: {
    fires: profile(AGENT, { toolLoopInOneStep: "yes" }),
    nearMiss: profile(AGENT_STEP),
  },
  G1a: { fires: profile(LLM_STEP, { writes: "irreversible" }), nearMiss: profile({ writes: "irreversible" }) },
  "G1a-V": {
    fires: profile(LLM_STEP, { writes: "irreversible", volumePerDay: 201 }),
    nearMiss: profile(LLM_STEP, { writes: "irreversible", volumePerDay: 200 }),
  },
  G1b: { fires: profile({ writes: "irreversible" }), nearMiss: profile(LLM_STEP, { writes: "irreversible" }) },
  G2: { fires: profile({ writes: "reversible" }), nearMiss: profile({ writes: "irreversible" }) },
  G3: { fires: profile(AGENT, { writes: "reversible" }), nearMiss: profile(LLM_STEP, { writes: "reversible" }) },
  G4a: { fires: profile({ sensitiveData: "personal" }), nearMiss: profile() },
  G4b: {
    fires: profile(LLM_STEP, { sensitiveData: "personal" }),
    nearMiss: profile({ sensitiveData: "personal" }),
  },
  G5: {
    fires: profile({ sensitiveData: "financial", writes: "reversible" }),
    nearMiss: profile({ sensitiveData: "financial", writes: "none" }),
  },
  G6: { fires: profile(MULTI, { sensitiveData: "personal" }), nearMiss: profile(AGENT, { sensitiveData: "personal" }) },
  G7: { fires: profile(LLM_STEP), nearMiss: profile() },
  G9: {
    fires: profile(LLM_STEP, { outputCheckable: "by_human" }),
    nearMiss: profile(LLM_STEP, { outputCheckable: "hard_to_check" }),
  },
  "G9-V": {
    fires: profile(LLM_STEP, { outputCheckable: "by_human", volumePerDay: 201 }),
    nearMiss: profile(LLM_STEP, { outputCheckable: "by_human", volumePerDay: 200 }),
  },
  G10: {
    fires: profile(LLM_STEP, { outputCheckable: "hard_to_check" }),
    nearMiss: profile(LLM_STEP, { outputCheckable: "by_human" }),
  },
  "G10-V": {
    fires: profile(LLM_STEP, { outputCheckable: "hard_to_check", volumePerDay: 1000 }),
    nearMiss: profile(LLM_STEP, { outputCheckable: "hard_to_check", volumePerDay: 50 }),
  },
  G11: { fires: profile(AGENT), nearMiss: profile(LLM_STEP) },
  G12a: { fires: profile(LLM_STEP, { inputSource: "untrusted" }), nearMiss: profile({ inputSource: "untrusted" }) },
  G12b: {
    fires: profile(AGENT, { inputSource: "untrusted" }),
    nearMiss: profile(LLM_STEP, { inputSource: "untrusted" }),
  },
  G17: { fires: profile(AGENT_STEP), nearMiss: profile(AGENT) },
  // v0.2. G13, G14 and G16 fire on every decided design, so their near miss is a profile that asks instead.
  G13: { fires: profile(), nearMiss: ASKS },
  G4c: { fires: profile({ sensitiveData: "financial" }), nearMiss: profile() },
  G12c: {
    fires: profile(LLM_STEP, { inputSource: "untrusted", sensitiveData: "personal" }),
    nearMiss: profile(LLM_STEP, { inputSource: "trusted", sensitiveData: "personal" }),
  },
  G15: {
    fires: profile(LLM_STEP, { sensitiveData: "personal" }),
    nearMiss: profile(LLM_STEP, { sensitiveData: "financial" }),
  },
  G14: { fires: profile(), nearMiss: ASKS },
  G16: { fires: profile(), nearMiss: ASKS },
  // Issue #6. Fires in a plain workflow too, so the near miss changes only the input source.
  G18: {
    fires: profile({ inputSource: "untrusted", sensitiveData: "personal" }),
    nearMiss: profile({ inputSource: "trusted", sensitiveData: "personal" }),
  },
};

describe("every rule", () => {
  it("has a test case, and every test case names a real rule", () => {
    expect(Object.keys(CASES).sort()).toEqual(RULES.map((r) => r.id).sort());
  });

  it("has a unique id and non-empty reason", () => {
    const ids = RULES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of RULES) expect(r.reason.length).toBeGreaterThan(10);
  });

  for (const rule of RULES) {
    const c = CASES[rule.id];
    if (!c) continue;
    it(`${rule.id} fires`, () => expect(firedIds(c.fires)).toContain(rule.id));
    it(`${rule.id} does not fire on a near miss`, () => expect(firedIds(c.nearMiss)).not.toContain(rule.id));
  }
});

describe("approach rules pick the expected approach", () => {
  const expected = {
    A1: "workflow",
    A2: "workflow",
    A3a: "workflow_with_llm_step",
    A3b: "workflow_with_llm_step",
    A4: "workflow_with_llm_step",
    A3c: "workflow_with_agent_step",
    A4b: "workflow_with_agent_step",
    A5: "single_agent",
    A6: "multi_agent",
  } as const;
  for (const [id, approach] of Object.entries(expected)) {
    it(`${id} -> ${approach}`, () => {
      const c = CASES[id];
      if (!c) throw new Error(`missing case ${id}`);
      expect(decide(c.fires).approach).toBe(approach);
    });
  }
});
