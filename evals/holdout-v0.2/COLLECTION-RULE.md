# How the v0.2 holdout posts are collected

This rule is written before any post is collected and before any model run. `evals/src/hybrid/collect.ts`
follows it. The rule can be changed only while no post has been collected. After that it stays as it is.

## Source

- Public topics on community.n8n.io, category "Help me Build my Workflow". This is the v0.1 source.
- Only the first message of a topic is used.
- Topics created from 2026-06-01 to 2026-11-30, both included.
- Not used: pinned topics, and topics that are in the v0.1 holdout.

## Stage 1: up to 80 posts, not enriched

Take topics by creation date, newest first. No topic is skipped for its title, its content or its length.

## Stage 2: up to 70 more posts, enriched

Used only if a group is still short after all of stage 1 is labelled. The total never goes above 150.

These searches run in this order, in the same category and dates, on first messages only. Each gives
its 14 newest topics that are not already in the set. If a search gives fewer, the gap is not filled.

1. `keep searching until`
2. `retry until`
3. `check the result and try again`
4. `search multiple sources`
5. `find missing information`

These words were chosen because they may turn up tasks where one step needs a tool loop. That is
why stage 2 is called enriched.

## Labelling order and stopping

1. Posts are labelled in the order they were collected, in batches of 20.
2. After each batch, `select.ts` fills the groups in `pass-bar.json`. The first post that fits a group
   takes the place. Later ones are surplus.
3. Labelling stops when every group is full, or when all posts are labelled.
4. Every post given to the labeller counts towards the limit, including posts that do not describe a task.
5. `multi_agent` has no group, so those posts are surplus.

## If a group is still short at 150 posts

Collection stops. The shortfall is recorded in `selection.json` and stated in the results. The run may
still go ahead with the cases there are, but the verdict is then "not enough evidence". It cannot be a pass.

## Who sees what

- The collection script prints counts only. It never prints a title or a text.
- Nobody working on the rules opens a post, a label file or `local/` before `frozen-v0.2.json` exists.
- The scripts read the label file before the freeze to count groups. They print counts and post ids only.
- The engine and the model run on these posts only after the freeze.

## What the set can show

The set is enriched for hybrids twice: the groups have fixed sizes, and stage 2 searches for them. It
does not show how common such tasks are.
