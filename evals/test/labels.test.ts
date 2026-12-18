import { describe, expect, it } from "vitest";
import {
  LabelFileError,
  cohensKappa,
  compare,
  formatComparison,
  formatProblems,
  fromCase,
  normalizeDesign,
  normalizeField,
  normalizeQuestions,
  parseLabelCsv,
  volumeKey,
  type Labelled,
} from "../src/labels.ts";
import { TEMPLATE_COLUMNS } from "../src/labelling-kit.ts";
import { ALL_UNKNOWN, answered, csvOf, mkCase } from "./helpers.ts";

describe("normalizeDesign", () => {
  it("accepts the four design names, in any case", () => {
    expect(normalizeDesign("workflow")).toBe("workflow");
    expect(normalizeDesign(" Workflow_With_LLM_Step ")).toBe("workflow_with_llm_step");
    expect(normalizeDesign("SINGLE_AGENT")).toBe("single_agent");
    expect(normalizeDesign("multi_agent")).toBe("multi_agent");
  });
  it("accepts spaces or hyphens in place of underscores", () => {
    expect(normalizeDesign("single agent")).toBe("single_agent");
    expect(normalizeDesign("workflow-with-llm-step")).toBe("workflow_with_llm_step");
  });
  it("maps every spelling of 'need more information' to needs_info", () => {
    for (const v of ["need_more_information", "Need more information", "needs more info", "needs_info", "need info", "needs-information"]) {
      expect(normalizeDesign(v), v).toBe("needs_info");
    }
  });
  it("tells empty from invalid", () => {
    expect(normalizeDesign("")).toBe("empty");
    expect(normalizeDesign("   ")).toBe("empty");
    expect(normalizeDesign("agent")).toBe("invalid");
    expect(normalizeDesign("workflow plus llm")).toBe("invalid");
  });
});

describe("normalizeField", () => {
  it("accepts the options of an enum field, ignoring case, spaces and hyphens", () => {
    expect(normalizeField("judgment", "Open_Ended")).toBe("open_ended");
    expect(normalizeField("judgment", "open ended")).toBe("open_ended");
    expect(normalizeField("judgment", "open-ended")).toBe("open_ended");
    expect(normalizeField("outputCheckable", "BY_HUMAN")).toBe("by_human");
  });
  it("accepts unknown for every field", () => {
    expect(normalizeField("writes", "Unknown")).toBe("unknown");
    expect(normalizeField("volumePerDay", "unknown")).toBe("unknown");
  });
  it("rejects values that belong to another field or are not options", () => {
    expect(normalizeField("writes", "personal")).toBe("invalid");
    expect(normalizeField("judgment", "sometimes")).toBe("invalid");
  });
  it("reads volume as a number, with a dot or a comma as decimal mark", () => {
    expect(normalizeField("volumePerDay", "300")).toBe("300");
    expect(normalizeField("volumePerDay", "0.14")).toBe("0.14");
    expect(normalizeField("volumePerDay", "0,14")).toBe("0.14");
    expect(normalizeField("volumePerDay", " 1 ")).toBe("1");
  });
  it("rejects volume that is not a plain non-negative number", () => {
    for (const v of ["-1", "many", "1 000", "10/day", "1e3"]) expect(normalizeField("volumePerDay", v), v).toBe("invalid");
  });
  it("tells empty from invalid", () => {
    expect(normalizeField("writes", "")).toBe("empty");
  });
});

describe("normalizeQuestions", () => {
  it("splits on spaces, commas, semicolons and bars, ignoring case and repeats", () => {
    expect(normalizeQuestions("judgment writes").fields).toEqual(["judgment", "writes"]);
    expect(normalizeQuestions("Judgment, WRITES; judgment | inputSource").fields).toEqual(["judgment", "writes", "inputSource"]);
    expect(normalizeQuestions("judgment\nwrites").fields).toEqual(["judgment", "writes"]);
  });
  it("reports names that are not fields", () => {
    expect(normalizeQuestions("judgment budget").invalid).toEqual(["budget"]);
  });
  it("accepts an empty cell", () => {
    expect(normalizeQuestions("")).toEqual({ fields: [], invalid: [] });
  });
});

describe("volumeKey", () => {
  it("bands volume at the 200 a day threshold the rules use", () => {
    expect(volumeKey("200")).toBe("at_or_below_threshold");
    expect(volumeKey("201")).toBe("above_threshold");
    expect(volumeKey("0.14")).toBe("at_or_below_threshold");
    expect(volumeKey("unknown")).toBe("unknown");
    expect(volumeKey(null)).toBeNull();
  });
});

describe("parseLabelCsv", () => {
  const c1 = mkCase("c01-toy-one", "workflow", { writes: "none", volumePerDay: 5 });

  it("reads a fully answered row", () => {
    const { rows, problems } = parseLabelCsv(csvOf([answered(c1)]));
    expect(problems).toEqual([]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: "c01-toy-one", design: "workflow", questions: [] });
    expect(rows[0]?.fields.writes).toBe("none");
    expect(rows[0]?.fields.volumePerDay).toBe("5");
    expect(rows[0]?.fields.judgment).toBe("unknown");
  });

  it("throws a clear error for a missing column or an empty file", () => {
    expect(() => parseLabelCsv("case_id,description\nx,y\n")).toThrow(LabelFileError);
    expect(() => parseLabelCsv("case_id,description\nx,y\n")).toThrow(/Missing columns: recommended_design/);
    expect(() => parseLabelCsv("")).toThrow(/empty/);
  });

  it("does not care about column order, header case, or extra columns", () => {
    const columns = [...TEMPLATE_COLUMNS].reverse().concat("reviewer");
    const text = csvOf([{ ...answered(c1), reviewer: "me" }], columns).replace(/^.*\n/, (h) => h.toUpperCase());
    const { rows, problems } = parseLabelCsv(text);
    expect(problems).toEqual([]);
    expect(rows[0]?.design).toBe("workflow");
  });

  it("reads a semicolon-separated file with commas inside descriptions", () => {
    const { rows, problems } = parseLabelCsv(csvOf([answered(c1)], TEMPLATE_COLUMNS, ";"));
    expect(problems).toEqual([]);
    expect(rows[0]?.description).toBe(c1.description);
  });

  it("keeps a description with quotes and line breaks intact", () => {
    const text = csvOf([answered(c1, { description: 'He said "send it",\nthen left.' })]);
    expect(parseLabelCsv(text).rows[0]?.description).toBe('He said "send it",\nthen left.');
  });

  it("skips blank rows left in a spreadsheet", () => {
    const text = csvOf([answered(c1), { case_id: "" }]);
    expect(parseLabelCsv(text).rows).toHaveLength(1);
  });

  it("flags empty cells and leaves them out of scoring", () => {
    const { rows, problems } = parseLabelCsv(csvOf([answered(c1, { writes: "", recommended_design: "" })]));
    expect(problems.map((p) => [p.column, p.kind])).toEqual([
      ["recommended_design", "missing"],
      ["writes", "missing"],
    ]);
    expect(rows[0]?.design).toBeNull();
    expect(rows[0]?.questions).toBeNull();
    expect(rows[0]?.fields.writes).toBeNull();
  });

  it("flags invalid values with the text that was written", () => {
    const { rows, problems } = parseLabelCsv(
      csvOf([answered(c1, { judgment: "maybe", recommended_design: "agent", needed_questions: "judgment budget" })]),
    );
    expect(problems).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ column: "recommended_design", kind: "invalid", value: "agent" }),
        expect.objectContaining({ column: "judgment", kind: "invalid", value: "maybe" }),
        expect.objectContaining({ column: "needed_questions", kind: "invalid", value: "budget" }),
      ]),
    );
    expect(rows[0]?.fields.judgment).toBeNull();
  });

  it("keeps the first of two rows with the same case_id and reports the repeat", () => {
    const { rows, problems } = parseLabelCsv(csvOf([answered(c1), answered(c1, { recommended_design: "single_agent" })]));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.design).toBe("workflow");
    expect(problems).toEqual([expect.objectContaining({ kind: "duplicate_case", caseId: "c01-toy-one", row: 2 })]);
  });

  it("an unanswered template (header only, or rows with empty answers) scores nothing and does not crash", () => {
    expect(parseLabelCsv(csvOf([])).rows).toEqual([]);
    const { rows, problems } = parseLabelCsv(csvOf([{ case_id: "c01-toy-one", description: "x" }]));
    expect(rows[0]?.design).toBeNull();
    // One empty design cell and nine empty field cells. needed_questions may be empty, so it is not counted.
    expect(problems).toHaveLength(10);
    expect(problems.every((p) => p.kind === "missing")).toBe(true);
  });
});

describe("fromCase", () => {
  it("turns a case into the same shape as a labeller's answers", () => {
    const decided = fromCase(mkCase("c01-toy-one", "single_agent", { judgment: "open_ended", volumePerDay: 12 }));
    expect(decided.design).toBe("single_agent");
    expect(decided.questions).toEqual([]);
    expect(decided.fields.judgment).toBe("open_ended");
    expect(decided.fields.volumePerDay).toBe("12");
    const ask = fromCase(mkCase("c02-toy-two", "needs_info", {}, { expectedQuestions: ["judgment", "writes"] }));
    expect(ask.design).toBe("needs_info");
    expect(ask.questions).toEqual(["judgment", "writes"]);
  });
});

describe("cohensKappa", () => {
  const rep = (a: string, b: string, n: number) => Array.from({ length: n }, () => [a, b] as const);
  it("is 1 for perfect agreement across more than one category", () => {
    expect(cohensKappa([["a", "a"], ["b", "b"], ["a", "a"]])).toBe(1);
  });
  it("matches the textbook example (20 yes/yes, 5 yes/no, 10 no/yes, 15 no/no gives 0.4)", () => {
    const pairs = [...rep("yes", "yes", 20), ...rep("yes", "no", 5), ...rep("no", "yes", 10), ...rep("no", "no", 15)];
    expect(cohensKappa(pairs)).toBeCloseTo(0.4, 10);
  });
  it("is -1 when two raters swap two categories every time", () => {
    expect(cohensKappa([["a", "b"], ["b", "a"]])).toBe(-1);
  });
  it("is 0 when agreement is no better than chance", () => {
    expect(cohensKappa([["a", "a"], ["a", "b"], ["b", "a"], ["b", "b"]])).toBeCloseTo(0, 10);
  });
  it("is undefined (null) when chance agreement is 1, and for no data", () => {
    expect(cohensKappa([["a", "a"], ["a", "a"]])).toBeNull();
    expect(cohensKappa([])).toBeNull();
  });
});

describe("compare", () => {
  const cases = [
    mkCase("c01-toy-one", "workflow", { judgment: "none", writes: "none", volumePerDay: 5 }),
    mkCase("c02-toy-two", "single_agent", { judgment: "open_ended", writes: "reversible", volumePerDay: 300 }),
    mkCase("c03-toy-three", "needs_info", {}, { expectedQuestions: ["judgment", "writes"] }),
  ];
  const reference = cases.map(fromCase);
  const labelled = (rows: Record<string, string>[]) => parseLabelCsv(csvOf(rows)).rows;
  const perfect = cases.map((c) => answered(c));

  it("reports full agreement for identical answers, with no disagreements", () => {
    const r = compare("labeller", labelled(perfect), "cases", reference);
    expect(r.shared).toBe(3);
    expect(r.design).toMatchObject({ n: 3, agree: 3 });
    expect(r.design.kappa).toBe(1);
    expect(r.questions).toMatchObject({ n: 1, exact: 1, meanOverlap: 1 });
    expect(r.fieldsTotal.agree).toBe(r.fieldsTotal.n);
    expect(r.disagreements).toEqual([]);
  });

  it("lists a design disagreement", () => {
    const rows = [answered(cases[0] as never, { recommended_design: "workflow_with_llm_step" }), perfect[1] ?? {}, perfect[2] ?? {}];
    const r = compare("labeller", labelled(rows), "cases", reference);
    expect(r.design).toMatchObject({ n: 3, agree: 2 });
    expect(r.disagreements).toEqual([
      { caseId: "c01-toy-one", item: "design", a: "workflow_with_llm_step", b: "workflow", kind: "design" },
    ]);
  });

  it("separates 'different value' from 'one side said unknown'", () => {
    const rows = [
      answered(cases[0] as never, { judgment: "bounded", writes: "unknown" }), // different value; labeller unknown
      answered(cases[1] as never, { sensitiveData: "personal" }), // reference unknown, labeller filled
      perfect[2] ?? {},
    ];
    const r = compare("labeller", labelled(rows), "cases", reference);
    const kinds = Object.fromEntries(r.disagreements.map((d) => [`${d.caseId}/${d.item}`, d.kind]));
    expect(kinds).toEqual({
      "c01-toy-one/judgment": "different_value",
      "c01-toy-one/writes": "a_unknown",
      "c02-toy-two/sensitiveData": "b_unknown",
    });
    const judgment = r.fields.find((f) => f.field === "judgment");
    expect(judgment).toMatchObject({ n: 3, agree: 2, differentValue: 1, aUnknown: 0, bUnknown: 0 });
    expect(r.fields.find((f) => f.field === "writes")).toMatchObject({ aUnknown: 1 });
    expect(r.fields.find((f) => f.field === "sensitiveData")).toMatchObject({ bUnknown: 1 });
  });

  it("swapping the two sources swaps who said unknown", () => {
    const rows = [answered(cases[0] as never, { writes: "unknown" }), perfect[1] ?? {}, perfect[2] ?? {}];
    const ab = compare("a", labelled(rows), "b", reference);
    const ba = compare("b", reference, "a", labelled(rows));
    expect(ab.fields.find((f) => f.field === "writes")).toMatchObject({ aUnknown: 1, bUnknown: 0 });
    expect(ba.fields.find((f) => f.field === "writes")).toMatchObject({ aUnknown: 0, bUnknown: 1 });
    expect(ab.design.kappa).toBe(ba.design.kappa);
  });

  it("compares volume by band, not by exact number", () => {
    const rows = [answered(cases[0] as never, { volumePerDay: "50" }), answered(cases[1] as never, { volumePerDay: "100" }), perfect[2] ?? {}];
    const r = compare("labeller", labelled(rows), "cases", reference);
    expect(r.disagreements.map((d) => [d.caseId, d.item])).toEqual([["c02-toy-two", "volumePerDay"]]); // 100 vs 300 crosses 200
    expect(r.disagreements[0]).toMatchObject({ a: "100", b: "300", kind: "different_value" });
  });

  it("scores questions: exact match and overlap for cases where both ask", () => {
    const partial = answered(cases[2] as never, { needed_questions: "judgment inputSource" });
    const r = compare("labeller", labelled([perfect[0] ?? {}, perfect[1] ?? {}, partial]), "cases", reference);
    expect(r.questions).toMatchObject({ n: 1, exact: 0 });
    expect(r.questions.meanOverlap).toBeCloseTo(1 / 3, 10); // {judgment} out of {judgment, writes, inputSource}
    expect(r.disagreements).toEqual([
      { caseId: "c03-toy-three", item: "needed_questions", a: "inputSource judgment", b: "judgment writes", kind: "questions" },
    ]);
  });

  it("does not compare questions when only one side asks", () => {
    const asks = answered(cases[0] as never, { recommended_design: "need_more_information", needed_questions: "judgment" });
    const r = compare("labeller", labelled([asks, perfect[1] ?? {}, perfect[2] ?? {}]), "cases", reference);
    expect(r.questions.n).toBe(1); // only c03, where both ask
    expect(r.disagreements.find((d) => d.item === "design")).toMatchObject({ a: "needs_info", b: "workflow" });
  });

  it("leaves empty and invalid cells out of the denominators", () => {
    const rows = [answered(cases[0] as never, { judgment: "", writes: "banana", recommended_design: "" }), perfect[1] ?? {}, perfect[2] ?? {}];
    const r = compare("labeller", labelled(rows), "cases", reference);
    expect(r.design.n).toBe(2);
    expect(r.fields.find((f) => f.field === "judgment")?.n).toBe(2);
    expect(r.fields.find((f) => f.field === "writes")?.n).toBe(2);
    expect(r.disagreements).toEqual([]);
  });

  it("reports cases found on only one side", () => {
    const rows = [perfect[0] ?? {}, answered(mkCase("c09-toy-extra", "workflow"))];
    const r = compare("labeller", labelled(rows), "cases", reference);
    expect(r.shared).toBe(1);
    expect(r.onlyA).toEqual(["c09-toy-extra"]);
    expect(r.onlyB).toEqual(["c02-toy-two", "c03-toy-three"]);
  });

  it("warns when the description was changed, ignoring spacing", () => {
    const spaced = answered(cases[0] as never, { description: `  ${cases[0]?.description.replace(/ /g, "  ")}\n` });
    const edited = answered(cases[1] as never, { description: "A different description of the task." });
    const r = compare("labeller", labelled([spaced, edited, perfect[2] ?? {}]), "cases", reference);
    expect(r.descriptionMismatch).toEqual(["c02-toy-two"]);
  });

  it("compares two labellers with each other", () => {
    const one = labelled(perfect);
    const two = labelled([perfect[0] ?? {}, answered(cases[1] as never, { recommended_design: "multi_agent", judgment: "bounded" }), perfect[2] ?? {}]);
    const r = compare("labeller1", one, "labeller2", two);
    expect(r.design).toMatchObject({ n: 3, agree: 2 });
    // Observed agreement 2/3. Chance agreement: workflow 1/3*1/3 + needs_info 1/3*1/3 = 2/9.
    // kappa = (2/3 - 2/9) / (1 - 2/9) = 4/7.
    expect(r.design.kappa).toBeCloseTo(4 / 7, 10);
    expect(r.disagreements.map((d) => d.item).sort()).toEqual(["design", "judgment"]);
  });

  it("handles two sources with no case in common", () => {
    const r = compare("a", labelled([perfect[0] ?? {}]), "b", [fromCase(mkCase("c08-toy-other", "workflow"))]);
    expect(r.shared).toBe(0);
    expect(r.design).toMatchObject({ n: 0, agree: 0, kappa: null });
    expect(formatComparison(r)).toContain("Design agreement: n/a");
  });
});

describe("reports", () => {
  it("formatComparison prints the agreement, the per-field table and each disagreement", () => {
    const c = mkCase("c01-toy-one", "workflow", { judgment: "none" });
    const rows = parseLabelCsv(csvOf([answered(c, { judgment: "bounded" })])).rows;
    const text = formatComparison(compare("labeller", rows, "cases", [fromCase(c)]));
    expect(text).toContain("== labeller  vs  cases ==");
    expect(text).toContain("Design agreement: 100% (1/1)");
    expect(text).toContain("judgment");
    expect(text).toContain('c01-toy-one  judgment: labeller="bounded"  cases="none"  [different_value]');
  });

  it("formatProblems lists empty cells, invalid values and repeated ids; says nothing else when clean", () => {
    const c = mkCase("c01-toy-one", "workflow");
    const clean = parseLabelCsv(csvOf([answered(c)]));
    expect(formatProblems("labeller", clean.rows.length, clean.problems)).toBe("labeller: 1 cases read.");
    const messy = parseLabelCsv(csvOf([answered(c, { writes: "", judgment: "maybe" }), answered(c)]));
    const text = formatProblems("labeller", messy.rows.length, messy.problems);
    expect(text).toMatch(/1 empty cells \(not scored\): c01-toy-one\/writes/);
    expect(text).toMatch(/1 invalid values \(not scored\): c01-toy-one\/judgment="maybe"/);
    expect(text).toMatch(/1 repeated case_id/);
  });

  it("an all-unknown labeller agrees with an all-unknown reference on every field", () => {
    const c = mkCase("c01-toy-one", "needs_info", ALL_UNKNOWN, { expectedQuestions: ["judgment"] });
    const rows = parseLabelCsv(csvOf([answered(c)])).rows as Labelled[];
    const r = compare("labeller", rows, "cases", [fromCase(c)]);
    expect(r.fieldsTotal).toEqual({ n: 9, agree: 9 });
  });
});
