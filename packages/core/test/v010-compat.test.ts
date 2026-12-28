import { describe, expect, it } from "vitest";
import { recommend, type TaskProfileInput } from "../src/index.js";
// Frozen copy of the core source that npm 0.1.0 was built from (see fixtures/v0.1.0-npm/README.md).
import { FIELD_VALUES as FIELDS_010, UNKNOWN, recommend as recommend010 } from "./fixtures/v0.1.0-npm/index.js";

/**
 * Compares the current rules with npm 0.1.0 over every v0.1 profile: all 8 enum fields with "unknown"
 * added, and volumePerDay at unknown, below and above the review threshold (200).
 * Run it alone from the repo root with `pnpm test:compat`.
 */
type Profile = Record<string, string | number>;
const GRID = Object.entries({
  ...Object.fromEntries(Object.entries(FIELDS_010).map(([f, v]) => [f, [...v, UNKNOWN]])),
  volumePerDay: [UNKNOWN, 10, 1000],
}).reduce<Profile[]>((acc, [field, values]) => acc.flatMap((p) => values.map((v) => ({ ...p, [field]: v }))), [{}]);

describe("compared with npm 0.1.0", () => {
  it("gives byte-identical output for all 138,240 v0.1 profiles", () => {
    expect(GRID).toHaveLength(138_240);
    let different = 0;
    for (const p of GRID) {
      if (JSON.stringify(recommend(p as TaskProfileInput)) !== JSON.stringify(recommend010(p as never))) different++;
    }
    expect(different).toBe(0);
  }, 600_000);
});
