/** Paths, group sizes and label format of the v0.2 holdout. */
import { readFileSync } from "node:fs";
import { z } from "zod";
import type { Design, LabelSpec } from "../labels.ts";

export const DIR = new URL("../../holdout-v0.2/", import.meta.url);

/** Written out here, like V01_LABELS, so the label files stay readable if core changes again. */
export const V02_LABELS: LabelSpec = {
  designs: ["workflow", "workflow_with_llm_step", "workflow_with_agent_step", "single_agent", "multi_agent", "needs_info", "not_a_task"],
  fields: [
    "stepsKnownInAdvance",
    "judgment",
    "nextStepDependsOnResults",
    "toolLoopInOneStep",
    "separableSubtasks",
    "writes",
    "sensitiveData",
    "inputSource",
    "outputCheckable",
    "volumePerDay",
  ],
};

export const HYBRID = "workflow_with_agent_step";
export const GROUPS = [HYBRID, "workflow_with_llm_step", "workflow", "single_agent", "needs_info"] as const satisfies readonly Design[];
export type Group = (typeof GROUPS)[number];

const count = z.number().int().nonnegative();
export const PassBarSchema = z.strictObject({
  note: z.string(),
  groups: z.strictObject({
    workflow_with_agent_step: count,
    workflow_with_llm_step: count,
    workflow: count,
    single_agent: count,
    needs_info: count,
  }),
  maxPostsStage1: count,
  maxPostsTotal: count,
  batchSize: count,
  runsPerCase: count,
  repeatsThatCount: count,
  bars: z.strictObject({
    minHybridsRight: count,
    maxFalseHybrids: count,
    maxFewerOthersRightThanD: count,
    maxExtraNeedsInfoThanD: count,
  }),
});
export type PassBar = z.infer<typeof PassBarSchema>;
export const loadPassBar = (): PassBar => PassBarSchema.parse(JSON.parse(readFileSync(new URL("pass-bar.json", DIR), "utf8")));

/** One collected post. No title and no text: those stay on the forum and in local/. */
export const PostsSchema = z.strictObject({
  collected: z.array(z.strictObject({ stage: z.union([z.literal(1), z.literal(2)]), at: z.string() })),
  posts: z.array(
    z.strictObject({
      id: z.string().regex(/^p\d{3}$/),
      url: z.url().refine((u) => new URL(u).hostname === "community.n8n.io", "must be on community.n8n.io"),
      created: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      stage: z.union([z.literal(1), z.literal(2)]),
    }),
  ),
});
export type PostsFile = z.infer<typeof PostsSchema>;
export type Post = PostsFile["posts"][number];
export const loadPosts = (): PostsFile => PostsSchema.parse(JSON.parse(readFileSync(new URL("posts.json", DIR), "utf8")));

export const SelectionSchema = z.strictObject({
  note: z.string(),
  labelled: count,
  labelCounts: z.record(z.string(), count),
  selected: z.array(z.strictObject({ id: z.string(), group: z.enum(GROUPS) })),
  /** Group name to number of missing cases. Empty when every group is full. */
  short: z.record(z.string(), count),
});
export type Selection = z.infer<typeof SelectionSchema>;
export const loadSelection = (): Selection => SelectionSchema.parse(JSON.parse(readFileSync(new URL("selection.json", DIR), "utf8")));
