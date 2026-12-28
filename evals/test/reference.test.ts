import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseCsv } from "../src/csv.ts";
import { agreementReport, contestedCases } from "../src/agreement-llm.ts";
import { REAL_PRESENT, realTitle } from "../src/real.ts";
import { buildReference, compare, type Labelled } from "../src/labels.ts";
import { answered, csvOf, mkCase } from "./helpers.ts";

const row = (id: string, design: Labelled["design"], over: Partial<Labelled["fields"]> = {}, questions: Labelled["questions"] = []): Labelled => ({
  id,
  description: "d",
  design,
  questions,
  fields: { stepsKnownInAdvance: "yes", judgment: "none", nextStepDependsOnResults: "no", toolLoopInOneStep: null, separableSubtasks: "none", writes: "none", sensitiveData: "none", inputSource: "trusted", outputCheckable: "automatically", volumePerDay: "unknown", ...over },
});

describe("buildReference", () => {
  it("puts a field in the reference only where both agree, and both unknown is agreement", () => {
    const a = [row("h01", "workflow", { writes: "unknown", judgment: "bounded" })];
    const b = [row("h01", "workflow", { writes: "unknown", judgment: "open_ended" })];
    const r = buildReference(a, b);
    const c = r.cases[0];
    expect(c?.agreed.writes).toBe("unknown");
    expect(c?.agreed.judgment).toBeUndefined();
    expect(c?.contested).toEqual(["judgment"]);
    expect(c?.contestedCase).toBe(false);
    expect(c?.design).toBe("workflow");
    expect(r.fieldsInReference).toBe(8);
    expect(r.fieldsContested).toBe(1);
  });

  it("treats a design difference as a contested case, including needs_info against a design", () => {
    const a = [row("h01", "workflow"), row("h02", "needs_info", {}, ["judgment"]), row("h03", "single_agent"), row("h04", "needs_info", {}, ["judgment"])];
    const b = [row("h01", "workflow"), row("h02", "workflow"), row("h03", "multi_agent"), row("h04", "needs_info", {}, ["judgment"])];
    const r = buildReference(a, b);
    expect(r.contestedCases).toEqual(["h02", "h03"]);
    expect(r.cases.find((c) => c.caseId === "h02")?.design).toBeNull();
    expect(r.cases.find((c) => c.caseId === "h02")?.contested).toContain("recommended_design");
    expect(r.cases.find((c) => c.caseId === "h04")?.neededQuestions).toEqual(["judgment"]);
    expect(contestedCases(a, b)).toEqual(r.contestedCases);
  });

  it("contests needed_questions when both ask for more information but about different fields, without making the case contested", () => {
    const r = buildReference([row("h01", "needs_info", {}, ["judgment"])], [row("h01", "needs_info", {}, ["writes"])]);
    expect(r.cases[0]?.contested).toContain("needed_questions");
    expect(r.cases[0]?.contestedCase).toBe(false);
  });

  it("compares volumePerDay by band and stores the band", () => {
    const same = buildReference([row("h01", "workflow", { volumePerDay: 5 as never })], [row("h01", "workflow", { volumePerDay: 50 as never })]);
    expect(same.cases[0]?.agreed.volumePerDay).toBe("at_or_below_threshold");
    const differ = buildReference([row("h01", "workflow", { volumePerDay: 5 as never })], [row("h01", "workflow", { volumePerDay: 5000 as never })]);
    expect(differ.cases[0]?.contested).toEqual(["volumePerDay"]);
  });

  it("contests a cell that could not be read, and counts only ids both files have", () => {
    const r = buildReference([row("h01", null), row("h02", "workflow"), row("h05", "workflow")], [row("h01", "workflow"), row("h02", "workflow", { writes: null as never })]);
    expect(r.cases.map((c) => c.caseId)).toEqual(["h01", "h02"]);
    expect(r.contestedCases).toEqual(["h01"]);
    expect(r.cases[1]?.contested).toEqual(["writes"]);
    expect(r.onlyA).toEqual(["h05"]);
    expect(r.fieldsInReference + r.fieldsContested).toBe(2 * 9);
  });
});

describe("score-labels --reference", () => {
  const SCRIPT = fileURLToPath(new URL("../src/score-labels.ts", import.meta.url));
  const cases = [mkCase("c01-toy-one", "workflow", { judgment: "none" }), mkCase("c02-toy-two", "single_agent", { judgment: "open_ended" })];

  it("writes reference.json with the agreed values and the contested field names, and no description", () => {
    const dir = mkdtempSync(join(tmpdir(), "reference-"));
    try {
      writeFileSync(join(dir, "a.csv"), csvOf(cases.map((c) => answered(c))));
      writeFileSync(join(dir, "b.csv"), csvOf([answered(cases[0] as never, { writes: "irreversible" }), answered(cases[1] as never, { recommended_design: "workflow" })]));
      const out = join(dir, "reference.json");
      const r = spawnSync(process.execPath, [SCRIPT, "--reference", join(dir, "a.csv"), join(dir, "b.csv"), "--reference-out", out], { encoding: "utf8" });
      expect(r.status).toBe(0);
      expect(r.stdout).toContain("Reference: 2 cases, 17 of 18 fields in the reference, 1 contested, contested cases: [c02-toy-two].");
      const json = JSON.parse(readFileSync(out, "utf8")) as { counts: Record<string, unknown>; cases: Record<string, unknown>[] };
      expect(json.counts).toMatchObject({ cases: 2, fields_per_case: 9, fields_in_reference: 17, fields_contested: 1, contested_cases: ["c02-toy-two"] });
      expect(json.cases[0]).toMatchObject({ case_id: "c01-toy-one", recommended_design: "workflow", contested: ["writes"], contested_case: false });
      expect(Object.keys(json.cases[0] as object).sort()).toEqual(["agreed", "case_id", "contested", "contested_case", "needed_questions", "recommended_design"]);
      expect(readFileSync(out, "utf8")).not.toContain("Toy description");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("exits 2 when --reference gets one file or is mixed with other inputs", () => {
    const one = spawnSync(process.execPath, [SCRIPT, "--reference", "a.csv"], { encoding: "utf8" });
    expect(one.status).toBe(2);
    const mixed = spawnSync(process.execPath, [SCRIPT, "x.csv", "--reference", "a.csv", "b.csv"], { encoding: "utf8" });
    expect(mixed.status).toBe(2);
  });
});

describe("agreement-llm-v2.md and reference.json (committed)", () => {
  const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), "utf8");
  const md = read("../holdout/labels/agreement-llm-v2.md");
  const ref = JSON.parse(read("../holdout/labels/reference.json")) as { counts: { cases: number; fields_in_reference: number; fields_contested: number; contested_cases: string[] }; cases: { case_id: string }[] };

  it("covers all 15 ids and the counts add up", () => {
    expect(ref.counts.cases).toBe(15);
    expect(ref.cases.map((c) => c.case_id)).toEqual([...Array.from({ length: 10 }, (_, i) => `h${String(i + 1).padStart(2, "0")}`), ...Array.from({ length: 5 }, (_, i) => `r0${i + 1}`)]);
    expect(ref.counts.fields_in_reference + ref.counts.fields_contested).toBe(15 * 9);
  });

  it("has the contested_cases field and the reference section, matching reference.json", () => {
    expect(md).toContain(`contested_cases: [${ref.counts.contested_cases.join(", ")}]`);
    expect(md).toContain("## Reference rule");
    expect(md).toContain(`Fields in the reference: ${ref.counts.fields_in_reference}`);
    expect(md).toContain(`Fields contested: ${ref.counts.fields_contested}`);
    expect(md).toMatch(/Cohen's kappa/);
  });

  it.skipIf(!REAL_PRESENT)(realTitle("holds no post text and no task text: no run of 5 words from any template description"), () => {
    const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
    const text = ` ${words(md + read("../holdout/labels/reference.json")).join(" ")} `;
    const descriptions = ["../holdout/template.csv", "../real/template.csv"].flatMap((f) => parseCsv(read(f)).slice(1).map((r) => r[1] ?? ""));
    for (const d of descriptions) {
      const w = words(d);
      for (let i = 0; i + 5 <= w.length; i++) expect(text.includes(` ${w.slice(i, i + 5).join(" ")} `), w.slice(i, i + 5).join(" ")).toBe(false);
    }
  });

  it("agreementReport adds the reference section only when given a reference", () => {
    const a = [row("h01", "workflow")];
    const b = [row("h01", "workflow", { writes: "irreversible" })];
    const c = compare("a", a, "b", b);
    expect(agreementReport(c, [], [])).not.toContain("## Reference rule");
    expect(agreementReport(c, [], [], buildReference(a, b))).toContain("Fields contested: 1");
  });
});
