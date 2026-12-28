import { describe, expect, it } from "vitest";
import {
  APPROACHES,
  APPROACH_RULES,
  FIELD_VALUES,
  RecommendationSchema,
  STRUCTURAL_FIELDS,
  UNKNOWN,
  approachRuleFor,
  recommend,
  type TaskProfile,
} from "../src/index.js";
import { BASE } from "./helpers.js";

/** Every combination of the given fields, each over the given values. */
function grid(fields: Record<string, readonly (string | number)[]>): Record<string, string | number>[] {
  return Object.entries(fields).reduce<Record<string, string | number>[]>(
    (acc, [field, values]) => acc.flatMap((p) => values.map((v) => ({ ...p, [field]: v }))),
    [{}],
  );
}

const structural = grid(Object.fromEntries(STRUCTURAL_FIELDS.map((f) => [f, FIELD_VALUES[f]])));
const risk = grid({
  writes: FIELD_VALUES.writes,
  sensitiveData: FIELD_VALUES.sensitiveData,
  inputSource: FIELD_VALUES.inputSource,
});
const rest = grid({ outputCheckable: FIELD_VALUES.outputCheckable, volumePerDay: [UNKNOWN, 10, 1000] });

describe("exhaustive properties", () => {
  it("exactly one approach rule matches every complete structural profile (108 combinations)", () => {
    expect(structural).toHaveLength(108);
    for (const s of structural) expect(() => approachRuleFor({ ...BASE, ...s } as TaskProfile)).not.toThrow();
  });

  it("every approach is reachable", () => {
    const reached = new Set(APPROACH_RULES.map((r) => r.approach));
    expect([...reached].sort()).toEqual([...APPROACHES].sort());
  });

  it("every complete profile gives a schema-valid decision (23,328 profiles)", () => {
    let n = 0;
    for (const s of structural)
      for (const k of risk)
        for (const o of rest) {
          const r = recommend({ ...s, ...k, ...o } as TaskProfile);
          expect(r.approach).not.toBe("needs_info");
          RecommendationSchema.parse(r);
          n++;
        }
    expect(n).toBe(23328);
  });

  it("C5: writes, sensitiveData and inputSource never change the approach", () => {
    for (const s of structural) {
      const approaches = new Set(risk.map((k) => recommend({ ...BASE, ...s, ...k } as TaskProfile).approach));
      expect(approaches.size).toBe(1);
    }
  });

  it("outputCheckable and volume never change the approach either", () => {
    for (const s of structural) {
      const approaches = new Set(rest.map((o) => recommend({ ...BASE, ...s, ...o } as TaskProfile).approach));
      expect(approaches.size).toBe(1);
    }
  });

  // The one exception: an unknown toolLoopInOneStep is assumed to be "no" and the output says so. The next test covers it.
  it("never guesses: a decision with unknown fields matches every way of filling them in, except toolLoopInOneStep", () => {
    const withUnknown = grid(
      Object.fromEntries(STRUCTURAL_FIELDS.map((f) => [f, [...FIELD_VALUES[f], UNKNOWN]])),
    );
    expect(withUnknown).toHaveLength(4 * 4 * 3 * 3 * 4);
    let decided = 0;
    for (const partial of withUnknown) {
      const r = recommend({ ...BASE, ...partial } as TaskProfile);
      if (r.approach === "needs_info") continue;
      decided++;
      const unknownFields = STRUCTURAL_FIELDS.filter((f) => f !== "toolLoopInOneStep" && partial[f] === UNKNOWN);
      const fills = grid(Object.fromEntries(unknownFields.map((f) => [f, FIELD_VALUES[f]])));
      for (const fill of fills) {
        expect(recommend({ ...BASE, ...partial, ...fill } as TaskProfile).approach).toBe(r.approach);
      }
    }
    expect(decided).toBeGreaterThan(54);
  });

  it("an unknown toolLoopInOneStep keeps the answer of no, never blocks, and names what yes would give", () => {
    const others = STRUCTURAL_FIELDS.filter((f) => f !== "toolLoopInOneStep");
    let shown = 0;
    for (const partial of grid(Object.fromEntries(others.map((f) => [f, [...FIELD_VALUES[f], UNKNOWN]])))) {
      const p = { ...BASE, ...partial } as TaskProfile;
      const unknown = recommend({ ...p, toolLoopInOneStep: UNKNOWN });
      const no = recommend({ ...p, toolLoopInOneStep: "no" });
      const yes = recommend({ ...p, toolLoopInOneStep: "yes" });
      expect(unknown.approach).toBe(no.approach);
      if (unknown.approach === "needs_info") {
        expect(unknown).toEqual(no);
        continue;
      }
      const q = unknown.openQuestions.find((x) => x.field === "toolLoopInOneStep");
      if (yes.approach === no.approach) expect(q).toBeUndefined();
      else {
        shown++;
        expect(q?.assumed).toBe("no");
        expect(q?.couldChangeApproachTo).toBe(yes.approach);
        expect(unknown.assumptions).toContain("No step needs a tool loop.");
      }
    }
    expect(shown).toBeGreaterThan(0);
  });

  it("asks only questions that matter: answering one asked field with two different values gives two different results somewhere", () => {
    const partials = grid(Object.fromEntries(STRUCTURAL_FIELDS.map((f) => [f, [...FIELD_VALUES[f], UNKNOWN]])));
    for (const partial of partials) {
      const r = recommend({ ...BASE, ...partial } as TaskProfile);
      if (r.approach === "needs_info") {
        for (const q of r.questions) {
          const field = q.field as (typeof STRUCTURAL_FIELDS)[number];
          if (!STRUCTURAL_FIELDS.includes(field)) continue;
          const others = STRUCTURAL_FIELDS.filter((f) => f !== field && partial[f] === UNKNOWN);
          const fills = grid(Object.fromEntries(others.map((f) => [f, FIELD_VALUES[f]])));
          const matters = fills.some((fill) => {
            const results = new Set(
              FIELD_VALUES[field].map(
                (v) => approachRuleFor({ ...BASE, ...partial, ...fill, [field]: v } as TaskProfile).approach,
              ),
            );
            return results.size > 1;
          });
          expect(matters, `${field} asked for ${JSON.stringify(partial)}`).toBe(true);
        }
      }
    }
  });

  it("unknown risk fields never produce needs_info, and give exactly the strictest-value lists", () => {
    const riskUnknown = grid({
      writes: ["unknown", "none"],
      sensitiveData: ["unknown", "none"],
      outputCheckable: ["unknown", "automatically"],
      inputSource: ["unknown", "trusted"],
    });
    const strict = { writes: "irreversible", sensitiveData: "both", outputCheckable: "hard_to_check", inputSource: "untrusted" };
    for (const s of structural)
      for (const k of riskUnknown) {
        const r = recommend({ ...BASE, ...s, ...k } as TaskProfile);
        if (r.approach === "needs_info") throw new Error(`needs_info for ${JSON.stringify(k)}`);
        RecommendationSchema.parse(r);
        const filled = Object.fromEntries(Object.entries(k).map(([f, v]) => [f, v === UNKNOWN ? strict[f as keyof typeof strict] : v]));
        const ref = recommend({ ...BASE, ...s, ...filled } as TaskProfile);
        if (ref.approach === "needs_info") throw new Error("unexpected");
        expect(r.approach).toBe(ref.approach);
        for (const key of ["guardrails", "humanApproval", "failurePaths", "metrics"] as const) expect(r[key]).toEqual(ref[key]);
        for (const p of r.provisional) expect([...r.guardrails, ...r.humanApproval, ...r.failurePaths, ...r.metrics]).toContain(p);
      }
  });

  it("answering an open question removes only items listed in wouldRemove, and some answer removes each of them", () => {
    const k = { writes: UNKNOWN, sensitiveData: UNKNOWN, outputCheckable: UNKNOWN, inputSource: UNKNOWN };
    for (const s of structural) {
      const r = recommend({ ...BASE, ...s, ...k } as TaskProfile);
      if (r.approach === "needs_info") throw new Error("unexpected");
      const items = (x: typeof r) => new Set([...x.guardrails, ...x.humanApproval, ...x.failurePaths, ...x.metrics]);
      const before = items(r);
      for (const q of r.openQuestions) {
        const removedSomewhere = new Set<string>();
        for (const v of FIELD_VALUES[q.field as keyof typeof FIELD_VALUES]) {
          const a = recommend({ ...BASE, ...s, ...k, [q.field]: v } as TaskProfile);
          if (a.approach === "needs_info") throw new Error("unexpected");
          const after = items(a);
          for (const item of before) if (!after.has(item)) {
            expect(q.wouldRemove).toContain(item);
            removedSomewhere.add(item);
          }
        }
        expect([...removedSomewhere].sort()).toEqual([...q.wouldRemove].sort());
      }
    }
  });

  it("is deterministic", () => {
    const p = { ...BASE, judgment: "open_ended", writes: "irreversible" } as TaskProfile;
    expect(JSON.stringify(recommend(p))).toBe(JSON.stringify(recommend(p)));
  });
});
