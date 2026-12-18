import { describe, expect, it } from "vitest";
import { AGENT, LLM_STEP, MULTI, decide, firedIds, profile } from "./helpers.js";

/** Cases where two rules pull in different directions, and which one wins. */
describe("structural conflicts: the simpler result wins", () => {
  it("C1a: known branches that depend on results stay a workflow, not an agent", () => {
    const r = decide(profile({ nextStepDependsOnResults: "yes" }));
    expect(r.approach).toBe("workflow");
    expect(r.whyNotMoreComplex.join(" ")).toMatch(/branches are known/);
  });

  it("C1a with bounded judgment: an LLM step routes, code branches", () => {
    expect(decide(profile(LLM_STEP, { nextStepDependsOnResults: "yes" })).approach).toBe("workflow_with_llm_step");
  });

  it("C1b: mostly known steps with open-ended judgment stay an LLM step and add a human exception path", () => {
    const r = decide(profile({ stepsKnownInAdvance: "mostly", judgment: "open_ended", nextStepDependsOnResults: "yes" }));
    expect(r.approach).toBe("workflow_with_llm_step");
    expect(r.failurePaths.join(" ")).toMatch(/human queue/);
    expect(r.reasons.map((x) => x.id)).toEqual(expect.arrayContaining(["A3b", "C1b", "C2"]));
  });

  it("C2: open-ended judgment alone does not make an agent", () => {
    expect(decide(profile({ judgment: "open_ended" })).approach).toBe("workflow_with_llm_step");
  });

  it("A2 vs A5: varying steps with no judgment stay a workflow even when the next step depends on results", () => {
    const r = decide(profile({ stepsKnownInAdvance: "no", nextStepDependsOnResults: "yes" }));
    expect(r.approach).toBe("workflow");
    expect(r.assumptions).toContain("The logic for choosing the next step can be written as code.");
  });

  it("A4 vs A5: steps chosen from the input alone get a router, with the branch assumption stated", () => {
    const r = decide(profile({ stepsKnownInAdvance: "no", judgment: "open_ended", nextStepDependsOnResults: "no" }));
    expect(r.approach).toBe("workflow_with_llm_step");
    expect(r.assumptions.join(" ")).toMatch(/Every branch can be listed in advance/);
  });

  it("C3 vs A6: isolation needs at a fixed-step level give scoped steps, not multi_agent", () => {
    for (const p of [
      profile({ separableSubtasks: "needs_isolation" }),
      profile(LLM_STEP, { separableSubtasks: "needs_isolation" }),
    ]) {
      const r = decide(p);
      expect(r.approach).not.toBe("multi_agent");
      expect(r.guardrails.join(" ")).toMatch(/own credentials and data scope/);
    }
  });

  it("C4 vs A6: shared access with different tools stays a single agent", () => {
    expect(decide(profile(AGENT, { separableSubtasks: "shared_access" })).approach).toBe("single_agent");
  });
});

describe("guardrail conflicts", () => {
  it("G1a vs G1a-V: above the threshold, batch approval replaces per-write approval, never sampling", () => {
    const low = decide(profile(LLM_STEP, { writes: "irreversible", volumePerDay: 100 }));
    const high = decide(profile(LLM_STEP, { writes: "irreversible", volumePerDay: 5000 }));
    expect(low.humanApproval).toContain("Approve each irreversible write before it runs.");
    expect(high.humanApproval).not.toContain("Approve each irreversible write before it runs.");
    expect(high.humanApproval.join(" ")).toMatch(/in batches/);
    expect(high.humanApproval.join(" ")).toMatch(/None is skipped by sampling/);
  });

  it("G1a vs G1b: never both. LLM designs approve each write, workflows use limits", () => {
    const wf = firedIds(profile({ writes: "irreversible" }));
    const llm = firedIds(profile(LLM_STEP, { writes: "irreversible" }));
    expect(wf).toContain("G1b");
    expect(wf).not.toContain("G1a");
    expect(llm).toContain("G1a");
    expect(llm).not.toContain("G1b");
  });

  it("G1b vs G5: a workflow that moves money still needs approval for every money movement", () => {
    const r = decide(profile({ writes: "irreversible", sensitiveData: "financial", volumePerDay: 10000 }));
    expect(r.approach).toBe("workflow");
    expect(r.humanApproval.join(" ")).toMatch(/Approve a run only when it would exceed a hard limit/);
    expect(r.humanApproval.join(" ")).toMatch(/Approve every action that moves money/);
  });

  it("G5 applies only when something is written", () => {
    expect(firedIds(profile({ sensitiveData: "both", writes: "none" }))).not.toContain("G5");
    expect(firedIds(profile({ sensitiveData: "both", writes: "reversible" }))).toContain("G5");
  });

  it("G9 vs G9-V: sampling replaces review of each output only above the threshold", () => {
    const low = decide(profile(LLM_STEP, { outputCheckable: "by_human", volumePerDay: 200 }));
    const high = decide(profile(LLM_STEP, { outputCheckable: "by_human", volumePerDay: 201 }));
    expect(low.humanApproval).toContain("A human reviews each model output before it is used.");
    expect(high.humanApproval).not.toContain("A human reviews each model output before it is used.");
    expect(high.humanApproval.join(" ")).toMatch(/random sample plus every low-confidence output/);
  });

  it("G9-V never weakens G1a, G5 or G12b: their approvals stay next to sampling", () => {
    const r = decide(
      profile(AGENT, {
        outputCheckable: "by_human",
        writes: "irreversible",
        sensitiveData: "financial",
        inputSource: "untrusted",
        volumePerDay: 10000,
      }),
    );
    const ids = r.reasons.map((x) => x.id);
    expect(ids).toEqual(expect.arrayContaining(["G9-V", "G1a-V", "G5", "G12b"]));
    const text = r.humanApproval.join(" ");
    expect(text).toMatch(/Approve irreversible writes in batches/);
    expect(text).toMatch(/Approve every action that moves money/);
    expect(text).toMatch(/Approve every write\. Batches are allowed/);
    expect(text).toMatch(/not on the fixed allowlist, one by one, at any volume/);
  });

  it("G12b vs G1a-V and G9-V: writes may be batched, but sends outside the allowlist stay individual at any volume", () => {
    for (const volumePerDay of [1, 200, 201, 1_000_000]) {
      const r = decide(
        profile(AGENT, { inputSource: "untrusted", writes: "irreversible", outputCheckable: "by_human", volumePerDay }),
      );
      const text = r.humanApproval.join(" ");
      expect(text).toMatch(/Approve each send to a destination not on the fixed allowlist, one by one, at any volume/);
      expect(r.guardrails).toContain("Keep a fixed allowlist of destinations the agent may send data to.");
    }
  });

  it("G12b fires for an agent with untrusted input even when it writes nothing, because sends are still possible", () => {
    const r = decide(profile(AGENT, { inputSource: "untrusted", writes: "none" }));
    expect(r.humanApproval.join(" ")).toMatch(/not on the fixed allowlist/);
  });

  it("G9-V vs G10: hard-to-check output is batch-approved, never sampled, at any volume", () => {
    const r = decide(profile(LLM_STEP, { outputCheckable: "hard_to_check", volumePerDay: 100000 }));
    expect(r.reasons.map((x) => x.id)).not.toContain("G9-V");
    expect(r.humanApproval.join(" ")).toMatch(/in batches/);
    expect(r.humanApproval.join(" ")).not.toMatch(/sample/);
  });

  it("G7, G9 and G10 never fire together", () => {
    for (const outputCheckable of ["automatically", "by_human", "hard_to_check"] as const) {
      const ids = firedIds(profile(LLM_STEP, { outputCheckable }));
      expect(ids.filter((id) => ["G7", "G9", "G10"].includes(id))).toHaveLength(1);
    }
  });

  it("G4a vs G4b: without an LLM only the logging part applies", () => {
    const wf = decide(profile({ sensitiveData: "personal" }));
    expect(wf.guardrails.join(" ")).not.toMatch(/Send the model/);
    const llm = decide(profile(LLM_STEP, { sensitiveData: "personal" }));
    expect(llm.guardrails.join(" ")).toMatch(/Send the model only the fields it needs/);
  });

  it("G3 and G12b: an agent with untrusted input gets both the tool allowlist and write approval", () => {
    const ids = firedIds(profile(AGENT, { writes: "reversible", inputSource: "untrusted" }));
    expect(ids).toEqual(expect.arrayContaining(["G3", "G12a", "G12b"]));
  });

  it("G6 adds per-agent data scoping only for multi_agent", () => {
    expect(firedIds(profile(MULTI, { sensitiveData: "both" }))).toContain("G6");
  });

  it("the review threshold is configurable", () => {
    const p = profile(LLM_STEP, { outputCheckable: "by_human", volumePerDay: 300 });
    expect(firedIds(p)).toContain("G9-V");
    expect(firedIds(p, { reviewThresholdPerDay: 500 })).not.toContain("G9-V");
  });
});
