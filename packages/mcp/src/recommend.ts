/**
 * The recommend_approach logic, without the MCP wiring, so it can be tested directly.
 * No network, no LLM, no files, no state.
 */
import { z } from "zod";
import {
  FIELD_VALUES,
  QUESTIONNAIRE,
  RISK_FIELDS,
  RISK_FIELD_INSTRUCTION,
  RecommendationSchema,
  STRUCTURAL_FIELDS,
  recommend,
  type TaskProfileInput,
} from "@agent-fit/core";
import { EVIDENCE_LIMIT, REASON_TEXT, TRUST_BOUNDARY, checkEvidence, type DowngradeReason } from "./evidence.js";

const MAX_TASK_TEXT = 20_000;
const MAX_EVIDENCE = 500;

const Unknown = z.literal("unknown");

/** A risk field: "unknown", or a value with a quote from the task text that states it. */
const evidenced = <const V extends readonly [string, ...string[]]>(values: V) =>
  z.union([
    Unknown,
    z.strictObject({
      value: z.enum(values),
      evidence: z.string().max(MAX_EVIDENCE).describe("An exact quote from taskText that states this value."),
    }),
  ]);

const plain = <const V extends readonly [string, ...string[]]>(values: V) => z.enum([...values, "unknown"] as [string, ...string[]]);

export const RecommendInputSchema = z.strictObject({
  taskText: z.string().min(1).max(MAX_TASK_TEXT).describe("The user's own description of the task, unedited."),
  profile: z.strictObject({
    stepsKnownInAdvance: plain(FIELD_VALUES.stepsKnownInAdvance),
    judgment: plain(FIELD_VALUES.judgment),
    nextStepDependsOnResults: plain(FIELD_VALUES.nextStepDependsOnResults),
    /** Optional, so calls written for 0.1.0 still work. Missing means "unknown". */
    toolLoopInOneStep: plain(FIELD_VALUES.toolLoopInOneStep).optional(),
    separableSubtasks: plain(FIELD_VALUES.separableSubtasks),
    writes: evidenced(FIELD_VALUES.writes),
    sensitiveData: evidenced(FIELD_VALUES.sensitiveData),
    outputCheckable: evidenced(FIELD_VALUES.outputCheckable),
    inputSource: evidenced(FIELD_VALUES.inputSource),
    volumePerDay: z.union([z.number().nonnegative().finite(), Unknown]),
  }),
  reviewThresholdPerDay: z.number().positive().finite().optional(),
});
export type RecommendInput = z.infer<typeof RecommendInputSchema>;

export const EvidenceCheckSchema = z.object({
  accepted: z.array(z.object({ field: z.string(), value: z.string(), evidence: z.string() })),
  downgraded: z.array(
    z.object({
      field: z.string(),
      claimedValue: z.string(),
      evidence: z.string(),
      reason: z.enum(["empty", "too_short", "not_in_task_text", "splits_word"]),
      explanation: z.string(),
    }),
  ),
  note: z.string(),
});
export type EvidenceCheck = z.infer<typeof EvidenceCheckSchema>;

export const RecommendOutputSchema = z.object({
  recommendation: RecommendationSchema,
  evidenceCheck: EvidenceCheckSchema,
});
export type RecommendOutput = z.infer<typeof RecommendOutputSchema>;

export function recommendApproach(input: RecommendInput): RecommendOutput {
  const accepted: EvidenceCheck["accepted"] = [];
  const downgraded: EvidenceCheck["downgraded"] = [];
  const profile: Record<string, unknown> = { ...input.profile };

  for (const field of RISK_FIELDS) {
    const claim = input.profile[field];
    if (claim === "unknown") continue;
    const result = checkEvidence(input.taskText, claim.evidence);
    if (result.ok) {
      accepted.push({ field, value: claim.value, evidence: claim.evidence });
      profile[field] = claim.value;
    } else {
      const reason: DowngradeReason = result.reason;
      downgraded.push({ field, claimedValue: claim.value, evidence: claim.evidence, reason, explanation: REASON_TEXT[reason] });
      profile[field] = "unknown";
    }
  }

  const recommendation = recommend(
    profile as TaskProfileInput,
    input.reviewThresholdPerDay === undefined ? {} : { reviewThresholdPerDay: input.reviewThresholdPerDay },
  );
  return { recommendation, evidenceCheck: { accepted, downgraded, note: EVIDENCE_LIMIT } };
}

// ---------- get_questions ----------

export const QuestionsOutputSchema = z.object({
  questions: z.array(
    z.object({
      field: z.string(),
      kind: z.enum(["structural", "risk", "volume"]),
      question: z.string(),
      guidance: z.string(),
      options: z.array(z.string()),
      needsEvidence: z.boolean(),
    }),
  ),
  riskFieldInstruction: z.string(),
  evidenceFormat: z.string(),
  trustBoundary: z.string(),
});
export type QuestionsOutput = z.infer<typeof QuestionsOutputSchema>;

export function getQuestions(): QuestionsOutput {
  return {
    questions: QUESTIONNAIRE.map((g) => {
      const kind = (STRUCTURAL_FIELDS as readonly string[]).includes(g.field)
        ? ("structural" as const)
        : (RISK_FIELDS as readonly string[]).includes(g.field)
          ? ("risk" as const)
          : ("volume" as const);
      return {
        field: g.field,
        kind,
        question: g.question,
        guidance: g.guidance,
        options: [...g.options, ...(g.field === "volumePerDay" ? [] : ["unknown"])],
        needsEvidence: kind === "risk",
      };
    }),
    riskFieldInstruction: RISK_FIELD_INSTRUCTION,
    evidenceFormat:
      'For a risk field, send "unknown" or { "value": <option>, "evidence": "<exact quote from taskText that states it>" }. ' +
      "Structural fields and volumePerDay are plain values.",
    trustBoundary: TRUST_BOUNDARY,
  };
}
