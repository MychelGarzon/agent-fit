import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseCsv } from "../src/csv.ts";
import { TEMPLATE_COLUMNS, blindedCsv } from "../src/labelling-kit.ts";
import { REAL_PRESENT, REAL_URL, loadReal, realTitle } from "../src/real.ts";

const realDir = fileURLToPath(new URL("../real/", import.meta.url));
const BLOCKLIST = "blocklist.local.txt";
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

describe.skipIf(!REAL_PRESENT)(realTitle("real-task file"), () => {
  const cases = REAL_PRESENT ? loadReal() : [];

  it("has 5 unique ids r01 to r05 and every row label_source pending", () => {
    expect(cases.map((c) => c.id)).toEqual(["r01", "r02", "r03", "r04", "r05"]);
    expect(new Set(cases.map((c) => c.id)).size).toBe(5);
    for (const c of cases) expect(c.label_source, c.id).toBe("pending");
  });

  it("has no text over 600 characters, and no source that names a client or project", () => {
    for (const c of cases) {
      expect(c.text.length, c.id).toBeLessThanOrEqual(600);
      expect(c.source, c.id).toBe("owner client work (anonymized)");
    }
    expect(Object.keys(JSON.parse(readFileSync(REAL_URL, "utf8")) as object).sort()).toEqual(["cases", "note"]);
  });

  it("has only the expected files under evals/real", () => {
    expect(readdirSync(realDir).filter((f) => f !== BLOCKLIST).sort()).toEqual(["cases.json", "template.csv"]);
  });

  it("has none of the names in the local blocklist in any file under evals/real (skipped when there is no blocklist)", () => {
    const path = join(realDir, BLOCKLIST);
    if (!existsSync(path)) {
      console.log(`Skipped: no ${BLOCKLIST} in evals/real, so the blocked-names check did not run.`);
      return;
    }
    const names = readFileSync(path, "utf8").split(/\r?\n/).map((n) => n.trim()).filter(Boolean);
    expect(names.length).toBeGreaterThan(0);
    for (const f of readdirSync(realDir).filter((f) => f !== BLOCKLIST)) {
      const text = readFileSync(join(realDir, f), "utf8");
      for (const name of names) expect(text, `${f} contains a blocked name`).not.toMatch(new RegExp(`\\b${escapeRegExp(name)}\\b`, "i"));
    }
  });

  it("keeps the blocklist git-ignored and untracked", () => {
    const repo = fileURLToPath(new URL("../..", import.meta.url));
    const rel = "evals/real/blocklist.local.txt";
    expect(spawnSync("git", ["check-ignore", "-q", rel], { cwd: repo }).status, "git check-ignore").toBe(0);
    expect(execFileSync("git", ["ls-files", rel], { cwd: repo, encoding: "utf8" }).trim()).toBe("");
  });
});

describe.skipIf(!REAL_PRESENT)(realTitle("real-task template"), () => {
  const rows = (REAL_PRESENT ? loadReal() : []).map((c) => ({ id: c.id, description: c.text }));

  it("holds only the id and the text, in the same columns as the other templates", () => {
    const parsed = parseCsv(blindedCsv(rows));
    expect(parsed[0]).toEqual([...TEMPLATE_COLUMNS]);
    expect(parsed).toHaveLength(6);
    for (const [i, c] of loadReal().entries()) {
      expect(parsed[i + 1]?.slice(0, 2)).toEqual([c.id, c.text]);
      expect(parsed[i + 1]?.slice(2).every((cell) => cell === "")).toBe(true);
    }
    for (const leak of ["pending", "label_source", "owner client work", "anonymized"]) expect(blindedCsv(rows), leak).not.toContain(leak);
  });

  it("the committed template is exactly what the generator writes now", () => {
    expect(readFileSync(join(realDir, "template.csv"), "utf8")).toBe(blindedCsv(rows));
  });

  it("is written by the command line with --real and --out", () => {
    const dir = mkdtempSync(join(tmpdir(), "kit-real-"));
    try {
      const script = fileURLToPath(new URL("../src/labelling-kit.ts", import.meta.url));
      const r = spawnSync(process.execPath, [script, "--real", join(realDir, "cases.json"), "--out", join(dir, "b.csv")], { encoding: "utf8" });
      expect(r.status).toBe(0);
      expect(readFileSync(join(dir, "b.csv"), "utf8")).toBe(blindedCsv(rows));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
