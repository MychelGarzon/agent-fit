import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseCsv } from "../src/csv.ts";
import { htmlToText } from "../src/fetch-holdout.ts";
import { loadHoldout } from "../src/holdout.ts";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

describe("holdout guard: full post text is never committed", () => {
  it("no file under evals/holdout/local/ is tracked by git", () => {
    const tracked = execFileSync("git", ["ls-files", "evals/holdout/local"], { cwd: here("../.."), encoding: "utf8" });
    expect(tracked.trim()).toBe("");
  });

  it("every excerpt in cases.json is 300 characters or fewer", () => {
    for (const c of loadHoldout()) expect(c.excerpt.length, c.id).toBeLessThanOrEqual(300);
  });

  it("every excerpt in template.csv is 300 characters or fewer, and the description holds nothing else of the post", () => {
    const rows = parseCsv(readFileSync(here("../holdout/template.csv"), "utf8")).slice(1);
    expect(rows).toHaveLength(10);
    for (const r of rows) {
      const excerpt = /^Excerpt: (.*)$/m.exec(r[1] ?? "")?.[1] ?? "";
      expect(excerpt.length, r[0]).toBeGreaterThan(0);
      expect(excerpt.length, r[0]).toBeLessThanOrEqual(300);
      expect((r[1] ?? "").length, r[0]).toBeLessThan(300 + 200);
    }
  });

  it("hashes.json holds only id, sha256, raw_sha256, fetched_at and chars", () => {
    const hashes = JSON.parse(readFileSync(here("../holdout/hashes.json"), "utf8")) as Record<string, unknown>[];
    expect(hashes.map((h) => h.id)).toEqual(loadHoldout().map((c) => c.id));
    for (const h of hashes) {
      expect(Object.keys(h).sort()).toEqual(["chars", "fetched_at", "id", "raw_sha256", "sha256"]);
      expect(h.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(h.raw_sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});

describe("htmlToText", () => {
  it("keeps line breaks and bullets, drops images and quotes, decodes entities", () => {
    const html = '<p>Hi &amp; hello<br>second line</p><ul><li>one</li><li>two</li></ul><p><img src="x.png"></p><blockquote><p>quoted</p></blockquote><p>end &#39;ok&#39;</p>';
    expect(htmlToText(html)).toBe("Hi & hello\nsecond line\n\n- one\n- two\n\nend 'ok'\n");
  });
});
