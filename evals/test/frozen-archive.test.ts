import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  RECORDS,
  SUPERSEDED,
  V020_FROZEN,
  V020_RESULTS,
  archiveProblems,
  liveProblems,
  readRepo,
  type Read,
} from "../src/frozen-archive.ts";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
/** The repo with some files replaced (a string) or removed (undefined), in memory only. */
const withFiles = (over: Record<string, string | undefined>): Read => (p) => (p in over ? over[p] : readRepo(p));
const text = (p: string) => String(readRepo(p));

describe("older freeze files stay verifiable", () => {
  it("every recorded hash matches the live file or a stored copy, and no freeze file was edited", () => {
    expect(archiveProblems()).toEqual([]);
  });

  it("pins every freeze file in the repo except the v0.2 one", () => {
    const found = readdirSync(new URL("../", import.meta.url), { recursive: true, encoding: "utf8" })
      .filter((f) => !f.includes("node_modules") && /(^|\/)frozen[^/]*\.json$/.test(f))
      .map((f) => `evals/${f}`);
    expect(found.filter((f) => f !== V020_FROZEN).sort()).toEqual(Object.keys(RECORDS).sort());
  });

  it("lets exactly five files differ from their record", () => {
    expect(Object.keys(SUPERSEDED).sort()).toEqual([
      "packages/core/src/engine.ts",
      "packages/core/src/questions.ts",
      "packages/core/src/rules.ts",
      "packages/core/src/schema.ts",
      "packages/mcp/src/server.ts",
    ]);
  });
});

describe("the archive check itself fails when it should", () => {
  const copy = "packages/core/test/fixtures/v0.1/rules.ts";

  it("one changed byte in a stored copy", () => {
    expect(archiveProblems(withFiles({ [copy]: `${text(copy)} ` })).join("\n")).toMatch(/evals\/holdout\/frozen\.json: no stored copy of packages\/core\/src\/rules\.ts/);
  });

  it("a missing stored copy, even while the live file still matches", () => {
    expect(archiveProblems(withFiles({ "evals/frozen-archive/server.ts.txt": undefined })).join("\n")).toMatch(/no stored copy of packages\/mcp\/src\/server\.ts/);
  });

  it("a file and its recorded hash changed together", () => {
    const path = "evals/src/baseline-prompt.ts";
    const record = "evals/holdout/frozen.json";
    const edited = `${text(path)}\n// edited`;
    const json = JSON.parse(text(record)) as { files: Record<string, string> };
    json.files[path] = sha(edited);
    expect(archiveProblems(withFiles({ [path]: edited, [record]: JSON.stringify(json, null, 2) + "\n" }))).toEqual([`${record}: the freeze file itself was edited`]);
  });

  it("a change to a listed file that is not one of the five", () => {
    for (const path of ["evals/src/llm.ts", "evals/src/e2e-prompt.ts", "evals/labelling/INSTRUCTIONS.md", "packages/core/src/index.ts"]) {
      expect(archiveProblems(withFiles({ [path]: `${text(path)} ` })).join("\n"), path).toContain(`${path} changed and is not allowed to`);
    }
  });

  it("a removed freeze file", () => {
    expect(archiveProblems(withFiles({ "evals/guardrails-run/frozen.json": undefined }))).toEqual(["evals/guardrails-run/frozen.json: missing"]);
  });
});

describe("the guard on live files", () => {
  it("holds now: live files match frozen-v0.2.json, or there is no freeze and no result yet", () => {
    expect(liveProblems()).toEqual([]);
  });

  const files = Object.fromEntries(Object.keys(SUPERSEDED).map((p) => [p, sha(text(p))]));
  const frozen = JSON.stringify({ files });

  it("passes when every live file matches the freeze", () => {
    expect(liveProblems(withFiles({ [V020_FROZEN]: frozen }))).toEqual([]);
  });

  it("fails when a live file changed after the freeze", () => {
    const p = "packages/core/src/rules.ts";
    expect(liveProblems(withFiles({ [V020_FROZEN]: frozen, [p]: `${text(p)} ` }))).toEqual([`${p} changed after the v0.2 freeze`]);
  });

  it("fails when the freeze leaves out one of the five files", () => {
    const rest = Object.fromEntries(Object.entries(files).filter(([p]) => p !== "packages/mcp/src/server.ts"));
    expect(liveProblems(withFiles({ [V020_FROZEN]: JSON.stringify({ files: rest }) }))).toEqual([`${V020_FROZEN} does not list packages/mcp/src/server.ts`]);
  });

  it("fails when any result exists without a freeze", () => {
    for (const r of V020_RESULTS) expect(liveProblems(withFiles({ [V020_FROZEN]: undefined, [r]: "{}" }))).toContain(`${r} exists, but ${V020_FROZEN} does not`);
  });
});
