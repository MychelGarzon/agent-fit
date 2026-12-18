import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { answered, csvOf, mkCase } from "./helpers.ts";

const SCRIPT = fileURLToPath(new URL("../src/score-labels.ts", import.meta.url));
const cases = [
  mkCase("c01-toy-one", "workflow", { judgment: "none", writes: "none" }),
  mkCase("c02-toy-two", "single_agent", { judgment: "open_ended" }),
  mkCase("c03-toy-three", "needs_info", {}, { expectedQuestions: ["judgment", "writes"] }),
];

let dir: string;
const file = (name: string) => join(dir, name);
const run = (...args: string[]) => {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
  return { code: r.status, out: r.stdout, err: r.stderr };
};

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "score-labels-"));
  writeFileSync(file("cases.json"), JSON.stringify(cases, null, 2));
  writeFileSync(file("perfect.csv"), csvOf(cases.map((c) => answered(c))));
  writeFileSync(
    file("other.csv"),
    csvOf([answered(cases[0] as never), answered(cases[1] as never, { recommended_design: "multi_agent", judgment: "bounded" }), answered(cases[2] as never)]),
  );
  writeFileSync(file("messy.csv"), csvOf([answered(cases[0] as never, { writes: "", judgment: "maybe" }), answered(cases[1] as never), answered(cases[2] as never)]));
  writeFileSync(file("nocolumns.csv"), "case_id,description\nc01-toy-one,x\n");
  writeFileSync(file("unclosed.csv"), 'case_id,description\n"c01-toy-one,x\n');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("score-labels: one labeller against a cases file", () => {
  it("exits 0 and reports full agreement for matching answers", () => {
    const r = run(file("perfect.csv"), "--cases", file("cases.json"));
    expect(r.code).toBe(0);
    expect(r.out).toContain("labeller (perfect.csv): 3 cases read.");
    expect(r.out).toContain("cases (cases.json): 3 cases read.");
    expect(r.out).toContain("== labeller  vs  cases ==");
    expect(r.out).toContain("Design agreement: 100% (3/3)");
    expect(r.out).toContain("Disagreements (0):");
  });

  it("lists disagreements by case and item", () => {
    const r = run(file("other.csv"), "--cases", file("cases.json"));
    expect(r.code).toBe(0);
    expect(r.out).toContain("Design agreement: 67% (2/3)");
    expect(r.out).toContain('c02-toy-two  design: labeller="multi_agent"  cases="single_agent"  [design]');
    expect(r.out).toContain('c02-toy-two  judgment: labeller="bounded"  cases="open_ended"  [different_value]');
  });

  it("reports empty and invalid cells before the scores", () => {
    const r = run(file("messy.csv"), "--cases", file("cases.json"));
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/1 empty cells \(not scored\): c01-toy-one\/writes/);
    expect(r.out).toMatch(/1 invalid values \(not scored\): c01-toy-one\/judgment="maybe"/);
  });

  it("writes the full result as JSON when asked", () => {
    const json = file("result.json");
    const r = run(file("other.csv"), "--cases", file("cases.json"), "--json", json);
    expect(r.code).toBe(0);
    const parsed = JSON.parse(readFileSync(json, "utf8")) as { aName: string; bName: string; design: { agree: number; n: number } }[];
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({ aName: "labeller", bName: "cases", design: { agree: 2, n: 3 } });
  });
});

describe("score-labels: two labellers", () => {
  it("reports agreement between them, with kappa", () => {
    const r = run(file("perfect.csv"), file("other.csv"));
    expect(r.code).toBe(0);
    expect(r.out).toContain("== labeller1  vs  labeller2 ==");
    expect(r.out).toContain("Design agreement: 67% (2/3)");
    expect(r.out).toContain("Cohen's kappa: 0.57");
    expect(r.out).not.toContain("vs  cases");
  });

  it("with --cases also scores each labeller against the cases", () => {
    const r = run(file("perfect.csv"), file("other.csv"), "--cases", file("cases.json"));
    expect(r.code).toBe(0);
    expect(r.out).toContain("== labeller1  vs  cases ==");
    expect(r.out).toContain("== labeller2  vs  cases ==");
    expect(r.out).toContain("== labeller1  vs  labeller2 ==");
  });
});

describe("score-labels: usage and file errors exit 2 with a message", () => {
  it.each([
    ["no arguments", [], /Give one or two labeller files/],
    ["one file without --cases", ["perfect.csv"], /--cases is required/],
    ["three files", ["perfect.csv", "perfect.csv", "perfect.csv"], /one or two labeller files/],
    ["an unknown option", ["perfect.csv", "--nope"], /Unknown option --nope/],
    ["--cases with no value", ["perfect.csv", "--cases"], /--cases needs a file/],
  ])("%s", (_name, args, message) => {
    const r = run(...args.map((a) => (a.endsWith(".csv") ? file(a) : a)));
    expect(r.code).toBe(2);
    expect(r.err).toMatch(message);
    expect(r.err).toContain("Usage:");
  });

  it("a file missing required columns", () => {
    const r = run(file("nocolumns.csv"), "--cases", file("cases.json"));
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/Missing columns: recommended_design/);
  });

  it("a file that cannot be read", () => {
    const r = run(file("does-not-exist.csv"), "--cases", file("cases.json"));
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/does-not-exist\.csv/);
  });

  it("a CSV with an unclosed quote", () => {
    const r = run(file("unclosed.csv"), "--cases", file("cases.json"));
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/never closed/);
  });

  it("a cases file that is not valid", () => {
    writeFileSync(file("badcases.json"), JSON.stringify([{ id: "x" }]));
    const r = run(file("perfect.csv"), "--cases", file("badcases.json"));
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/badcases\.json/);
  });

  it("says so when no case id is shared", () => {
    writeFileSync(file("elsewhere.json"), JSON.stringify([mkCase("c08-toy-other", "workflow")]));
    const r = run(file("perfect.csv"), "--cases", file("elsewhere.json"));
    expect(r.code).toBe(0);
    expect(r.out).toContain("No case_id appears in both sources");
  });
});
