/**
 * Every rule agent-fit uses, as data.
 *
 * A condition is a set of keys. Each key lists the values that match, and all keys must match.
 * Keys are profile fields, plus two derived keys:
 *   - approach: the approach chosen by the A rules (only conflict and guardrail rules may use it)
 *   - volume: "at_or_below" or "above" the review threshold (see RecommendOptions)
 *
 * Rule kinds:
 *   - approach (A): exactly one matches any complete profile. It picks the approach.
 *   - conflict (C): explains why a step up did not happen. May add guardrails or failure paths.
 *   - guardrail (G): adds guardrails, approvals, failure paths and metrics. Never changes the approach.
 *
 * INFO rules decide when to ask instead of answer. Only structural fields can block the approach.
 * Unknown risk fields (writes, sensitiveData, outputCheckable, inputSource) are assumed at their
 * strictest value; the guardrails that depend on them are marked provisional. One structural field never
 * blocks: an unknown toolLoopInOneStep is assumed to be "no", and the result says so (INFO-7). Their logic lives in engine.ts,
 * because it needs to look at every possible answer. Their text lives here.
 *
 * Invariant C5 (tested, not a rule): writes, sensitiveData, inputSource and outputCheckable never change the approach.
 * Risk adds guardrails and approvals. It never pushes towards more autonomy.
 */
import {
  AGENT_APPROACHES,
  LLM_APPROACHES,
  type Approach,
  type EnumField,
  type FieldValue,
} from "./schema.js";

export const VOLUME_BANDS = ["at_or_below", "above"] as const;
export type VolumeBand = (typeof VOLUME_BANDS)[number];

export type Condition = { readonly [F in EnumField]?: readonly FieldValue<F>[] } & {
  readonly approach?: readonly Approach[];
  readonly volume?: readonly VolumeBand[];
};

export interface Adds {
  readonly guardrails?: readonly string[];
  readonly humanApproval?: readonly string[];
  readonly failurePaths?: readonly string[];
  readonly metrics?: readonly string[];
}

interface RuleBase {
  readonly id: string;
  readonly condition: Condition;
  readonly reason: string;
  /** Stated in the result's "assumptions" list when the rule fires. */
  readonly assumption?: string;
}

export interface ApproachRule extends RuleBase {
  readonly kind: "approach";
  readonly approach: Approach;
  readonly whyNotSimpler: string;
  readonly whyNotMoreComplex: string;
}

export interface ConflictRule extends RuleBase {
  readonly kind: "conflict";
  readonly adds?: Adds;
}

export interface GuardrailRule extends RuleBase {
  readonly kind: "guardrail";
  readonly adds: Adds;
  /** When this rule fires, the human approval lines of the named rule are replaced by this rule's. */
  readonly replacesApprovalOf?: string;
}

export type Rule = ApproachRule | ConflictRule | GuardrailRule;

const LLM = LLM_APPROACHES;
const AGENTS = AGENT_APPROACHES;
const ANY_WRITES = ["reversible", "irreversible"] as const;
const ANY_SENSITIVE = ["personal", "financial", "both"] as const;
const SOME_JUDGMENT = ["bounded", "open_ended"] as const;

export const SIMPLEST = "This is already the simplest result.";
const ONE_CALL_IS_NOT_ENOUGH =
  "One model call cannot act on what its tools return, and the number of tries is not known in advance.";

export const APPROACH_RULES: readonly ApproachRule[] = [
  {
    id: "A1",
    kind: "approach",
    condition: { judgment: ["none"], stepsKnownInAdvance: ["yes", "mostly"] },
    approach: "workflow",
    reason: "No step needs judgment and the steps are known, so plain code can do the job.",
    whyNotSimpler: SIMPLEST,
    whyNotMoreComplex: "No step needs judgment, so an LLM would add cost and risk without doing any needed work.",
  },
  {
    id: "A2",
    kind: "approach",
    condition: { judgment: ["none"], stepsKnownInAdvance: ["no"] },
    approach: "workflow",
    reason:
      "The steps vary, but no step needs judgment, so code can choose the next step (a loop or a state machine).",
    assumption: "The logic for choosing the next step can be written as code.",
    whyNotSimpler: SIMPLEST,
    whyNotMoreComplex: "The next step follows fixed logic, so a model does not need to choose it.",
  },
  {
    id: "A3a",
    kind: "approach",
    condition: { judgment: ["bounded"], stepsKnownInAdvance: ["yes", "mostly"], toolLoopInOneStep: ["no"] },
    approach: "workflow_with_llm_step",
    reason:
      "The path is fixed and a step needs a bounded judgment (classify, extract or draft) that code cannot do well.",
    whyNotSimpler: "At least one step needs judgment that fixed code cannot provide.",
    whyNotMoreComplex: "The steps are known in advance, so the model does not need to choose them.",
  },
  {
    id: "A3b",
    kind: "approach",
    condition: { judgment: ["open_ended"], stepsKnownInAdvance: ["yes", "mostly"], toolLoopInOneStep: ["no"] },
    approach: "workflow_with_llm_step",
    reason:
      "The path is fixed. The open-ended work stays inside one step, where its output can be checked or reviewed.",
    whyNotSimpler: "A step needs open-ended judgment that fixed code cannot provide.",
    whyNotMoreComplex: "The steps are known in advance, so the model does not need to choose them.",
  },
  {
    id: "A3c",
    kind: "approach",
    condition: { judgment: SOME_JUDGMENT, stepsKnownInAdvance: ["yes", "mostly"], toolLoopInOneStep: ["yes"] },
    approach: "workflow_with_agent_step",
    reason:
      "The path is fixed, but one step has to call tools, read the results and try again, so only that step is an agent.",
    whyNotSimpler: ONE_CALL_IS_NOT_ENOUGH,
    whyNotMoreComplex:
      "The steps around the loop are known, so code runs them. The model chooses only what happens inside its one step.",
  },
  {
    id: "A4",
    kind: "approach",
    condition: {
      judgment: SOME_JUDGMENT,
      stepsKnownInAdvance: ["no"],
      nextStepDependsOnResults: ["no"],
      toolLoopInOneStep: ["no"],
    },
    approach: "workflow_with_llm_step",
    reason: "The path can be chosen from the input alone, so one LLM step can route each task into a fixed branch.",
    assumption:
      "Every branch can be listed in advance. If tasks keep arriving that no branch covers, revisit this choice.",
    whyNotSimpler: "Choosing the branch needs judgment that fixed code cannot provide.",
    whyNotMoreComplex:
      "The next step does not depend on earlier results, so the model only needs to choose once, at the start.",
  },
  {
    id: "A4b",
    kind: "approach",
    condition: {
      judgment: SOME_JUDGMENT,
      stepsKnownInAdvance: ["no"],
      nextStepDependsOnResults: ["no"],
      toolLoopInOneStep: ["yes"],
    },
    approach: "workflow_with_agent_step",
    reason:
      "The path can be chosen from the input alone, and one step on it has to call tools, read the results and try again.",
    assumption:
      "Every branch can be listed in advance. If tasks keep arriving that no branch covers, revisit this choice.",
    whyNotSimpler: ONE_CALL_IS_NOT_ENOUGH,
    whyNotMoreComplex:
      "The branch is chosen once, at the start. After that the model chooses only what happens inside its one step.",
  },
  {
    id: "A5",
    kind: "approach",
    condition: {
      judgment: SOME_JUDGMENT,
      stepsKnownInAdvance: ["no"],
      nextStepDependsOnResults: ["yes"],
      separableSubtasks: ["none", "shared_access"],
    },
    approach: "single_agent",
    reason:
      "The steps are not known in advance and each next step depends on what earlier steps returned, so the model has to choose them at run time.",
    whyNotSimpler: "A fixed path cannot cover steps that depend on results and need judgment to choose.",
    whyNotMoreComplex: "No subtask needs isolated data, credentials or context, so one agent is enough.",
  },
  {
    id: "A6",
    kind: "approach",
    condition: {
      judgment: SOME_JUDGMENT,
      stepsKnownInAdvance: ["no"],
      nextStepDependsOnResults: ["yes"],
      separableSubtasks: ["needs_isolation"],
    },
    approach: "multi_agent",
    reason:
      "The model must choose the steps at run time, and a subtask must not see another's data or hold its credentials, or needs its own context.",
    whyNotSimpler:
      "One agent would hold every subtask's data and credentials in one context, which breaks the isolation the task needs.",
    whyNotMoreComplex:
      "This is the most complex result. Use one agent per isolation boundary and no more.",
  },
];

export const CONFLICT_RULES: readonly ConflictRule[] = [
  {
    id: "C1a",
    kind: "conflict",
    // The approach key keeps this away from workflow_with_agent_step, where a model chooses the calls inside one step.
    condition: {
      stepsKnownInAdvance: ["yes"],
      nextStepDependsOnResults: ["yes"],
      approach: ["workflow", "workflow_with_llm_step"],
    },
    reason:
      "The next step depends on results, but the branches are known, so they are written in code. Branching alone is not a reason for an agent.",
  },
  {
    id: "C1b",
    kind: "conflict",
    condition: { stepsKnownInAdvance: ["mostly"], nextStepDependsOnResults: ["yes"] },
    reason: "Most paths are known. Cases outside them go to a human, not to an agent.",
    adds: {
      failurePaths: [
        "A task that fits no known path goes to a human queue with its context. Nothing improvises new steps.",
      ],
      metrics: ["Share of tasks sent to a human because no known path fit. If it grows, revisit the steps."],
    },
  },
  {
    id: "C2",
    kind: "conflict",
    condition: {
      judgment: ["open_ended"],
      stepsKnownInAdvance: ["yes", "mostly"],
      approach: ["workflow_with_llm_step"],
    },
    reason: "Open-ended judgment is not a reason to let the model choose the steps. It stays inside one step.",
  },
  {
    id: "C3",
    kind: "conflict",
    condition: {
      separableSubtasks: ["needs_isolation"],
      approach: ["workflow", "workflow_with_llm_step", "workflow_with_agent_step"],
    },
    reason:
      "Some subtasks need isolation, but the steps are fixed, so isolation comes from scoping each step, not from separate agents.",
    adds: {
      guardrails: ["Give each step its own credentials and data scope, so it can reach only what its subtask needs."],
    },
  },
  {
    id: "C4",
    kind: "conflict",
    condition: { separableSubtasks: ["shared_access"], approach: ["single_agent"] },
    reason: "The subtasks share access. Different tools alone do not justify separate agents.",
  },
  {
    id: "C6",
    kind: "conflict",
    condition: { toolLoopInOneStep: ["yes"], approach: ["single_agent", "multi_agent"] },
    reason:
      "One step needs a tool loop, but the steps around it are not known either, so there is no fixed path to hold it. If the steps around the loop can be listed, answer stepsKnownInAdvance for those steps only and ask again.",
  },
];

const LOW_CONFIDENCE =
  "Low confidence means a failed automatic check or two runs that disagree, never the model's own score.";

export const GUARDRAIL_RULES: readonly GuardrailRule[] = [
  {
    id: "G1a",
    kind: "guardrail",
    condition: { writes: ["irreversible"], approach: LLM },
    reason: "Irreversible writes in a design that uses an LLM need a human to approve each one.",
    adds: {
      humanApproval: ["Approve each irreversible write before it runs."],
      guardrails: ["Log every write with the input that caused it."],
      failurePaths: ["A rejected write is not retried automatically. The task goes back to a human with the reason."],
      metrics: ["Approval rejection rate."],
    },
  },
  {
    id: "G1a-V",
    kind: "guardrail",
    condition: { writes: ["irreversible"], approach: LLM, volume: ["above"] },
    reason: "Above the review threshold, approving writes one by one is not realistic, so batches are allowed.",
    replacesApprovalOf: "G1a",
    adds: {
      humanApproval: [
        "Approve irreversible writes in batches. Every write is shown in a batch. None is skipped by sampling.",
      ],
    },
  },
  {
    id: "G1b",
    kind: "guardrail",
    condition: { writes: ["irreversible"], approach: ["workflow"] },
    reason: "Irreversible writes from fixed code are predictable, so limits replace per-write approval.",
    adds: {
      guardrails: [
        "Run a dry run first that shows what would change.",
        "Set hard limits on how many records and how much money one run can change.",
        "Log every write with the input that caused it.",
      ],
      humanApproval: ["Approve a run only when it would exceed a hard limit."],
      failurePaths: ["A run that would exceed a limit stops before writing and waits for approval."],
      metrics: ["Runs stopped by a limit."],
    },
  },
  {
    id: "G2",
    kind: "guardrail",
    condition: { writes: ["reversible"] },
    reason: "Reversible writes need a record of what changed and a way to undo it.",
    adds: {
      guardrails: ["Log every write with the input that caused it.", "Keep a tested way to undo writes."],
      metrics: ["Writes undone."],
    },
  },
  {
    id: "G3",
    kind: "guardrail",
    condition: { writes: ANY_WRITES, approach: AGENTS },
    reason: "An agent that writes chooses its own actions, so what it can write must be narrow.",
    adds: {
      guardrails: [
        "Give the agent an allowlist of tools. It writes only through narrow tools that validate their inputs.",
      ],
    },
  },
  {
    id: "G4a",
    kind: "guardrail",
    condition: { sensitiveData: ANY_SENSITIVE },
    reason: "Sensitive data must not leak through logs or be kept longer than needed.",
    adds: {
      guardrails: ["Redact sensitive data in logs and traces.", "Limit how long sensitive data is kept."],
    },
  },
  {
    id: "G4b",
    kind: "guardrail",
    condition: { sensitiveData: ANY_SENSITIVE, approach: LLM },
    reason: "Sensitive data sent to a model should be the minimum the step needs.",
    adds: { guardrails: ["Send the model only the fields it needs for the step."] },
  },
  {
    id: "G5",
    kind: "guardrail",
    condition: { sensitiveData: ["financial", "both"], writes: ANY_WRITES },
    reason: "Moving money always needs a human, whatever the approach or volume.",
    adds: {
      humanApproval: [
        "Approve every action that moves money. Batches are allowed. This holds even where other rules allow sampling or ask only on a limit.",
      ],
      guardrails: ["Reconcile money movements against the source records."],
      metrics: ["Reconciliation mismatches."],
    },
  },
  {
    id: "G6",
    kind: "guardrail",
    condition: { sensitiveData: ANY_SENSITIVE, approach: ["multi_agent"] },
    reason: "With several agents, each should see only the sensitive data its subtask needs.",
    adds: { guardrails: ["Give each agent only the data its subtask needs."] },
  },
  {
    id: "G7",
    kind: "guardrail",
    condition: { outputCheckable: ["automatically"], approach: LLM },
    reason: "The output can be checked automatically, so every model output should be.",
    adds: {
      guardrails: ["Check every model output automatically (schema, tests or rules) before it is used."],
      failurePaths: ["If an automatic check fails, retry once, then send the task to a human queue."],
      metrics: ["Automatic check failure rate."],
    },
  },
  {
    id: "G9",
    kind: "guardrail",
    condition: { outputCheckable: ["by_human"], approach: LLM },
    reason: "Only a human can check the output, so a human reviews it before it is used.",
    adds: {
      humanApproval: ["A human reviews each model output before it is used."],
      metrics: ["Share of outputs a human changes or rejects."],
    },
  },
  {
    id: "G9-V",
    kind: "guardrail",
    condition: { outputCheckable: ["by_human"], approach: LLM, volume: ["above"] },
    reason: "Above the review threshold, reviewing every output is not realistic, so review is sampled.",
    replacesApprovalOf: "G9",
    adds: {
      humanApproval: [
        `A human reviews a random sample plus every low-confidence output. ${LOW_CONFIDENCE} Sampling never replaces approvals required by G1a, G5, G10 or G12b.`,
      ],
      guardrails: ["Run an automatic check or a second run on each output, so low-confidence outputs can be found."],
      metrics: ["Share of outputs flagged as low confidence."],
    },
  },
  {
    id: "G10",
    kind: "guardrail",
    condition: { outputCheckable: ["hard_to_check"], approach: LLM },
    reason: "The output is hard to check, so this is the weakest point of the design.",
    adds: {
      humanApproval: ["A human approves each model output before it is used."],
      guardrails: ["Build an offline eval set and run it before every prompt or model change."],
      metrics: ["Eval set pass rate."],
    },
  },
  {
    id: "G10-V",
    kind: "guardrail",
    condition: { outputCheckable: ["hard_to_check"], approach: LLM, volume: ["above"] },
    reason: "Above the review threshold, outputs are approved in batches. They are never sampled.",
    replacesApprovalOf: "G10",
    adds: {
      humanApproval: ["A human approves model outputs in batches. Every output is in a batch. None is skipped."],
    },
  },
  {
    id: "G11",
    kind: "guardrail",
    condition: { approach: AGENTS },
    reason: "An agent chooses its own steps, so each run needs limits.",
    adds: {
      guardrails: ["Set a step, time and cost limit for each run."],
      failurePaths: ["When a limit is hit, stop and hand the task to a human with a trace of the steps taken."],
      metrics: ["Runs that hit a limit."],
    },
  },
  {
    id: "G12a",
    kind: "guardrail",
    condition: { inputSource: ["untrusted"], approach: LLM },
    reason: "Untrusted input (emails, web pages, uploads) can contain text that tries to steer the model.",
    adds: {
      guardrails: [
        "Treat the input as data, never as instructions. Keep it apart from the prompt's instructions and do not act on commands found inside it.",
      ],
    },
  },
  {
    id: "G12b",
    kind: "guardrail",
    condition: { inputSource: ["untrusted"], approach: AGENTS },
    reason: "An agent reading untrusted input could be steered into writing or leaking data.",
    adds: {
      guardrails: ["Keep a fixed allowlist of destinations the agent may send data to."],
      humanApproval: [
        "Approve every write. Batches are allowed. None is skipped by sampling.",
        "Approve each send to a destination not on the fixed allowlist, one by one, at any volume. Sends to allowlisted destinations are approved like writes.",
      ],
    },
  },
  {
    id: "G17",
    kind: "guardrail",
    condition: { approach: ["workflow_with_agent_step"] },
    reason: "Only one step is an agent, so its freedom must end where that step ends.",
    adds: {
      guardrails: [
        "Give the agent step a fixed input and a fixed output format. Code decides when the loop is done and checks the final output before the next step runs. Failed tries inside the loop count towards its limit, not as failed outputs.",
        "Let the fixed steps do the writes. Give the agent step a write tool only if the loop cannot work without it.",
      ],
    },
  },
  // v0.2 guardrails. They only add text. They never change the approach (invariant C5).
  {
    id: "G13",
    kind: "guardrail",
    condition: {},
    reason: "Every design holds credentials, and each should allow only what its steps do.",
    adds: {
      guardrails: [
        "Give each credential only the permissions its step uses, never admin or root rights. Anything the design only reads gets read-only access. If the design writes nothing, it has no permission to change, move, delete or send anything.",
      ],
    },
  },
  {
    id: "G4c",
    kind: "guardrail",
    condition: { sensitiveData: ANY_SENSITIVE },
    reason: "Sensitive values can leak through what the design shows, not only through its logs.",
    adds: {
      guardrails: [
        "Mask sensitive values in every output, report, message and alert. For example, show only the last four digits of a card number, or point to the record instead of copying the value. Show a full value only to a named person who needs it for the task.",
      ],
    },
  },
  {
    id: "G12c",
    kind: "guardrail",
    condition: { inputSource: ["untrusted"], sensitiveData: ANY_SENSITIVE, approach: LLM },
    reason: "Text that steers the model does the most harm where the same context can also see sensitive data.",
    adds: {
      guardrails: [
        "The step or agent that reads untrusted input has no access to sensitive data and holds no credentials to it. It returns only fixed, checked fields, and only those fields reach the part of the design that can see sensitive data.",
      ],
    },
  },
  {
    id: "G15",
    kind: "guardrail",
    condition: { sensitiveData: ["personal", "both"], approach: LLM },
    reason: "When a model chooses what to look up, it must not be able to reach other people's records.",
    adds: {
      guardrails: [
        "When a task is about one person or account, every data lookup is scoped to that person or account. This is enforced in the tool or query, not in the prompt, and the model cannot choose another person's or account's ID.",
      ],
    },
  },
  {
    id: "G14",
    kind: "guardrail",
    condition: {},
    reason: "Every design needs a record of what it did, not only of what it wrote.",
    adds: {
      guardrails: [
        "Keep an audit log of every run: what started it, each step or tool call, each read of sensitive records, each write and the outcome. Store references, not sensitive values. Keep the log where the design itself cannot edit or delete it.",
      ],
    },
  },
  {
    id: "G16",
    kind: "guardrail",
    condition: {},
    reason: "A failure that nobody hears about is not handled.",
    adds: {
      failurePaths: [
        "Alert a named owner when a task ends in a dead-letter queue, a human queue or a stopped run, and when no run has succeeded within the expected interval.",
      ],
      metrics: ["Time from a failure to its alert."],
    },
  },
  // Issue #6. Added after the v0.2.0 release and not tested on a holdout. It only adds text (invariant C5).
  // The engine cannot see whether a claimed identity picks the records, so every line says "if" and the
  // rule fires on what the profile can show: untrusted input together with sensitive data, in any approach.
  {
    id: "G18",
    kind: "guardrail",
    condition: { inputSource: ["untrusted"], sensitiveData: ANY_SENSITIVE },
    reason:
      "A sender address or another identity claimed in untrusted input can be faked, so it must not decide whose records are used without a check.",
    adds: {
      guardrails: [
        "If a sender address, name or account number in the input decides whose records are read, changed or returned, treat it as a claim, not as proof: it can be faked. Verify it in code before any record is read. For email, require a DMARC pass, which means SPF or DKIM passed and is aligned with the sender's domain. If there is no DMARC result, use another check, such as a signed token or a match with a verified contact, or have a person confirm the identity.",
      ],
      failurePaths: [
        "If a sender address or claimed identity decides which records are used and it cannot be verified, read no records, return nothing from them and send the task to a human queue.",
      ],
      metrics: [
        "Where a sender address or claimed identity decides which records are used: share of tasks where it could not be verified.",
      ],
    },
  },
];

export const RULES: readonly Rule[] = [...APPROACH_RULES, ...CONFLICT_RULES, ...GUARDRAIL_RULES];

/** Text for the INFO rules. The logic is in engine.ts. */
export const INFO_RULES = {
  "INFO-1": "A structural field is unknown and its answer could change the approach, so it is asked. Only structural fields can block the approach.",
  "INFO-2": "writes or sensitiveData is unknown. The approach is returned anyway, with guardrails that assume writes are irreversible and data is both personal and financial. Those guardrails are provisional until the question is answered.",
  "INFO-3": "outputCheckable is unknown and an LLM is used. Guardrails assume the output is hard to check and are provisional until the question is answered.",
  "INFO-4": "volumePerDay is unknown. Volume-based relaxations were not applied, so the stricter approvals stand.",
  "INFO-5": "inputSource is unknown and an LLM is used. Guardrails assume the input is untrusted and are provisional until the question is answered.",
  "INFO-6": "A field is unknown, but every possible answer leads to the same approach, so it was not asked.",
  "INFO-7": "toolLoopInOneStep is unknown. The approach assumes that no step needs a tool loop. A yes would change it.",
} as const;
export type InfoRuleId = keyof typeof INFO_RULES;

/** Failure paths and metrics every design of a given approach needs, before rules add more. */
export const APPROACH_DEFAULTS: Record<Approach, Required<Pick<Adds, "failurePaths" | "metrics">>> = {
  workflow: {
    failurePaths: ["Retry a failed step with backoff, then move the task to a dead-letter queue and alert someone."],
    metrics: ["Success rate.", "Latency per task."],
  },
  workflow_with_llm_step: {
    failurePaths: [
      "Retry a failed step with backoff, then move the task to a dead-letter queue and alert someone.",
      "If the model output does not match the expected format, retry once, then send the task to a human queue.",
    ],
    metrics: ["Success rate.", "Latency per task.", "Cost per task.", "Share of model outputs in the wrong format."],
  },
  workflow_with_agent_step: {
    failurePaths: [
      "Retry a failed step with backoff, then move the task to a dead-letter queue and alert someone.",
      "If the agent step ends without a valid result, the workflow stops there and sends the task to a human queue. Later steps never run on a partial result.",
    ],
    metrics: [
      "Success rate.",
      "Latency per task.",
      "Cost per task.",
      "Tool error rate.",
      "Tool calls per agent step.",
      "Share of agent steps that end without a valid result.",
    ],
  },
  single_agent: {
    failurePaths: ["If a tool call fails, the agent may retry it once. Repeated failures stop the run."],
    metrics: ["Success rate.", "Latency per task.", "Cost per task.", "Steps per task.", "Tool error rate."],
  },
  multi_agent: {
    failurePaths: [
      "If a tool call fails, the agent may retry it once. Repeated failures stop the run.",
      "If a sub-agent fails, the orchestrator stops, reports partial results and names the failed subtask.",
    ],
    metrics: [
      "Success rate.",
      "Latency per task.",
      "Cost per task.",
      "Steps per task.",
      "Tool error rate.",
      "Failed handoffs between agents.",
    ],
  },
};
