import { z } from "zod";

/** The value every field accepts when the answer is not known yet. */
export const UNKNOWN = "unknown" as const;
export type Unknown = typeof UNKNOWN;

/** Allowed answers for each enum field, without "unknown". */
export const FIELD_VALUES = {
  stepsKnownInAdvance: ["yes", "mostly", "no"],
  judgment: ["none", "bounded", "open_ended"],
  nextStepDependsOnResults: ["yes", "no"],
  toolLoopInOneStep: ["no", "yes"],
  separableSubtasks: ["none", "shared_access", "needs_isolation"],
  writes: ["none", "reversible", "irreversible"],
  sensitiveData: ["none", "personal", "financial", "both"],
  inputSource: ["trusted", "untrusted"],
  outputCheckable: ["automatically", "by_human", "hard_to_check"],
} as const;

export type EnumField = keyof typeof FIELD_VALUES;
export type FieldValue<F extends EnumField> = (typeof FIELD_VALUES)[F][number];

/** Fields that decide the approach. */
export const STRUCTURAL_FIELDS = [
  "stepsKnownInAdvance",
  "judgment",
  "nextStepDependsOnResults",
  "toolLoopInOneStep",
  "separableSubtasks",
] as const satisfies readonly EnumField[];
export type StructuralField = (typeof STRUCTURAL_FIELDS)[number];

export const ENUM_FIELDS = Object.keys(FIELD_VALUES) as EnumField[];
export const ALL_FIELDS = [...ENUM_FIELDS, "volumePerDay"] as const;
export type ProfileField = EnumField | "volumePerDay";

function enumOrUnknown<const T extends readonly [string, ...string[]]>(values: T) {
  return z.enum([...values, UNKNOWN] as [T[number] | Unknown, ...(T[number] | Unknown)[]]).default(UNKNOWN);
}

/**
 * A structured description of a task. Every field accepts "unknown".
 * Missing fields default to "unknown". Extra fields are rejected, so typos fail loudly.
 */
export const TaskProfileSchema = z.strictObject({
  stepsKnownInAdvance: enumOrUnknown(FIELD_VALUES.stepsKnownInAdvance),
  judgment: enumOrUnknown(FIELD_VALUES.judgment),
  nextStepDependsOnResults: enumOrUnknown(FIELD_VALUES.nextStepDependsOnResults),
  toolLoopInOneStep: enumOrUnknown(FIELD_VALUES.toolLoopInOneStep),
  separableSubtasks: enumOrUnknown(FIELD_VALUES.separableSubtasks),
  writes: enumOrUnknown(FIELD_VALUES.writes),
  sensitiveData: enumOrUnknown(FIELD_VALUES.sensitiveData),
  inputSource: enumOrUnknown(FIELD_VALUES.inputSource),
  outputCheckable: enumOrUnknown(FIELD_VALUES.outputCheckable),
  volumePerDay: z.union([z.number().nonnegative().finite(), z.literal(UNKNOWN)]).default(UNKNOWN),
});

/** A parsed profile: every field is present, possibly "unknown". */
export type TaskProfile = z.output<typeof TaskProfileSchema>;
/** What callers may pass in: missing fields count as "unknown". */
export type TaskProfileInput = z.input<typeof TaskProfileSchema>;

export const APPROACHES = [
  "workflow",
  "workflow_with_llm_step",
  "workflow_with_agent_step",
  "single_agent",
  "multi_agent",
] as const;
export type Approach = (typeof APPROACHES)[number];

/** One-line definitions, simplest first. The eval baseline prompt uses these exact words. */
export const APPROACH_DEFINITIONS: Record<Approach, string> = {
  workflow: "fixed steps, no LLM",
  workflow_with_llm_step: "fixed steps, with an LLM for a bounded job (classify, extract, draft)",
  workflow_with_agent_step:
    "fixed steps, where one step is a bounded agent: a model that calls tools in a loop until a check passes or a limit is hit",
  single_agent: "the model chooses the steps and tools at run time",
  multi_agent: "separate agents with separate contexts or permissions",
};

export const LLM_APPROACHES = [
  "workflow_with_llm_step",
  "workflow_with_agent_step",
  "single_agent",
  "multi_agent",
] as const satisfies readonly Approach[];
export const AGENT_APPROACHES = [
  "workflow_with_agent_step",
  "single_agent",
  "multi_agent",
] as const satisfies readonly Approach[];

export const usesLlm = (a: Approach): boolean => (LLM_APPROACHES as readonly Approach[]).includes(a);

const RuleRefSchema = z.object({ id: z.string(), text: z.string() });

export const QuestionSchema = z.object({
  field: z.string(),
  question: z.string(),
  guidance: z.string(),
  options: z.array(z.string()),
  why: z.string(),
});
export type Question = z.infer<typeof QuestionSchema>;

const NotCheckedSchema = z.object({
  field: z.string(),
  rules: z.array(z.string()),
  note: z.string(),
});
export type NotChecked = z.infer<typeof NotCheckedSchema>;

const OpenQuestionSchema = z.object({
  field: z.string(),
  question: z.string(),
  guidance: z.string(),
  options: z.array(z.string()),
  /** Assumed until the question is answered: the strictest value, or "no" for toolLoopInOneStep. */
  assumed: z.string(),
  /** Items in this result that some answer to this question would remove. Empty for toolLoopInOneStep. */
  wouldRemove: z.array(z.string()),
  /** Set when an answer would change the approach itself. Only toolLoopInOneStep does this. */
  couldChangeApproachTo: z.enum(APPROACHES).optional(),
  /** Rules that some answer would stop from firing. */
  rules: z.array(z.string()),
});
export type OpenQuestion = z.infer<typeof OpenQuestionSchema>;

export const RecommendationSchema = z.discriminatedUnion("approach", [
  z.object({
    approach: z.literal("needs_info"),
    questions: z.array(QuestionSchema).min(1),
    reasons: z.array(RuleRefSchema),
  }),
  z.object({
    approach: z.enum(APPROACHES),
    reasons: z.array(RuleRefSchema).min(1),
    whyNotSimpler: z.array(z.string()).min(1),
    whyNotMoreComplex: z.array(z.string()).min(1),
    guardrails: z.array(z.string()),
    humanApproval: z.array(z.string()),
    failurePaths: z.array(z.string()).min(1),
    metrics: z.array(z.string()).min(1),
    /** Items that exist only because an unknown risk field was assumed at its strictest value. */
    provisional: z.array(z.string()),
    /** Questions that would relax provisional items, or (toolLoopInOneStep) change the approach. */
    openQuestions: z.array(OpenQuestionSchema),
    assumptions: z.array(z.string()),
    notChecked: z.array(NotCheckedSchema),
  }),
]);
export type Recommendation = z.infer<typeof RecommendationSchema>;
export type Decided = Exclude<Recommendation, { approach: "needs_info" }>;
export type NeedsInfo = Extract<Recommendation, { approach: "needs_info" }>;

export interface RecommendOptions {
  /**
   * Above this many tasks per day, reviewing every output by hand stops being realistic,
   * so some rules allow batch approval or sampling instead.
   * The default of 200 is a value the author chose, not a researched number. Tune it for your team.
   */
  reviewThresholdPerDay?: number;
}

export const DEFAULT_REVIEW_THRESHOLD_PER_DAY = 200;
