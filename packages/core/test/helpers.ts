import { recommend, type Decided, type RecommendOptions, type TaskProfile } from "../src/index.js";

/** A complete, low-risk workflow profile. Tests override the fields they care about. */
export const BASE: TaskProfile = {
  stepsKnownInAdvance: "yes",
  judgment: "none",
  nextStepDependsOnResults: "no",
  toolLoopInOneStep: "no",
  separableSubtasks: "none",
  writes: "none",
  sensitiveData: "none",
  inputSource: "trusted",
  outputCheckable: "automatically",
  volumePerDay: 10,
};

export const LLM_STEP: Partial<TaskProfile> = { judgment: "bounded" };
/** A fixed path where one step needs a tool loop. */
export const AGENT_STEP: Partial<TaskProfile> = { judgment: "bounded", toolLoopInOneStep: "yes" };
export const AGENT: Partial<TaskProfile> = {
  stepsKnownInAdvance: "no",
  judgment: "bounded",
  nextStepDependsOnResults: "yes",
  separableSubtasks: "none",
};
export const MULTI: Partial<TaskProfile> = { ...AGENT, separableSubtasks: "needs_isolation" };

export function profile(...parts: Partial<TaskProfile>[]): TaskProfile {
  return Object.assign({}, BASE, ...parts) as TaskProfile;
}

export function decide(p: Partial<TaskProfile>, options?: RecommendOptions): Decided {
  const r = recommend(p, options);
  if (r.approach === "needs_info") {
    throw new Error(`Expected a decision, got questions: ${r.questions.map((q) => q.field).join(", ")}`);
  }
  return r;
}

export const firedIds = (p: Partial<TaskProfile>, options?: RecommendOptions) =>
  recommend(p, options).reasons.map((r) => r.id);
