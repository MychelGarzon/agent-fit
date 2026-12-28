import {
  APPROACH_DEFAULTS,
  APPROACH_RULES,
  CONFLICT_RULES,
  GUARDRAIL_RULES,
  INFO_RULES,
  VOLUME_BANDS,
  type ApproachRule,
  type Condition,
  type InfoRuleId,
  type Rule,
  type VolumeBand,
} from "./rules.js";
import { guideFor } from "./questions.js";
import {
  DEFAULT_REVIEW_THRESHOLD_PER_DAY,
  FIELD_VALUES,
  STRUCTURAL_FIELDS,
  TaskProfileSchema,
  UNKNOWN,
  type Approach,
  type Decided,
  type EnumField,
  type NeedsInfo,
  type NotChecked,
  type OpenQuestion,
  type ProfileField,
  type Question,
  type Recommendation,
  type RecommendOptions,
  type StructuralField,
  type TaskProfile,
  type TaskProfileInput,
} from "./schema.js";

/** true: matches. false: does not match. undefined: depends on an unknown answer. */
export type Tri = boolean | undefined;

interface EvalContext {
  readonly profile: TaskProfile;
  readonly approach?: Approach;
  readonly volume: VolumeBand | typeof UNKNOWN;
}

function possibleValues(key: string): readonly string[] {
  if (key === "volume") return VOLUME_BANDS;
  return FIELD_VALUES[key as EnumField];
}

function valueOf(key: string, ctx: EvalContext): string {
  if (key === "volume") return ctx.volume;
  if (key === "approach") {
    if (!ctx.approach) throw new Error("approach is not decided yet; approach rules must not read it");
    return ctx.approach;
  }
  return ctx.profile[key as EnumField];
}

/**
 * Three-valued check of a condition. An unknown field matches for sure only if every
 * possible answer is allowed, fails for sure only if none is, and is undecided otherwise.
 */
export function evaluate(condition: Condition, ctx: EvalContext): Tri {
  let result: Tri = true;
  for (const [key, allowed] of Object.entries(condition) as [string, readonly string[]][]) {
    const value = valueOf(key, ctx);
    let keyResult: Tri;
    if (value === UNKNOWN) {
      const options = possibleValues(key);
      const hits = options.filter((o) => allowed.includes(o)).length;
      keyResult = hits === options.length ? true : hits === 0 ? false : undefined;
    } else {
      keyResult = allowed.includes(value);
    }
    if (keyResult === false) return false;
    if (keyResult === undefined) result = undefined;
  }
  return result;
}

/** Every way to fill in the unknown structural fields. */
function completions(profile: TaskProfile): TaskProfile[] {
  let out: TaskProfile[] = [profile];
  for (const field of STRUCTURAL_FIELDS) {
    if (profile[field] !== UNKNOWN) continue;
    out = out.flatMap((p) => FIELD_VALUES[field].map((v) => ({ ...p, [field]: v })));
  }
  return out;
}

/** The approach rule that matches a profile whose structural fields are all known. */
export function approachRuleFor(profile: TaskProfile): ApproachRule {
  const ctx: EvalContext = { profile, volume: UNKNOWN };
  const matches = APPROACH_RULES.filter((r) => evaluate(r.condition, ctx) === true);
  if (matches.length !== 1 || !matches[0]) {
    throw new Error(`Expected exactly one approach rule, got ${matches.map((r) => r.id).join(", ") || "none"}`);
  }
  return matches[0];
}

/** Unknown structural fields whose answer could change the approach. */
function fieldsThatMatter(profile: TaskProfile): StructuralField[] {
  const unknown = STRUCTURAL_FIELDS.filter((f) => profile[f] === UNKNOWN);
  return unknown.filter((field) => {
    // Fill every other unknown field, then see if varying this one changes the approach.
    const others = completions({ ...profile, [field]: FIELD_VALUES[field][0] });
    return others.some((base) => {
      const approaches = new Set(FIELD_VALUES[field].map((v) => approachRuleFor({ ...base, [field]: v }).approach));
      return approaches.size > 1;
    });
  });
}

function volumeBand(profile: TaskProfile, threshold: number): VolumeBand | typeof UNKNOWN {
  if (profile.volumePerDay === UNKNOWN) return UNKNOWN;
  return profile.volumePerDay > threshold ? "above" : "at_or_below";
}

function ruleRef(id: InfoRuleId | Rule) {
  return typeof id === "string" ? { id, text: INFO_RULES[id] } : { id: id.id, text: id.reason };
}

function question(field: ProfileField, why: InfoRuleId): Question {
  const g = guideFor(field);
  return { field, question: g.question, guidance: g.guidance, options: [...g.options], why: INFO_RULES[why] };
}

const unique = (xs: readonly string[]) => [...new Set(xs)];

/** Value assumed for a risk field the caller left unknown: the one that needs the most guardrails. */
export const STRICTEST = {
  writes: "irreversible",
  sensitiveData: "both",
  outputCheckable: "hard_to_check",
  inputSource: "untrusted",
} as const;
export const RISK_FIELDS = Object.keys(STRICTEST) as (keyof typeof STRICTEST)[];
type RiskField = (typeof RISK_FIELDS)[number];
const RISK_INFO: Record<RiskField, InfoRuleId> = {
  writes: "INFO-2",
  sensitiveData: "INFO-2",
  outputCheckable: "INFO-3",
  inputSource: "INFO-5",
};

type ListKey = "guardrails" | "humanApproval" | "failurePaths" | "metrics";
const LIST_KEYS: readonly ListKey[] = ["guardrails", "humanApproval", "failurePaths", "metrics"];

/** Runs every rule for a fixed approach. Unknown structural fields and volume stay three-valued. */
function evaluateAll(profile: TaskProfile, approach: Approach, threshold: number) {
  const ctx: EvalContext = { profile, approach, volume: volumeBand(profile, threshold) };
  const approachResults = APPROACH_RULES.map((r) => ({ rule: r, hit: evaluate(r.condition, ctx) }));
  const firedApproach = approachResults.filter((x) => x.hit === true).map((x) => x.rule);
  const candidates = firedApproach.length
    ? firedApproach
    : approachResults.filter((x) => x.hit === undefined && x.rule.approach === approach).map((x) => x.rule);
  const others = [...CONFLICT_RULES, ...GUARDRAIL_RULES].map((r) => ({ rule: r, hit: evaluate(r.condition, ctx) }));
  const firedOthers = others.filter((x) => x.hit === true).map((x) => x.rule);
  const undecided = [...approachResults, ...others].filter((x) => x.hit === undefined).map((x) => x.rule);

  const replaced = new Set(
    firedOthers.flatMap((r) => (r.kind === "guardrail" && r.replacesApprovalOf ? [r.replacesApprovalOf] : [])),
  );
  const collect = (key: ListKey) =>
    firedOthers.flatMap((r) => (key === "humanApproval" && replaced.has(r.id) ? [] : (r.adds?.[key] ?? [])));
  const lists: Record<ListKey, string[]> = {
    guardrails: unique(collect("guardrails")),
    humanApproval: unique(collect("humanApproval")),
    failurePaths: unique([...APPROACH_DEFAULTS[approach].failurePaths, ...collect("failurePaths")]),
    metrics: unique([...APPROACH_DEFAULTS[approach].metrics, ...collect("metrics")]),
  };
  return { firedApproach, candidates, firedOthers, undecided, lists };
}

const itemsOf = (lists: Record<ListKey, string[]>) => new Set(LIST_KEYS.flatMap((k) => lists[k]));

/**
 * Recommend the simplest design that can do the task.
 * Deterministic: no network, no model calls, same input gives the same output.
 */
export function recommend(input: TaskProfileInput, options: RecommendOptions = {}): Recommendation {
  const parsed = TaskProfileSchema.parse(input);
  // An unknown toolLoopInOneStep never blocks. It is read as "no", and step 6 says so if a yes would matter (INFO-7).
  const loopUnknown = parsed.toolLoopInOneStep === UNKNOWN;
  const profile: TaskProfile = loopUnknown ? { ...parsed, toolLoopInOneStep: "no" } : parsed;
  const threshold = options.reviewThresholdPerDay ?? DEFAULT_REVIEW_THRESHOLD_PER_DAY;

  // 1. Missing information. Only structural fields can block the approach (INFO-1).
  const possible = new Set(completions(profile).map((p) => approachRuleFor(p).approach));
  const matter = new Set(fieldsThatMatter(profile));
  const asked = STRUCTURAL_FIELDS.filter((f) => matter.has(f)).map((f) => question(f, "INFO-1"));
  if (asked.length > 0) {
    const result: NeedsInfo = { approach: "needs_info", questions: asked, reasons: [ruleRef("INFO-1")] };
    return result;
  }

  // 2. Approach. Every possible answer gives the same approach here, or we would have asked.
  const [approach] = [...possible] as [Approach];

  // 3. Unknown risk fields: assume the strictest value (INFO-2, INFO-3, INFO-5).
  const unknownRisk = RISK_FIELDS.filter((f) => profile[f] === UNKNOWN);
  const effective: TaskProfile = { ...profile };
  for (const f of unknownRisk) Object.assign(effective, { [f]: STRICTEST[f] });

  // 4. Conflict and guardrail rules on the effective profile.
  const main = evaluateAll(effective, approach, threshold);
  const mainItems = itemsOf(main.lists);
  const mainFired = new Set(main.firedOthers.map((r) => r.id));

  // 5. For each assumed field: which items could an answer remove?
  const openQuestions: OpenQuestion[] = [];
  const notChecked: NotChecked[] = [];
  const infoFired = new Set<InfoRuleId>();
  for (const field of unknownRisk) {
    const removed = new Set<string>();
    const rules = new Set<string>();
    for (const value of FIELD_VALUES[field]) {
      if (value === STRICTEST[field]) continue;
      const alt = evaluateAll({ ...effective, [field]: value }, approach, threshold);
      const altItems = itemsOf(alt.lists);
      for (const item of mainItems) if (!altItems.has(item)) removed.add(item);
      const altFired = new Set(alt.firedOthers.map((r) => r.id));
      for (const id of mainFired) if (!altFired.has(id)) rules.add(id);
    }
    if (removed.size === 0) {
      notChecked.push({
        field,
        rules: [],
        note: `Unknown. Assumed ${STRICTEST[field]}, but no rule depends on it for this approach.`,
      });
      continue;
    }
    const g = guideFor(field);
    infoFired.add(RISK_INFO[field]);
    openQuestions.push({
      field,
      question: g.question,
      guidance: g.guidance,
      options: [...g.options],
      assumed: STRICTEST[field],
      wouldRemove: [...removed],
      rules: [...rules],
    });
  }

  // 6. An assumed "no" for the tool loop: would a "yes" give another approach?
  const withLoop = completions({ ...profile, toolLoopInOneStep: "yes" }).map((p) => approachRuleFor(p).approach);
  const loopApproach = loopUnknown ? withLoop.find((a) => a !== approach) : undefined;
  if (loopApproach) {
    const g = guideFor("toolLoopInOneStep");
    infoFired.add("INFO-7");
    openQuestions.push({
      field: "toolLoopInOneStep",
      question: g.question,
      guidance: g.guidance,
      options: [...g.options],
      assumed: "no",
      wouldRemove: [],
      couldChangeApproachTo: loopApproach,
      rules: [],
    });
  }
  const provisionalItems = new Set(openQuestions.flatMap((q) => q.wouldRemove));

  // Unknown structural fields that were not asked, with the rules they leave undecided (INFO-6).
  for (const field of STRUCTURAL_FIELDS.filter((f) => profile[f] === UNKNOWN)) {
    notChecked.unshift({
      field,
      rules: main.undecided.filter((r) => field in r.condition).map((r) => r.id),
      note: INFO_RULES["INFO-6"],
    });
  }
  if (profile.volumePerDay === UNKNOWN) {
    const rules = main.undecided.filter((r) => "volume" in r.condition).map((r) => r.id);
    notChecked.push({ field: "volumePerDay", rules, note: INFO_RULES["INFO-4"] });
  }

  const reasons = [
    ...(main.firedApproach.length ? [] : [ruleRef("INFO-6")]),
    ...main.firedApproach.map(ruleRef),
    ...main.firedOthers.map(ruleRef),
    ...[...infoFired].sort().map(ruleRef),
  ];

  const assumptions = [
    ...main.candidates.flatMap((r) => (r.assumption ? [r.assumption] : [])),
    ...main.firedOthers.flatMap((r) => (r.assumption ? [r.assumption] : [])),
    ...openQuestions.map((q) =>
      q.couldChangeApproachTo
        ? "No step needs a tool loop."
        : `${q.field} is unknown, so it was assumed ${q.assumed}. Guardrails that depend on this are provisional.`,
    ),
  ];
  if (notChecked.some((n) => n.field === "volumePerDay" && n.rules.length)) {
    assumptions.push("Volume is unknown, so the low-volume (stricter) approvals were applied.");
  }

  const result: Decided = {
    approach,
    reasons,
    whyNotSimpler: unique(main.candidates.map((r) => r.whyNotSimpler)),
    whyNotMoreComplex: unique([
      ...main.candidates.map((r) => r.whyNotMoreComplex),
      ...main.firedOthers.filter((r) => r.kind === "conflict").map((r) => r.reason),
    ]),
    ...main.lists,
    provisional: LIST_KEYS.flatMap((k) => main.lists[k]).filter((x) => provisionalItems.has(x)),
    openQuestions,
    assumptions: unique(assumptions),
    notChecked,
  };
  return result;
}
