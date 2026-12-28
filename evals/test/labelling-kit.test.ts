import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { core010 } from "../src/core-v010.ts";
import { parseCsv } from "../src/csv.ts";
import { REQUIRED_COLUMNS, parseLabelCsv } from "../src/labels.ts";
import { TEMPLATE_COLUMNS, blindedCsv, instructionsText, labellerGuidance, templateCsv } from "../src/labelling-kit.ts";
import { HOLDOUT_URL, holdoutDescription, loadHoldout } from "../src/holdout.ts";
import { mkCase } from "./helpers.ts";

// This kit is the frozen v0.1 one, so it is compared with the core that npm 0.1.0 had.
const { APPROACHES, APPROACH_DEFINITIONS, QUESTIONNAIRE, RISK_FIELD_INSTRUCTION } = core010;

const read = (name: string) => readFileSync(fileURLToPath(new URL(`../labelling/${name}`, import.meta.url)), "utf8");

describe("committed kit files", () => {
  it("INSTRUCTIONS.md and template.csv are exactly what the generator writes now (run `pnpm --filter @agent-fit/evals labels:kit` if this fails)", () => {
    expect(read("INSTRUCTIONS.md")).toBe(instructionsText());
    expect(read("template.csv")).toBe(templateCsv());
  });
});

describe("template", () => {
  it("has the agreed columns in order: id, description, design, questions, one per questionnaire field, notes", () => {
    expect(TEMPLATE_COLUMNS).toEqual([
      "case_id",
      "description",
      "recommended_design",
      "needed_questions",
      "stepsKnownInAdvance",
      "judgment",
      "nextStepDependsOnResults",
      "separableSubtasks",
      "writes",
      "sensitiveData",
      "inputSource",
      "outputCheckable",
      "volumePerDay",
      "notes",
    ]);
    expect(TEMPLATE_COLUMNS.slice(4, 13)).toEqual(QUESTIONNAIRE.map((g) => g.field));
  });

  it("is a header row only, with no cases and no answers", () => {
    expect(parseCsv(templateCsv())).toEqual([[...TEMPLATE_COLUMNS]]);
  });

  it("has every column the scorer requires, and the scorer accepts it as an empty file", () => {
    for (const c of REQUIRED_COLUMNS) expect(TEMPLATE_COLUMNS).toContain(c);
    expect(parseLabelCsv(templateCsv())).toEqual({ rows: [], problems: [] });
  });
});

describe("instructions", () => {
  const text = instructionsText();

  it("contain the four design definitions exactly as core words them", () => {
    for (const a of APPROACHES) expect(text).toContain(`| \`${a}\` | ${APPROACH_DEFINITIONS[a]} |`);
  });

  it("contain every questionnaire question and every option", () => {
    for (const g of QUESTIONNAIRE) {
      expect(text, g.field).toContain(g.question);
      expect(text, g.field).toContain(`\`${g.field}\``);
      if (g.field !== "volumePerDay") for (const o of g.options) expect(text, `${g.field}/${o}`).toContain(`\`${o}\``);
    }
    expect(text).toContain("`unknown`");
    expect(text).toContain("`need_more_information`");
  });

  it("tell the labeller to write unknown where the description does not say", () => {
    expect(text).toMatch(/only where the description states it/);
    expect(text).toMatch(/write `unknown`/);
  });

  it("do not describe the tool, its rules, its output or any expected answer", () => {
    const forbidden: [RegExp, string][] = [
      [/guardrail/i, "guardrail"],
      [/approval/i, "approval"],
      [/provisional/i, "provisional"],
      [/strict/i, "strictest or stricter"],
      [/agent-fit/i, "the project name"],
      [/recommend_approach|get_questions|needs_info|openQuestions/, "a tool name or internal value"],
      [/hold-?out|baseline|unreviewed|\bexpected\b|\bscor/i, "evaluation vocabulary"],
      [/\btool\b/i, "the word tool"],
      [/\b(?:[ACG]\d{1,2}[ab]?|INFO-\d)(?:-V)?\b/, "a rule id"],
    ];
    for (const [pattern, name] of forbidden) expect(text, name).not.toMatch(pattern);
  });

  it("ask for independent work", () => {
    expect(text).toMatch(/work alone/);
    expect(text).toMatch(/do not ask an AI assistant/);
  });
});

describe("labellerGuidance", () => {
  it("removes the sentence about how unknown values are treated from every risk field", () => {
    for (const g of QUESTIONNAIRE) {
      const out = labellerGuidance(g);
      expect(out, g.field).not.toContain(RISK_FIELD_INSTRUCTION);
      expect(out, g.field).not.toMatch(/guardrail|approval/i);
    }
    const writes = QUESTIONNAIRE.find((g) => g.field === "writes");
    expect(writes?.guidance).toContain(RISK_FIELD_INSTRUCTION); // so the removal above is doing real work
  });
  it("keeps the rest of the guidance, and ends the volume guidance cleanly", () => {
    const volume = QUESTIONNAIRE.find((g) => g.field === "volumePerDay");
    expect(volume && labellerGuidance(volume)).toBe("A number. An estimate is fine. Leave as unknown if you have no idea.");
    const writes = QUESTIONNAIRE.find((g) => g.field === "writes");
    expect(writes && labellerGuidance(writes)).toMatch(/irreversible: it cannot be undone \(sent email, payment, deletion, a public post\)\.$/);
  });
});

describe("blinded rows", () => {
  const secret = mkCase("c01-toy-one", "multi_agent", { judgment: "open_ended", writes: "irreversible" }, { justification: "SECRET-JUSTIFICATION text", tags: ["secret-tag"], expectedQuestions: ["secret_field"] });

  it("hold only the id and the description", () => {
    const text = blindedCsv([secret, mkCase("c02-toy-two", "workflow")]);
    const rows = parseCsv(text);
    expect(rows[0]).toEqual([...TEMPLATE_COLUMNS]);
    expect(rows).toHaveLength(3);
    expect(rows[1]?.slice(0, 2)).toEqual([secret.id, secret.description]);
    expect(rows[1]?.slice(2).every((cell) => cell === "")).toBe(true);
    for (const leak of ["SECRET-JUSTIFICATION", "secret-tag", "secret_field", "multi_agent", "irreversible", "open_ended", "unreviewed", "test fixture"]) {
      expect(text, leak).not.toContain(leak);
    }
  });

  it("read back through the scorer as unanswered, never as invalid", () => {
    const { rows, problems } = parseLabelCsv(blindedCsv([secret]));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.design).toBeNull();
    expect(problems.every((p) => p.kind === "missing")).toBe(true);
    expect(problems).toHaveLength(10);
  });

  it("are written by the command line with --cases and --out, and never into the committed kit files", () => {
    const dir = mkdtempSync(join(tmpdir(), "kit-"));
    try {
      writeFileSync(join(dir, "cases.json"), JSON.stringify([secret]));
      const script = fileURLToPath(new URL("../src/labelling-kit.ts", import.meta.url));
      const r = spawnSync(process.execPath, [script, "--cases", join(dir, "cases.json"), "--out", join(dir, "blind.csv")], { encoding: "utf8" });
      expect(r.status).toBe(0);
      expect(r.stdout).toContain("1 blinded rows (case_id and description only)");
      expect(parseCsv(readFileSync(join(dir, "blind.csv"), "utf8"))[1]?.slice(0, 2)).toEqual([secret.id, secret.description]);
      const half = spawnSync(process.execPath, [script, "--cases", join(dir, "cases.json")], { encoding: "utf8" });
      expect(half.status).toBe(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    expect(read("template.csv")).toBe(templateCsv());
  });
});

describe("holdout rows", () => {
  const rows = loadHoldout().map((c) => ({ id: c.id, description: holdoutDescription(c) }));

  it("hold only the id and a description made of the link and the excerpt", () => {
    const text = blindedCsv(rows);
    const parsed = parseCsv(text);
    expect(parsed[0]).toEqual([...TEMPLATE_COLUMNS]);
    expect(parsed).toHaveLength(11);
    for (const [i, c] of loadHoldout().entries()) {
      const row = parsed[i + 1] ?? [];
      expect(row[0]).toBe(c.id);
      expect(row[1]).toContain(`Post: ${c.source_url}`);
      expect(row[1]).toContain(`Excerpt: ${c.excerpt}`);
      expect(row[1]?.includes("trust the live post over the excerpt") ?? false).toBe(false);
      expect(row[1]?.includes("Trust the live post over the excerpt.")).toBe(c.paraphrased);
      expect(row.slice(2).every((cell) => cell === "")).toBe(true);
    }
    for (const leak of ["pending", "label_source", "source_date", "date_confirmed", "n8n community forum"]) expect(text, leak).not.toContain(leak);
  });

  it("are written by the command line with --holdout and --out", () => {
    const dir = mkdtempSync(join(tmpdir(), "kit-holdout-"));
    try {
      const script = fileURLToPath(new URL("../src/labelling-kit.ts", import.meta.url));
      const r = spawnSync(process.execPath, [script, "--holdout", fileURLToPath(HOLDOUT_URL), "--out", join(dir, "blind.csv")], { encoding: "utf8" });
      expect(r.status).toBe(0);
      expect(readFileSync(join(dir, "blind.csv"), "utf8")).toBe(blindedCsv(rows));
      const both = spawnSync(process.execPath, [script, "--holdout", "x", "--cases", "y", "--out", join(dir, "b.csv")], { encoding: "utf8" });
      expect(both.status).toBe(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("the committed holdout template is exactly what the generator writes now", () => {
    expect(readFileSync(fileURLToPath(new URL("../holdout/template.csv", import.meta.url)), "utf8")).toBe(blindedCsv(rows));
  });

  it("the instructions tell the labeller to open the link, read only the original post and ignore replies", () => {
    const text = instructionsText();
    expect(text).toMatch(/Open the link and read the original post/);
    expect(text).toMatch(/Ignore every reply/);
    expect(text).toMatch(/trust the live post over the excerpt/);
  });
});
