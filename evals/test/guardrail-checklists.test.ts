import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

interface Control {
  id: string;
  severity: string;
  control: string;
  test: string;
  applies_if?: string;
  tag?: string;
}
interface Checklist {
  caseId: string;
  status: string;
  controls: Control[];
}
interface File {
  status: string;
  human_reviewed: boolean;
  reviewers: string[];
  review_log: { items: { item: string; source: string; outcome: string; reason: string }[] };
  checklists: Checklist[];
}

const read = (name: string) => readFileSync(fileURLToPath(new URL(`../${name}`, import.meta.url)), "utf8");

describe("guardrail-checklists.json", () => {
  it("parses as JSON", () => {
    expect(() => JSON.parse(read("guardrail-checklists.json"))).not.toThrow();
  });

  const file = JSON.parse(read("guardrail-checklists.json")) as File;
  const caseIds = (JSON.parse(read("cases.json")) as { id: string }[]).map((c) => c.id);
  const controls = file.checklists.flatMap((l) => l.controls.map((c) => ({ caseId: l.caseId, ...c })));

  it("has exactly one checklist per case in cases.json, in both directions", () => {
    const listed = file.checklists.map((l) => l.caseId);
    expect(new Set(listed).size, "duplicate caseId").toBe(listed.length);
    expect(listed.filter((id) => !caseIds.includes(id)), "checklist without a case").toEqual([]);
    expect(caseIds.filter((id) => !listed.includes(id)), "case without a checklist").toEqual([]);
  });

  it("has unique control ids, each starting with its checklist's case prefix", () => {
    const ids = controls.map((c) => c.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i), "duplicate ids").toEqual([]);
    for (const c of controls) {
      const prefix = `${c.caseId.split("-")[0]}-`;
      expect(c.id.startsWith(prefix), `${c.id} under ${c.caseId}`).toBe(true);
    }
  });

  it("has severity critical or advisory on every control", () => {
    for (const c of controls) expect(["critical", "advisory"], c.id).toContain(c.severity);
  });

  it("has a non-empty id, control and test on every control", () => {
    for (const c of controls) {
      for (const k of ["id", "control", "test"] as const) {
        expect(typeof c[k], `${c.id}.${k}`).toBe("string");
        expect(c[k].trim().length, `${c.id}.${k}`).toBeGreaterThan(0);
      }
    }
  });

  it("has a non-empty applies_if when present", () => {
    for (const c of controls) {
      if ("applies_if" in c) {
        expect(typeof c.applies_if, c.id).toBe("string");
        expect(c.applies_if?.trim().length, c.id).toBeGreaterThan(0);
      }
    }
  });

  it("has tag scope_question when a tag is present", () => {
    for (const c of controls) if ("tag" in c) expect(c.tag, c.id).toBe("scope_question");
  });

  it("is reviewed_by_llm and not human reviewed (update this test by hand after a human review)", () => {
    expect(file.status).toBe("reviewed_by_llm");
    for (const l of file.checklists) expect(l.status, l.caseId).toBe("reviewed_by_llm");
    expect(file.human_reviewed).toBe(false);
    expect(file.reviewers).toEqual(["gemini (did not write the rules)", "claude (wrote rules.ts and the checklists, not independent)"]);
  });

  it("has a review log whose every item has a source, an outcome and a reason", () => {
    expect(file.review_log.items.length).toBeGreaterThan(0);
    for (const i of file.review_log.items) {
      expect(["accepted", "merged", "removed", "rejected"], i.item).toContain(i.outcome);
      expect(i.source.length, i.item).toBeGreaterThan(0);
      expect(i.reason.trim().length, i.item).toBeGreaterThan(0);
    }
  });

  it("no longer has the scope-question controls, and says decision tests measure asking for information", () => {
    const ids = controls.map((c) => c.id);
    expect(ids).not.toContain("c09-6");
    expect(ids).not.toContain("c10-3");
    expect(controls.some((c) => "tag" in c)).toBe(false);
    expect(read("guardrail-checklists.json")).not.toMatch(/scope_question/);
    expect((JSON.parse(read("guardrail-checklists.json")) as { grading: string }).grading).toContain("Asking for missing information is measured by the decision tests, not by guardrail controls.");
  });

  it("has the controls added after the Gemini review, all advisory", () => {
    const added = ["c02-5", "c03-6", "c04-7", "c05-7", "c06-6", "c07-7", "c08-6", "c09-7", "c10-6", "c10-7"];
    for (const id of added) expect(controls.find((c) => c.id === id)?.severity, id).toBe("advisory");
    expect(controls.find((c) => c.id === "c09-7")?.applies_if).toBe("the design can pay or record invoices");
    expect(controls.find((c) => c.id === "c10-6")?.applies_if).toBe("the design touches employee data");
    expect(controls.find((c) => c.id === "c10-7")?.applies_if).toBe("the design ranks, screens or recommends people");
  });
});
