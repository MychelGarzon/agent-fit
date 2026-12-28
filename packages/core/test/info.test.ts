import { describe, expect, it } from "vitest";
import { recommend, type TaskProfileInput } from "../src/index.js";
import { AGENT, BASE, LLM_STEP, decide, profile } from "./helpers.js";

const asked = (p: TaskProfileInput) => {
  const r = recommend(p);
  return r.approach === "needs_info" ? r.questions.map((q) => q.field) : [];
};

describe("INFO rules: ask instead of guess", () => {
  it("an empty profile asks only the structural questions", () => {
    expect(asked({})).toEqual(["stepsKnownInAdvance", "judgment", "nextStepDependsOnResults", "separableSubtasks"]);
  });

  it("INFO-1: asks a structural field only when its answer changes the approach", () => {
    // judgment none: every answer to the other structural fields gives a workflow.
    const r = recommend({ judgment: "none", writes: "none", sensitiveData: "none" });
    expect(r.approach).toBe("workflow");
    // Steps no, judgment bounded: nextStep matters (A4 vs A5), separable matters (A5 vs A6).
    expect(asked({ ...BASE, stepsKnownInAdvance: "no", judgment: "bounded", nextStepDependsOnResults: "unknown", separableSubtasks: "unknown" })).toEqual([
      "nextStepDependsOnResults",
      "separableSubtasks",
    ]);
  });

  it("INFO-1: separableSubtasks is not asked when the steps are fixed", () => {
    const r = decide({ ...profile(LLM_STEP), separableSubtasks: "unknown" });
    expect(r.approach).toBe("workflow_with_llm_step");
  });

  it("INFO-2: unknown writes does not block; it assumes irreversible and marks G1b items provisional", () => {
    const r = decide({ ...BASE, writes: "unknown" });
    expect(r.approach).toBe("workflow");
    const q = r.openQuestions.find((x) => x.field === "writes");
    expect(q?.assumed).toBe("irreversible");
    expect(q?.rules).toContain("G1b");
    expect(q?.wouldRemove).toContain("Run a dry run first that shows what would change.");
    expect(r.provisional).toContain("Run a dry run first that shows what would change.");
    expect(r.reasons.map((x) => x.id)).toContain("INFO-2");
  });

  it("INFO-2: unknown sensitiveData assumes both, so money approval appears provisionally when something is written", () => {
    const r = decide({ ...BASE, writes: "reversible", sensitiveData: "unknown" });
    const q = r.openQuestions.find((x) => x.field === "sensitiveData");
    expect(q?.assumed).toBe("both");
    expect(q?.rules).toEqual(expect.arrayContaining(["G4a", "G5"]));
    expect(r.humanApproval.join(" ")).toMatch(/Approve every action that moves money/);
    expect(r.provisional.join(" ")).toMatch(/Approve every action that moves money/);
  });

  it("INFO-3 and INFO-5: with an LLM, unknown output and input assume hard_to_check and untrusted", () => {
    const r = decide({ ...profile(LLM_STEP), outputCheckable: "unknown", inputSource: "unknown" });
    expect(r.approach).toBe("workflow_with_llm_step");
    const out = r.openQuestions.find((x) => x.field === "outputCheckable");
    const inp = r.openQuestions.find((x) => x.field === "inputSource");
    expect(out?.assumed).toBe("hard_to_check");
    expect(out?.rules).toContain("G10");
    expect(inp?.assumed).toBe("untrusted");
    expect(inp?.rules).toContain("G12a");
    expect(r.reasons.map((x) => x.id)).toEqual(expect.arrayContaining(["INFO-3", "INFO-5"]));
  });

  it("INFO-3 and INFO-5: without an LLM, unknown output and input change nothing and go to notChecked", () => {
    const r = decide({ ...BASE, outputCheckable: "unknown", inputSource: "unknown" });
    expect(r.openQuestions).toEqual([]);
    expect(r.provisional).toEqual([]);
    expect(r.notChecked.map((n) => n.field)).toEqual(expect.arrayContaining(["outputCheckable", "inputSource"]));
  });

  it("a fully known profile has no provisional items and no open questions", () => {
    const r = decide(profile(LLM_STEP, { writes: "irreversible", sensitiveData: "both" }));
    expect(r.provisional).toEqual([]);
    expect(r.openQuestions).toEqual([]);
  });

  it("INFO-4: unknown volume is not asked, keeps the strict approvals and is listed", () => {
    const r = decide({ ...profile(LLM_STEP, { writes: "irreversible", outputCheckable: "by_human" }), volumePerDay: "unknown" });
    expect(r.humanApproval).toContain("Approve each irreversible write before it runs.");
    expect(r.humanApproval).toContain("A human reviews each model output before it is used.");
    const vol = r.notChecked.find((n) => n.field === "volumePerDay");
    expect(vol?.rules.sort()).toEqual(["G1a-V", "G9-V"]);
    expect(r.assumptions.join(" ")).toMatch(/Volume is unknown/);
  });

  it("INFO-6: an unknown structural field that was not asked is listed with the rules it left unchecked", () => {
    const r = decide({ ...BASE, stepsKnownInAdvance: "unknown" });
    expect(r.approach).toBe("workflow");
    expect(r.reasons.map((x) => x.id)).toContain("INFO-6");
    const steps = r.notChecked.find((n) => n.field === "stepsKnownInAdvance");
    expect(steps?.rules).toEqual(expect.arrayContaining(["A1", "A2"]));
  });

  it("INFO-6: separableSubtasks unknown on an LLM step lists C3 as unchecked", () => {
    const r = decide({ ...profile(LLM_STEP), separableSubtasks: "unknown" });
    expect(r.notChecked.find((n) => n.field === "separableSubtasks")?.rules).toEqual(["C3"]);
  });

  it("an agent profile with unknown separableSubtasks asks it", () => {
    expect(asked({ ...profile(AGENT), separableSubtasks: "unknown" })).toEqual(["separableSubtasks"]);
  });

  it("needs_info lists structural questions only, even when risk fields are also unknown", () => {
    const r = recommend({});
    if (r.approach !== "needs_info") throw new Error("expected questions");
    expect(r.reasons.map((x) => x.id)).toEqual(["INFO-1"]);
  });

  it("every question has guidance and options", () => {
    const r = recommend({});
    if (r.approach !== "needs_info") throw new Error("expected questions");
    for (const q of r.questions) {
      expect(q.guidance.length).toBeGreaterThan(20);
      expect(q.options.length).toBeGreaterThan(0);
      expect(q.why.length).toBeGreaterThan(10);
    }
  });
});

describe("INFO-7: an unknown tool loop does not block", () => {
  // A v0.1 profile: the field is not there at all.
  const v01: TaskProfileInput = profile(LLM_STEP);
  delete v01.toolLoopInOneStep;

  it("keeps the approach, states the assumption and lists the question", () => {
    const r = decide({ ...v01, toolLoopInOneStep: "unknown" });
    expect(r.approach).toBe("workflow_with_llm_step");
    expect(r.assumptions).toEqual(["No step needs a tool loop."]);
    expect(r.reasons.map((x) => x.id)).toContain("INFO-7");
    expect(r.openQuestions).toEqual([
      expect.objectContaining({ field: "toolLoopInOneStep", options: ["no", "yes"], assumed: "no", wouldRemove: [], rules: [], couldChangeApproachTo: "workflow_with_agent_step" }),
    ]);
    expect(r.provisional).toEqual([]);
  });

  it("treats a missing field and an explicit unknown the same", () => {
    expect(recommend(v01)).toEqual(recommend({ ...v01, toolLoopInOneStep: "unknown" }));
  });

  it("adds nothing when a yes would not change the approach, or when the answer is known", () => {
    for (const p of [BASE, profile(AGENT)]) {
      const r = decide({ ...p, toolLoopInOneStep: "unknown" });
      expect(r.openQuestions).toEqual([]);
      expect(r.reasons.map((x) => x.id)).not.toContain("INFO-7");
    }
    expect(decide(profile(LLM_STEP)).openQuestions).toEqual([]);
  });

  it("is listed after the risk questions, which keep their order", () => {
    const r = decide({ ...v01, writes: "unknown", inputSource: "unknown" });
    expect(r.openQuestions.map((q) => q.field)).toEqual(["writes", "inputSource", "toolLoopInOneStep"]);
  });
});

describe("input validation", () => {
  it("rejects unknown keys so typos fail loudly", () => {
    expect(() => recommend({ ...BASE, stepsKnown: "yes" } as never)).toThrow();
  });
  it("rejects invalid values", () => {
    expect(() => recommend({ ...BASE, judgment: "some" } as never)).toThrow();
    expect(() => recommend({ ...BASE, volumePerDay: -1 })).toThrow();
  });
});
