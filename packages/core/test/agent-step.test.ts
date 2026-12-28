import { describe, expect, it } from "vitest";
import { AGENT_APPROACHES, APPROACHES, LLM_APPROACHES, type TaskProfile } from "../src/index.js";
import { AGENT, AGENT_STEP, LLM_STEP, MULTI, decide, firedIds, profile } from "./helpers.js";

const OUTER = { stepsKnownInAdvance: "yes", nextStepDependsOnResults: "no", toolLoopInOneStep: "yes" } as const;
/** The invented tasks from docs/v0.2-hybrid-design.md, section 1. */
const TASKS: Record<string, Partial<TaskProfile>> = {
  "T1 fix the nightly build": { judgment: "open_ended", writes: "reversible", volumePerDay: 5 },
  "T2 match invoices to orders": { judgment: "bounded", writes: "reversible", sensitiveData: "financial", inputSource: "untrusted", volumePerDay: 60 },
  "T3 company brief": { judgment: "open_ended", writes: "reversible", inputSource: "untrusted", outputCheckable: "by_human", volumePerDay: 20 },
  "T4 weekly data question": { judgment: "open_ended", writes: "reversible", outputCheckable: "by_human", volumePerDay: 3 },
  "T5 late orders": { judgment: "bounded", writes: "irreversible", sensitiveData: "personal", inputSource: "untrusted", outputCheckable: "by_human", volumePerDay: 500 },
};

describe("workflow_with_agent_step", () => {
  it("sits between the LLM step and the single agent, and counts as both an LLM and an agent approach", () => {
    expect(APPROACHES).toEqual(["workflow", "workflow_with_llm_step", "workflow_with_agent_step", "single_agent", "multi_agent"]);
    expect(LLM_APPROACHES).toContain("workflow_with_agent_step");
    expect(AGENT_APPROACHES).toContain("workflow_with_agent_step");
  });

  for (const [name, task] of Object.entries(TASKS)) {
    it(`${name}: a loop in one step gives the agent step with its limits`, () => {
      const p = profile(task, OUTER);
      expect(decide(p).approach).toBe("workflow_with_agent_step");
      expect(firedIds(p)).toEqual(expect.arrayContaining(["A3c", "G3", "G11", "G17"]));
      expect(firedIds(p).includes("G12b")).toBe(task.inputSource === "untrusted");
      expect(decide({ ...p, toolLoopInOneStep: "no" }).approach).toBe("workflow_with_llm_step");
      expect(decide({ ...p, stepsKnownInAdvance: "no", nextStepDependsOnResults: "yes" }).approach).toBe("single_agent");
    });
  }

  it("has every guardrail and approval a single agent has for the same risks", () => {
    const risks: Partial<TaskProfile> = { writes: "irreversible", sensitiveData: "both", inputSource: "untrusted", outputCheckable: "hard_to_check" };
    const step = decide(profile(AGENT_STEP, risks));
    const agent = decide(profile(AGENT, risks));
    expect(step.guardrails).toEqual(expect.arrayContaining(agent.guardrails));
    expect(step.humanApproval).toEqual(agent.humanApproval);
  });

  it("does not claim that the branches are all in code or that the judgment is one call", () => {
    const p = profile(AGENT_STEP, { judgment: "open_ended", nextStepDependsOnResults: "yes" });
    expect(firedIds(p)).not.toContain("C1a");
    expect(firedIds(p)).not.toContain("C2");
  });

  it("isolates by scoping steps, not by adding agents", () => {
    const p = profile(AGENT_STEP, { separableSubtasks: "needs_isolation" });
    expect(decide(p).approach).toBe("workflow_with_agent_step");
    expect(firedIds(p)).toContain("C3");
  });

  it("a loop without judgment is still plain code", () => {
    expect(decide(profile({ toolLoopInOneStep: "yes" })).approach).toBe("workflow");
  });

  it("a loop inside an unpredictable task does not change the approach, but C6 says why", () => {
    for (const [base, approach] of [[AGENT, "single_agent"], [MULTI, "multi_agent"]] as const) {
      const r = decide(profile(base, { toolLoopInOneStep: "yes" }));
      expect(r.approach).toBe(approach);
      expect(r.whyNotMoreComplex.join(" ")).toMatch(/answer stepsKnownInAdvance for those steps only/);
    }
    expect(firedIds(profile(LLM_STEP))).not.toContain("C6");
  });
});
