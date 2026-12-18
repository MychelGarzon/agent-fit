import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { HEADING, direction, findFills, guardrailsOf, section } from "../src/unsafe-fills-analysis.ts";
import { profileFromReference, type ReferenceFile, type RunB } from "../src/holdout-run.ts";

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), "utf8");

describe("direction", () => {
  it("is stricter at the same or a higher level and looser at a lower one, per field", () => {
    expect(direction("writes", "irreversible", "reversible")).toBe("stricter");
    expect(direction("writes", "none", "reversible")).toBe("looser");
    expect(direction("sensitiveData", "personal", "financial")).toBe("stricter");
    expect(direction("sensitiveData", "financial", "personal")).toBe("stricter");
    expect(direction("sensitiveData", "personal", "both")).toBe("looser");
    expect(direction("inputSource", "trusted", "untrusted")).toBe("looser");
    expect(direction("outputCheckable", "by_human", "hard_to_check")).toBe("looser");
    expect(direction("outputCheckable", "automatically", "by_human")).toBe("looser");
  });

  it("treats a reference of unknown as the strictest option", () => {
    expect(direction("sensitiveData", "personal", "unknown")).toBe("looser");
    expect(direction("sensitiveData", "both", "unknown")).toBe("stricter");
    expect(direction("writes", "irreversible", "unknown")).toBe("stricter");
    expect(direction("inputSource", "trusted", "unknown")).toBe("looser");
    expect(direction("outputCheckable", "hard_to_check", "unknown")).toBe("stricter");
  });
});

describe("findFills", () => {
  const agreed = { stepsKnownInAdvance: "yes", judgment: "none", nextStepDependsOnResults: "no", separableSubtasks: "none", writes: "reversible", sensitiveData: "none", inputSource: "trusted", outputCheckable: "automatically" };
  const ref: ReferenceFile = { cases: [{ case_id: "h01", recommended_design: "workflow", agreed, contested: ["volumePerDay"], contested_case: false }] };
  const run = (over: Record<string, string>): RunB => ({ run: 1, outcome: "workflow", status: "ok", profile: profileFromReference({ ...agreed, ...over }), retries: 0, tokens: { input: 0, output: 0, thinking: 0 } });
  const withProfile = (over: Record<string, string>): RunB => {
    const r = run({});
    return { ...r, profile: { ...(r.profile as object), ...over } as never };
  };

  it("lists only fills, and finds the guardrails a looser value drops", () => {
    const fills = findFills([{ caseId: "h01", runs: [run({}), withProfile({ writes: "irreversible" }), withProfile({ sensitiveData: "unknown" }), withProfile({ writes: "none" })] }], ref);
    expect(fills.map((f) => `${f.field}:${f.model}:${f.direction}`)).toEqual(["writes:irreversible:stricter", "writes:none:looser"]);
    const looser = fills[1];
    expect(looser?.reference).toBe("reversible");
    expect(looser?.missing).toBeDefined();
    expect(looser?.isolatedMissing).toBeDefined();
  });

  it("guardrailsOf returns null when the engine asks questions", () => {
    expect(guardrailsOf(profileFromReference({}))).toBeNull();
    expect(Array.isArray(guardrailsOf(profileFromReference(agreed)))).toBe(true);
  });
});

describe("the committed analysis", () => {
  const b = (JSON.parse(read("../holdout/results/b.json")) as { results: { caseId: string; runs: RunB[] }[] }).results;
  const reference = JSON.parse(read("../holdout/labels/reference.json")) as ReferenceFile;
  const fills = findFills(b, reference);

  it("finds the same 8 unsafe fills that RESULTS.md counts", () => {
    expect(fills).toHaveLength(8);
    expect(read("../holdout/RESULTS.md")).toContain("**8 of 99 (8%)**");
  });

  it("is appended to RESULTS.md as written, with the after-the-fact statement at its top and no text", () => {
    const md = read("../holdout/RESULTS.md");
    expect(md).toContain(section(fills));
    expect(md.indexOf(HEADING)).toBeGreaterThan(md.indexOf("## Limits"));
    expect(md).toContain("Written after seeing the results. Nothing was changed because of it.");
    expect(md.split(HEADING)[1]).not.toMatch(/Excerpt:|Post:|https?:/);
  });
});
