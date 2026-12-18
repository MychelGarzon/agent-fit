import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { HOLDOUT_URL, loadHoldout } from "../src/holdout.ts";
import { REAL_PRESENT, loadReal, realTitle } from "../src/real.ts";
import { TEMPLATE_COLUMNS } from "../src/labelling-kit.ts";
import { csvOf } from "./helpers.ts";

describe("holdout file", () => {
  const cases = loadHoldout();

  it("loads, has 10 unique ids h01 to h10, in order", () => {
    expect(cases).toHaveLength(10);
    expect(new Set(cases.map((c) => c.id)).size).toBe(10);
    expect(cases.map((c) => c.id)).toEqual(Array.from({ length: 10 }, (_, i) => `h${String(i + 1).padStart(2, "0")}`));
  });

  it("has every URL on community.n8n.io", () => {
    for (const c of cases) expect(new URL(c.source_url).hostname, c.id).toBe("community.n8n.io");
  });

  it("has label_source pending on every row, and nothing but the agreed fields", () => {
    for (const c of cases) {
      expect(c.label_source, c.id).toBe("pending");
      expect(Object.keys(c).sort(), c.id).toEqual(["date_confirmed", "excerpt", "id", "label_source", "paraphrased", "source", "source_date", "source_url"]);
    }
    const raw = JSON.parse(readFileSync(HOLDOUT_URL, "utf8")) as Record<string, unknown>;
    expect(Object.keys(raw).sort()).toEqual(["cases", "note"]);
    expect(raw.note).toBe(
      "Read only the original post at the URL, not the replies. Excerpt is only the opening of the post. Posts are from community.n8n.io, category Help me Build my Workflow.",
    );
  });
});

describe("score-labels with --holdout", () => {
  const SCRIPT = fileURLToPath(new URL("../src/score-labels.ts", import.meta.url));
  it.skipIf(!REAL_PRESENT)(realTitle("a file that covers h01 to h10 and r01 to r05 has nothing missing"), () => {
    const dir = mkdtempSync(join(tmpdir(), "score-holdout-all-"));
    try {
      const ids = [...loadHoldout().map((c) => c.id), ...loadReal().map((c) => c.id)];
      expect(ids).toHaveLength(15);
      writeFileSync(join(dir, "a.csv"), csvOf(ids.map((id) => ({ case_id: id })), TEMPLATE_COLUMNS));
      const r = spawnSync(process.execPath, [SCRIPT, join(dir, "a.csv"), "--holdout", fileURLToPath(HOLDOUT_URL)], { encoding: "utf8" });
      expect(r.status).toBe(0);
      expect(r.stdout).toContain("labeller covers 15/15 holdout and real ids.");
      expect(r.stdout).not.toContain("Missing");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(!REAL_PRESENT)(realTitle("reads the holdout ids and reports coverage"), () => {
    const dir = mkdtempSync(join(tmpdir(), "score-holdout-"));
    try {
      const ids = loadHoldout().map((c) => c.id);
      writeFileSync(join(dir, "a.csv"), csvOf(ids.slice(0, 9).map((id) => ({ case_id: id })), TEMPLATE_COLUMNS));
      const r = spawnSync(process.execPath, [SCRIPT, join(dir, "a.csv"), "--holdout", fileURLToPath(HOLDOUT_URL)], { encoding: "utf8" });
      expect(r.status).toBe(0);
      expect(r.stdout).toContain("holdout (cases.json) and real (cases.json): 15 cases read, 0 labelled, 15 pending.");
      expect(r.stdout).toContain("labeller covers 9/15 holdout and real ids. Missing: h10, r01, r02, r03, r04, r05.");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
