import { describe, expect, it } from "vitest";
import { GUARDRAIL_RULES, recommend, type Decided, type Recommendation, type TaskProfileInput } from "../src/index.js";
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

/**
 * G18 (issue #6) was added after 0.1.0. It fires on untrusted input with sensitive data, so it can touch a
 * profile only when inputSource is not "trusted" and sensitiveData is not "none". Every other profile must
 * stay byte-identical. On the rest, the approach and the approvals must not change, and each list must be the
 * 0.1.0 list with only G18's lines added, each exactly once. Reasons, open questions and notChecked may differ there,
 * because G18 can make an unknown inputSource or sensitiveData matter where no rule depended on it before.
 */
const G18 = GUARDRAIL_RULES.find((r) => r.id === "G18");
const G18_LINES = new Set(Object.values(G18?.adds ?? {}).flat());
const LIST_KEYS = ["guardrails", "humanApproval", "failurePaths", "metrics"] as const;
const g18CanTouch = (p: Profile) => p.inputSource !== "trusted" && p.sensitiveData !== "none";

/** Empty when the result matches 0.1.0 apart from G18, otherwise what differs. */
function g18OnlyDiff(after: Recommendation, beforeJson: string): string {
  const old = JSON.parse(beforeJson) as Recommendation;
  if (after.approach !== old.approach) return "approach changed";
  if (after.approach === "needs_info" || old.approach === "needs_info") return JSON.stringify(after) === beforeJson ? "" : "needs_info changed";
  for (const k of LIST_KEYS) {
    const kept = after[k].filter((x) => !G18_LINES.has(x));
    if (JSON.stringify(kept) !== JSON.stringify(old[k])) return `${k} changed apart from G18`;
    for (const line of G18_LINES) if (after[k].filter((x) => x === line).length > 1) return `${k} repeats a G18 line`;
  }
  return "";
}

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

  it("without the new field: as with an explicit no, plus three added entries on every workflow_with_llm_step result", () => {
    const seen: Record<string, number> = {};
    for (const p of GRID) {
      const r = now(p);
      seen[r.approach] = (seen[r.approach] ?? 0) + 1;
      const comparable = r.approach === "workflow_with_llm_step" ? withoutLoopNote(r) : r;
      if (g18CanTouch(p)) {
        const diff = g18OnlyDiff(comparable, before(p));
        if (diff) expect.fail(`${diff} for ${JSON.stringify(p)}`);
      } else if (JSON.stringify(comparable) !== before(p)) expect.fail(`output changed for ${JSON.stringify(p)}`);
    }
    expect(seen).toEqual({ needs_info: 53_280, workflow: 34_560, workflow_with_llm_step: 46_080, single_agent: 2_880, multi_agent: 1_440 });
  }, 600_000);

  it("with an explicit no: byte-identical wherever G18 cannot fire, and only G18's lines added elsewhere", () => {
    let identical = 0;
    let g18 = 0;
    for (const p of GRID) {
      const r = now({ ...p, toolLoopInOneStep: "no" });
      if (g18CanTouch(p)) {
        const diff = g18OnlyDiff(r, before(p));
        if (diff) expect.fail(`${diff} for ${JSON.stringify(p)}`);
        if (r.approach !== "needs_info" && r.reasons.some((x) => x.id === "G18")) g18++;
      } else {
        if (JSON.stringify(r) !== before(p)) expect.fail(`output changed for ${JSON.stringify(p)}`);
        identical++;
      }
    }
    // inputSource trusted (1 of 3 values) or sensitiveData none (1 of 5 values): 138,240 * (1 - 2/3 * 4/5).
    expect(identical).toBe(64_512);
    expect(g18).toBeGreaterThan(0);
  }, 600_000);

  it("with an explicit unknown: the same as leaving the field out", () => {
    for (const p of GRID) {
      if (JSON.stringify(now({ ...p, toolLoopInOneStep: UNKNOWN })) !== JSON.stringify(now(p))) expect.fail(`differs for ${JSON.stringify(p)}`);
    }
  }, 600_000);
});
