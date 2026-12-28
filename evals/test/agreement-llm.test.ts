import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseCsv } from "../src/csv.ts";
import { agreementReport, contestedCases } from "../src/agreement-llm.ts";
import { REAL_PRESENT, realTitle } from "../src/real.ts";
import { compare, type Labelled } from "../src/labels.ts";

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), "utf8");
const row = (id: string, design: Labelled["design"], over: Partial<Labelled["fields"]> = {}): Labelled => ({
  id,
  description: "d",
  design,
  questions: [],
  fields: { stepsKnownInAdvance: "yes", judgment: "none", nextStepDependsOnResults: "no", toolLoopInOneStep: null, separableSubtasks: "none", writes: "none", sensitiveData: "none", inputSource: "trusted", outputCheckable: "automatically", volumePerDay: "unknown", ...over },
});

describe("contestedCases", () => {
  it("lists cases where the design differs, including need-more-information against a design", () => {
    const a = [row("h01", "workflow"), row("h02", "needs_info"), row("h03", "single_agent"), row("h04", "needs_info")];
    const b = [row("h01", "workflow"), row("h02", "workflow"), row("h03", "multi_agent"), row("h04", "needs_info")];
    expect(contestedCases(a, b)).toEqual(["h02", "h03"]);
  });
});

describe("agreementReport", () => {
  it("has the contested_cases field, per-field agreement, kappa and a table per differing field", () => {
    const a = [row("h01", "workflow", { writes: "none" }), row("h02", "single_agent")];
    const b = [row("h01", "workflow", { writes: "irreversible" }), row("h02", "workflow")];
    const md = agreementReport(compare("claude", a, "gemini", b), contestedCases(a, b), []);
    expect(md).toMatch(/^contested_cases: \[h02\]$/m);
    expect(md).toMatch(/Cohen's kappa/);
    expect(md).toMatch(/\| writes \| 50% \(1\/2\)/);
    expect(md).toMatch(/### writes\n\n\| case_id \| claude \| gemini \|\n\|---\|---\|---\|\n\| h01 \| none \| irreversible \|/);
    expect(md).toMatch(/### recommended_design/);
  });
});

describe("the committed agreement-llm.md", () => {
  const md = read("../holdout/labels/agreement-llm.md");
  const runs = (s: string, n: number) => {
    const w = s.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
    return Array.from({ length: Math.max(0, w.length - n + 1) }, (_, i) => w.slice(i, i + n).join(" "));
  };

  it("has a contested_cases field", () => {
    expect(md).toMatch(/^contested_cases: \[(?:[hr]\d{2}(?:, )?)*\]$/m);
  });

  it.skipIf(!REAL_PRESENT)(realTitle("holds no post text and no task text: no run of 5 words from any template description or real case"), () => {
    const text = ` ${(md.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []).join(" ")} `;
    const descriptions = ["../holdout/template.csv", "../real/template.csv"].flatMap((f) => parseCsv(read(f)).slice(1).map((r) => r[1] ?? ""));
    for (const d of descriptions) for (const r of runs(d, 5)) expect(text.includes(` ${r} `), r).toBe(false);
  });
});
