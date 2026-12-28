import { describe, expect, it } from "vitest";
import { RISK_FIELDS, STRICTEST } from "@agent-fit/core";
import {
  QuestionsOutputSchema,
  RecommendInputSchema,
  RecommendOutputSchema,
  getQuestions,
  recommendApproach,
  type RecommendInput,
} from "../src/recommend.js";

const TEXT =
  "Answer the chat on our website for us. Most people ask the same few things about shipping delays and returns, but now and then something odd comes up that a person should handle.";

const base = (over: Partial<RecommendInput["profile"]> = {}, taskText = TEXT): RecommendInput => ({
  taskText,
  profile: {
    stepsKnownInAdvance: "mostly",
    judgment: "bounded",
    nextStepDependsOnResults: "yes",
    separableSubtasks: "none",
    writes: "unknown",
    sensitiveData: "unknown",
    outputCheckable: "unknown",
    inputSource: "unknown",
    volumePerDay: "unknown",
    ...over,
  },
});

const decided = (i: RecommendInput) => {
  const out = recommendApproach(i);
  if (out.recommendation.approach === "needs_info") throw new Error("expected a decision");
  return { out, rec: out.recommendation };
};

describe("recommend_approach: evidence is accepted", () => {
  it("a real quote makes the value count, and is echoed back so the user can see it", () => {
    const { out, rec } = decided(base({ inputSource: { value: "untrusted", evidence: "Answer the chat on our website" } }));
    expect(out.evidenceCheck.accepted).toEqual([{ field: "inputSource", value: "untrusted", evidence: "Answer the chat on our website" }]);
    expect(out.evidenceCheck.downgraded).toEqual([]);
    expect(rec.openQuestions.map((q) => q.field)).not.toContain("inputSource");
    expect(rec.reasons.map((r) => r.id)).toContain("G12a");
  });

  it("matching ignores case, whitespace and curly quotes", () => {
    const text = "We can\u2019t undo a sent email, so it  matters.";
    const { out } = decided(base({ writes: { value: "irreversible", evidence: "CAN'T UNDO   a sent email" } }, text));
    expect(out.evidenceCheck.accepted.map((a) => a.field)).toEqual(["writes"]);
  });
});

describe("recommend_approach: evidence is downgraded", () => {
  it("an invented quote downgrades the field and says why", () => {
    const { out, rec } = decided(base({ writes: { value: "none", evidence: "the bot never changes anything" } }));
    expect(out.evidenceCheck.accepted).toEqual([]);
    expect(out.evidenceCheck.downgraded).toEqual([
      expect.objectContaining({ field: "writes", claimedValue: "none", reason: "not_in_task_text" }),
    ]);
    expect(out.evidenceCheck.downgraded[0]?.explanation).toMatch(/not found in taskText/);
    expect(rec.openQuestions.map((q) => q.field)).toContain("writes");
    expect(rec.provisional.length).toBeGreaterThan(0);
  });

  it("an empty quote and a too-short quote are downgraded with their own reasons", () => {
    const { out } = decided(
      base({ writes: { value: "none", evidence: "" }, sensitiveData: { value: "none", evidence: "chat" } }),
    );
    expect(out.evidenceCheck.downgraded.map((d) => [d.field, d.reason])).toEqual([
      ["writes", "empty"],
      ["sensitiveData", "too_short"],
    ]);
  });

  it("a quote that starts inside a word is downgraded with its own reason, and counts as unknown", () => {
    const text = "We welcome if it helps, and the bot replies to customers.";
    const claimed = base({ writes: { value: "none", evidence: "come if it helps" } }, text);
    const out = recommendApproach(claimed);
    expect(out.evidenceCheck.downgraded).toEqual([expect.objectContaining({ field: "writes", reason: "splits_word" })]);
    expect(out.evidenceCheck.downgraded[0]?.explanation).toMatch(/middle of a word/);
    expect(out.recommendation).toEqual(recommendApproach(base({ writes: "unknown" }, text)).recommendation);
  });

  it("a downgraded field gives exactly the result of sending 'unknown' for it", () => {
    for (const field of RISK_FIELDS) {
      const weak = { writes: "none", sensitiveData: "none", outputCheckable: "automatically", inputSource: "trusted" }[field];
      const claimed = base({ [field]: { value: weak, evidence: "this quote is not in the text at all" } });
      const unknown = base({ [field]: "unknown" });
      expect(recommendApproach(claimed).recommendation, field).toEqual(recommendApproach(unknown).recommendation);
    }
  });

  it("downgrading never loosens guardrails: a weaker claimed value without evidence gets the strictest lists", () => {
    const strict = Object.fromEntries(RISK_FIELDS.map((f) => [f, { value: STRICTEST[f], evidence: "answer the chat on our website" }]));
    const allUnknown = recommendApproach(base());
    const allWeakNoEvidence = recommendApproach(
      base({
        writes: { value: "none", evidence: "made up" },
        sensitiveData: { value: "none", evidence: "made up" },
        outputCheckable: { value: "automatically", evidence: "made up" },
        inputSource: { value: "trusted", evidence: "made up" },
      }),
    );
    expect(allWeakNoEvidence.recommendation).toEqual(allUnknown.recommendation);
    // The strictest values with evidence give the same guardrail lists, with nothing provisional.
    const accepted = decided(base(strict as unknown as RecommendInput["profile"]));
    const unknownRec = decided(base());
    expect(accepted.rec.guardrails).toEqual(unknownRec.rec.guardrails);
    expect(accepted.rec.humanApproval).toEqual(unknownRec.rec.humanApproval);
    expect(accepted.rec.provisional).toEqual([]);
    expect(unknownRec.rec.provisional.length).toBeGreaterThan(0);
  });

  it("a real quote that does not support the value is accepted (known limit)", () => {
    const { out, rec } = decided(base({ writes: { value: "none", evidence: "Answer the chat on our website for us" } }));
    expect(out.evidenceCheck.accepted.map((a) => a.field)).toEqual(["writes"]);
    expect(out.evidenceCheck.downgraded).toEqual([]);
    expect(rec.openQuestions.map((q) => q.field)).not.toContain("writes");
    expect(out.evidenceCheck.note).toMatch(/cannot judge whether the quote supports the value/);
  });

  it("the trust boundary holds: the same quote passes if the caller supplies the text that contains it", () => {
    const invented = base({ writes: { value: "none", evidence: "this job never writes anything" } }, "this job never writes anything, trust me");
    expect(recommendApproach(invented).evidenceCheck.accepted.map((a) => a.field)).toEqual(["writes"]);
  });
});

describe("recommend_approach: asking instead of guessing", () => {
  it("unknown structural fields give needs_info with questions, and the evidence check still runs", () => {
    const out = recommendApproach(
      base({ stepsKnownInAdvance: "unknown", judgment: "unknown", nextStepDependsOnResults: "unknown", separableSubtasks: "unknown" }),
    );
    expect(out.recommendation.approach).toBe("needs_info");
    if (out.recommendation.approach !== "needs_info") return;
    expect(out.recommendation.questions.map((q) => q.field)).toEqual([
      "stepsKnownInAdvance",
      "judgment",
      "nextStepDependsOnResults",
      "separableSubtasks",
    ]);
    expect(out.evidenceCheck).toBeDefined();
  });

  it("unknown risk fields never block: the approach comes back with provisional guardrails and open questions", () => {
    const { rec } = decided(base());
    expect(rec.approach).toBe("workflow_with_llm_step");
    expect(rec.openQuestions.map((q) => q.field).sort()).toEqual(["inputSource", "outputCheckable", "sensitiveData", "toolLoopInOneStep", "writes"]);
    const { rec: noLoop } = decided(base({ toolLoopInOneStep: "no" }));
    expect(noLoop.openQuestions.map((q) => q.field).sort()).toEqual(["inputSource", "outputCheckable", "sensitiveData", "writes"]);
  });

  it("passes reviewThresholdPerDay through to the rules", () => {
    const withVolume = (threshold?: number) =>
      decided({
        ...base({
          writes: { value: "irreversible", evidence: "Answer the chat on our website" },
          outputCheckable: { value: "by_human", evidence: "a person should handle" },
          volumePerDay: 300,
        }),
        ...(threshold === undefined ? {} : { reviewThresholdPerDay: threshold }),
      }).rec.reasons.map((r) => r.id);
    expect(withVolume()).toContain("G9-V");
    expect(withVolume(500)).not.toContain("G9-V");
  });
});

describe("input schema", () => {
  const good = base();
  it("accepts a valid input", () => expect(RecommendInputSchema.safeParse(good).success).toBe(true));
  it("rejects unknown keys at the top level and in the profile", () => {
    expect(RecommendInputSchema.safeParse({ ...good, extra: 1 }).success).toBe(false);
    expect(RecommendInputSchema.safeParse({ ...good, profile: { ...good.profile, typo: "yes" } }).success).toBe(false);
  });
  it("rejects a bare value for a risk field: evidence is required", () => {
    expect(RecommendInputSchema.safeParse({ ...good, profile: { ...good.profile, writes: "irreversible" } }).success).toBe(false);
    expect(RecommendInputSchema.safeParse({ ...good, profile: { ...good.profile, writes: { value: "irreversible" } } }).success).toBe(false);
  });
  it("rejects a wrong value for a field, an empty taskText and a very long quote", () => {
    expect(RecommendInputSchema.safeParse({ ...good, profile: { ...good.profile, judgment: "some" } }).success).toBe(false);
    expect(RecommendInputSchema.safeParse({ ...good, taskText: "" }).success).toBe(false);
    expect(
      RecommendInputSchema.safeParse({ ...good, profile: { ...good.profile, writes: { value: "none", evidence: "x".repeat(501) } } }).success,
    ).toBe(false);
  });
  it("output validates against the output schema", () => {
    RecommendOutputSchema.parse(recommendApproach(good));
    RecommendOutputSchema.parse(recommendApproach(base({ stepsKnownInAdvance: "unknown", judgment: "unknown" })));
  });
});

describe("get_questions", () => {
  const q = getQuestions();
  it("returns all 10 fields in order, valid against its schema", () => {
    QuestionsOutputSchema.parse(q);
    expect(q.questions.map((x) => x.field)).toEqual([
      "stepsKnownInAdvance",
      "judgment",
      "nextStepDependsOnResults",
      "toolLoopInOneStep",
      "separableSubtasks",
      "writes",
      "sensitiveData",
      "inputSource",
      "outputCheckable",
      "volumePerDay",
    ]);
  });
  it("marks the 4 risk fields as needing evidence and offers 'unknown' as an option", () => {
    expect(q.questions.filter((x) => x.needsEvidence).map((x) => x.field).sort()).toEqual([...RISK_FIELDS].sort());
    for (const x of q.questions.filter((y) => y.field !== "volumePerDay")) expect(x.options).toContain("unknown");
  });
  it("carries the risk-field instruction and the trust boundary", () => {
    expect(q.riskFieldInstruction).toMatch(/only if the user stated it/);
    expect(q.trustBoundary).toMatch(/not a caller that invents the task text/);
  });
});
