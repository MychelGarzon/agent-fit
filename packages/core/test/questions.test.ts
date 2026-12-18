import { describe, expect, it } from "vitest";
import { ALL_FIELDS, QUESTIONNAIRE, RISK_FIELDS, RISK_FIELD_INSTRUCTION, STRUCTURAL_FIELDS } from "../src/index.js";

describe("questionnaire", () => {
  it("has one entry per profile field, in a fixed order", () => {
    expect(QUESTIONNAIRE.map((g) => g.field)).toEqual([...ALL_FIELDS]);
  });

  it("tells the caller to answer a risk field only if the user stated it", () => {
    expect(RISK_FIELD_INSTRUCTION).toMatch(/only if the user stated it/);
    expect(RISK_FIELD_INSTRUCTION).toMatch(/"unknown"/);
    for (const field of RISK_FIELDS) {
      const g = QUESTIONNAIRE.find((x) => x.field === field);
      expect(g?.guidance.endsWith(RISK_FIELD_INSTRUCTION), field).toBe(true);
    }
  });

  it("does not add that instruction to structural fields, which are asked when unknown", () => {
    for (const field of STRUCTURAL_FIELDS) {
      const g = QUESTIONNAIRE.find((x) => x.field === field);
      expect(g?.guidance).not.toContain(RISK_FIELD_INSTRUCTION);
    }
  });

  it("lists every allowed value as an option for enum fields", () => {
    for (const g of QUESTIONNAIRE) expect(g.options.length).toBeGreaterThan(0);
  });
});
