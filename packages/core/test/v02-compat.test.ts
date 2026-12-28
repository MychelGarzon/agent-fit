import { describe, expect, it } from "vitest";
import { UNKNOWN, recommend, type TaskProfile } from "../src/index.js";
// Frozen copy of packages/core/src from git tag v0.1 (see fixtures/v0.1/README.md). Its field list is used, so later fields do not grow the grid.
import { FIELD_VALUES, recommend as recommendV01 } from "./fixtures/v0.1/index.js";

/** Every combination of the given fields, each over the given values. */
function grid(fields: Record<string, readonly (string | number)[]>): Record<string, string | number>[] {
  return Object.entries(fields).reduce<Record<string, string | number>[]>(
    (acc, [field, values]) => acc.flatMap((p) => values.map((v) => ({ ...p, [field]: v }))),
    [{}],
  );
}

/** All 8 enum fields with "unknown" added, plus volumePerDay at unknown, below and above the threshold (200). */
const FULL_GRID = grid({
  ...Object.fromEntries(Object.entries(FIELD_VALUES).map(([f, v]) => [f, [...v, UNKNOWN]])),
  volumePerDay: [UNKNOWN, 10, 1000],
});
const EXPECTED_PROFILES = 4 * 4 * 3 * 4 * 4 * 5 * 3 * 4 * 3; // 138,240

const LIST_KEYS = ["guardrails", "humanApproval", "failurePaths", "metrics"] as const;

describe("v0.2 rules only add text to v0.1", () => {
  it(`gives the same approach and the same needs_info result as v0.1 for every profile (${EXPECTED_PROFILES.toLocaleString("en")} profiles)`, () => {
    expect(FULL_GRID).toHaveLength(EXPECTED_PROFILES);
    let checked = 0;
    let needsInfo = 0;
    let decided = 0;
    for (const p of FULL_GRID) {
      const before = recommendV01(p as TaskProfile);
      const after = recommend(p as TaskProfile);
      if (after.approach !== before.approach) expect.fail(`approach changed for ${JSON.stringify(p)}`);
      if (before.approach === "needs_info" || after.approach === "needs_info") {
        needsInfo++;
        expect(after).toEqual(before);
      } else {
        decided++;
        // Rules only add: every v0.1 line is still there, and the approval list is untouched.
        for (const k of LIST_KEYS) {
          const missing: string[] = before[k].filter((x: string) => !after[k].includes(x));
          if (missing.length) expect.fail(`${k} lost lines for ${JSON.stringify(p)}: ${missing.join(" | ")}`);
        }
        expect(after.humanApproval).toEqual(before.humanApproval);
      }
      checked++;
    }
    expect(checked).toBe(EXPECTED_PROFILES);
    expect(needsInfo + decided).toBe(EXPECTED_PROFILES);
    expect(needsInfo).toBeGreaterThan(0);
    expect(decided).toBeGreaterThan(0);
  }, 600_000);
});
