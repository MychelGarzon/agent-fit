import { describe, expect, it } from "vitest";
import { GUARDRAIL_RULES, recommend, type Adds, type TaskProfile } from "../src/index.js";
import { LLM_STEP, MULTI, decide, profile } from "./helpers.js";

const V02 = ["G13", "G4c", "G12c", "G15", "G14", "G16"] as const;
type V02Id = (typeof V02)[number];

const rule = (id: V02Id) => {
  const r = GUARDRAIL_RULES.find((x) => x.id === id);
  if (!r) throw new Error(`missing rule ${id}`);
  return r;
};
const lines = (id: V02Id) => Object.values(rule(id).adds).flat() as string[];
const allLines = (r: ReturnType<typeof decide>) => [...r.guardrails, ...r.humanApproval, ...r.failurePaths, ...r.metrics];
const ruleIds = (p: Partial<TaskProfile>) => recommend(p).reasons.map((x) => x.id);

/** A profile whose structural fields are unknown in a way that makes recommend() ask. */
const ASKS = profile({ judgment: "bounded", stepsKnownInAdvance: "unknown", nextStepDependsOnResults: "unknown" });

interface Case {
  fires: TaskProfile;
  doesNotFire: TaskProfile;
  /** Unknown risk field(s) -> provisional marking, or null when the rule is never provisional. */
  unknown: { profile: TaskProfile; fields: string[] } | null;
  /** A profile with every risk field unknown, used for the never-provisional rules. */
  allUnknown?: TaskProfile;
}

const ALL_RISK_UNKNOWN = { writes: "unknown", sensitiveData: "unknown", inputSource: "unknown", outputCheckable: "unknown" } as const;

const CASES: Record<V02Id, Case> = {
  G13: { fires: profile(), doesNotFire: ASKS, unknown: null, allUnknown: profile(LLM_STEP, ALL_RISK_UNKNOWN) },
  G14: { fires: profile(MULTI), doesNotFire: ASKS, unknown: null, allUnknown: profile(MULTI, ALL_RISK_UNKNOWN) },
  G16: { fires: profile(LLM_STEP), doesNotFire: ASKS, unknown: null, allUnknown: profile(ALL_RISK_UNKNOWN) },
  G4c: {
    fires: profile({ sensitiveData: "financial" }),
    doesNotFire: profile({ sensitiveData: "none" }),
    unknown: { profile: profile({ sensitiveData: "unknown" }), fields: ["sensitiveData"] },
  },
  G15: {
    fires: profile(LLM_STEP, { sensitiveData: "personal" }),
    // financial only: the same design with an LLM, but no personal data
    doesNotFire: profile(LLM_STEP, { sensitiveData: "financial" }),
    unknown: { profile: profile(LLM_STEP, { sensitiveData: "unknown" }), fields: ["sensitiveData"] },
  },
  G12c: {
    fires: profile(LLM_STEP, { inputSource: "untrusted", sensitiveData: "personal" }),
    doesNotFire: profile(LLM_STEP, { inputSource: "trusted", sensitiveData: "personal" }),
    unknown: {
      profile: profile(LLM_STEP, { inputSource: "unknown", sensitiveData: "unknown" }),
      fields: ["inputSource", "sensitiveData"],
    },
  },
};

describe("v0.2 guardrail rules", () => {
  it("are guardrail rules with only an adds block: no replacesApprovalOf, no extra keys", () => {
    for (const id of V02) {
      const r = rule(id);
      expect(Object.keys(r).sort(), id).toEqual(["adds", "condition", "id", "kind", "reason"]);
      expect(r.kind).toBe("guardrail");
      expect(Object.keys(r.adds).every((k) => ["guardrails", "failurePaths", "metrics"].includes(k)), id).toBe(true);
    }
  });

  it("have no severity field on any rule", () => {
    for (const r of GUARDRAIL_RULES) expect("severity" in r, r.id).toBe(false);
  });

  it("G13, G14 and G16 have an empty condition", () => {
    for (const id of ["G13", "G14", "G16"] as const) expect(rule(id).condition).toEqual({});
  });

  for (const id of V02) {
    const c = CASES[id];

    describe(id, () => {
      it("fires, and its lines are in the result", () => {
        expect(ruleIds(c.fires)).toContain(id);
        const out = decide(c.fires);
        const all = allLines(out);
        for (const line of lines(id)) expect(all).toContain(line);
      });

      it("does not fire where its condition fails, and its lines are absent", () => {
        expect(ruleIds(c.doesNotFire)).not.toContain(id);
        const r = recommend(c.doesNotFire);
        if (r.approach !== "needs_info") {
          for (const line of lines(id)) expect(allLines(r)).not.toContain(line);
        }
      });

      if (c.unknown) {
        const { profile: p, fields } = c.unknown;
        it(`with ${fields.join(" and ")} unknown, fires under the strictest assumption and is provisional`, () => {
          const out = decide(p);
          expect(out.reasons.map((x) => x.id)).toContain(id);
          for (const line of lines(id)) {
            expect(allLines(out)).toContain(line);
            expect(out.provisional).toContain(line);
          }
          for (const f of fields) {
            const q = out.openQuestions.find((x) => x.field === f);
            expect(q, `open question for ${f}`).toBeDefined();
            expect(q?.rules).toContain(id);
            for (const line of lines(id)) expect(q?.wouldRemove).toContain(line);
          }
        });

        it("is not provisional once the risk fields are answered so that it still fires", () => {
          const known = {
            ...p,
            ...Object.fromEntries(fields.map((f) => [f, f === "inputSource" ? "untrusted" : "personal"])),
          } as TaskProfile;
          const out = decide(known);
          expect(out.reasons.map((x) => x.id)).toContain(id);
          for (const line of lines(id)) expect(out.provisional).not.toContain(line);
        });
      } else if (c.allUnknown) {
        it("with every risk field unknown, still fires and is never provisional", () => {
          const out = decide(c.allUnknown as TaskProfile);
          expect(out.reasons.map((x) => x.id)).toContain(id);
          for (const line of lines(id)) {
            expect(allLines(out)).toContain(line);
            expect(out.provisional).not.toContain(line);
            for (const q of out.openQuestions) expect(q.wouldRemove).not.toContain(line);
            for (const q of out.openQuestions) expect(q.rules).not.toContain(id);
          }
        });
      }
    });
  }

  it("G16 adds to failurePaths and metrics, the others only to guardrails", () => {
    const adds = (id: V02Id): (keyof Adds)[] => Object.keys(rule(id).adds) as (keyof Adds)[];
    expect(adds("G16").sort()).toEqual(["failurePaths", "metrics"]);
    for (const id of ["G13", "G4c", "G12c", "G15", "G14"] as const) expect(adds(id)).toEqual(["guardrails"]);
  });
});
