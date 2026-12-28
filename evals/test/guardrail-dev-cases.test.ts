import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { recommend } from "@agent-fit/core";
import { CaseSchema } from "../src/cases.ts";

/**
 * Dev cases for guardrail rules added after 0.2.0 (issue #6). Their labels are unreviewed drafts by the same
 * author as the rules, so they check that the rule fires where intended. They are not a holdout and say nothing
 * about how often the case occurs or whether the guardrail text is right.
 */
const FileSchema = z.array(
  z.strictObject({
    case: CaseSchema,
    rules: z.strictObject({ present: z.array(z.string()), absent: z.array(z.string()) }),
  }),
);
const entries = FileSchema.parse(JSON.parse(readFileSync(new URL("../cases-guardrails-dev.json", import.meta.url), "utf8")));

describe("guardrail dev cases (cases-guardrails-dev.json)", () => {
  it("has unique ids, unreviewed labels, and at least one case where G18 fires and one where it does not", () => {
    expect(new Set(entries.map((e) => e.case.id)).size).toBe(entries.length);
    for (const e of entries) expect(e.case.label.status).toBe("unreviewed");
    expect(entries.some((e) => e.rules.present.includes("G18"))).toBe(true);
    expect(entries.some((e) => e.rules.absent.includes("G18"))).toBe(true);
  });

  for (const { case: c, rules } of entries) {
    it(`${c.id}: gives ${c.expected}, and the expected rules fire or stay quiet`, () => {
      const r = recommend(c.profile);
      expect(r.approach).toBe(c.expected);
      const fired = r.reasons.map((x) => x.id);
      for (const id of rules.present) expect(fired, id).toContain(id);
      for (const id of rules.absent) expect(fired, id).not.toContain(id);
    });
  }

  it("c23: the output warns that the sender can be faked and names DMARC or a person, without a new approval", () => {
    const c = entries.find((e) => e.case.id.startsWith("c23"));
    const r = recommend(c?.case.profile ?? {});
    if (r.approach === "needs_info") throw new Error("expected a decision");
    const text = r.guardrails.join("\n");
    expect(text).toMatch(/can be faked/);
    expect(text).toMatch(/DMARC pass/);
    expect(text).toMatch(/person confirm the identity/);
    expect(r.failurePaths.some((x) => x.includes("cannot be verified, read no records"))).toBe(true);
  });
});
