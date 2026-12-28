import { describe, expect, it } from "vitest";
import { recommend, type Decided, type TaskProfileInput } from "../src/index.js";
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

const now = (p: Profile) => recommend(p as TaskProfileInput);
const before = (p: Profile) => JSON.stringify(recommend010(p as never));

/** Takes out the three entries an unknown toolLoopInOneStep adds, and checks that each is there exactly once. */
function withoutLoopNote(r: Decided): Decided {
  const reasons = r.reasons.filter((x) => x.id !== "INFO-7");
  const assumptions = r.assumptions.filter((x) => x !== "No step needs a tool loop.");
  const openQuestions = r.openQuestions.filter((q) => q.field !== "toolLoopInOneStep");
  if (r.reasons.length - reasons.length !== 1 || r.assumptions.length - assumptions.length !== 1 || r.openQuestions.length - openQuestions.length !== 1) {
    throw new Error("expected exactly one added reason, assumption and open question");
  }
  return { ...r, reasons, assumptions, openQuestions };
}

describe("compared with npm 0.1.0", () => {
  it("covers all 138,240 v0.1 profiles", () => expect(GRID).toHaveLength(138_240));

  it("without the new field: byte-identical, except three added entries on every workflow_with_llm_step result", () => {
    const seen: Record<string, number> = {};
    for (const p of GRID) {
      const r = now(p);
      seen[r.approach] = (seen[r.approach] ?? 0) + 1;
      const comparable = r.approach === "workflow_with_llm_step" ? withoutLoopNote(r) : r;
      if (JSON.stringify(comparable) !== before(p)) expect.fail(`output changed for ${JSON.stringify(p)}`);
    }
    expect(seen).toEqual({ needs_info: 53_280, workflow: 34_560, workflow_with_llm_step: 46_080, single_agent: 2_880, multi_agent: 1_440 });
  }, 600_000);

  it("with an explicit no: byte-identical for every profile", () => {
    for (const p of GRID) {
      if (JSON.stringify(now({ ...p, toolLoopInOneStep: "no" })) !== before(p)) expect.fail(`output changed for ${JSON.stringify(p)}`);
    }
  }, 600_000);

  it("with an explicit unknown: the same as leaving the field out", () => {
    for (const p of GRID) {
      if (JSON.stringify(now({ ...p, toolLoopInOneStep: UNKNOWN })) !== JSON.stringify(now(p))) expect.fail(`differs for ${JSON.stringify(p)}`);
    }
  }, 600_000);
});
