# v0.2 holdout

A fresh holdout for `workflow_with_agent_step`. It is separate from `evals/holdout/`, which stays as the
record of v0.1.

Status, 2026-12-28: stage 1 is collected, but `posts.json` and `hashes.json` are not published yet. Nothing is
labelled, nothing is frozen, and no model has run on these posts.

| File | What it is |
|---|---|
| `COLLECTION-RULE.md` | How posts are found, when collecting stops |
| `pass-bar.json` | Group sizes, limits and the pass bar |
| `../labelling-v0.2/INSTRUCTIONS.md` | What the labeller gets, together with a sheet |

These appear later: `posts.json` (links and dates), `hashes.json`, `labels/`, `selection.json`,
`frozen-v0.2.json`, `results/` and `RESULTS.md`. Post texts go to `local/`, which git ignores.

## Steps

Run from `evals/`. Steps 1 to 6 use no model and no API key.

1. `node src/hybrid/collect.ts --stage 1` collects the first 80 posts.
2. `node src/hybrid/labelling-kit.ts --batch 1 --out <file.csv>` writes a sheet with 20 links. Send it to the
   labeller together with `labelling-v0.2/INSTRUCTIONS.md`, and nothing else.
3. Save the filled sheets as `labels/first-01.csv`, `labels/first-02.csv` and so on. Then run
   `node src/hybrid/select.ts`. It prints counts and says whether another batch is needed.
4. If groups are short after batch 4: `node src/hybrid/collect.ts --stage 2`, then continue with batch 5.
5. When it is complete, or at 150 posts: `node src/hybrid/select.ts --write`. This writes `selection.json`.
   For a second labeller: `node src/hybrid/labelling-kit.ts --selected --out <file.csv>`. Save the filled
   sheet as `labels/second.csv`. It counts only if it is there before the freeze.
6. Fill in `labels/labellers.json` (see below), then `node src/hybrid/freeze.ts`. Commit the result.
7. `node src/hybrid/run.ts` runs once. It needs an API key and refuses to start without a valid freeze.
8. `node src/hybrid/score.ts` writes `RESULTS.md`.

`labels/labellers.json` holds no names:

```json
{
  "first": { "human": true, "sawEngineOutput": false, "worksOnAgentFit": false, "finished": "2027-01-15" },
  "second": null
}
```

The freeze script refuses if a labeller is not a human, has seen engine output or works on agent-fit.
