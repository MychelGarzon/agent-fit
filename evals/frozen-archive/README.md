# Stored copies of frozen files

Exact copies of files that older freeze files list and that v0.2 changes. They keep the old hashes
checkable against real content. `evals/test/frozen-archive.test.ts` does the check.

| Copy | Original | Git tag |
|---|---|---|
| `server.ts.txt` | `packages/mcp/src/server.ts` | `v0.1` (the same file is in `v0.2-rc` and `v0.1.0-npm`) |
| `packages/core/test/fixtures/v0.1/*.ts` | `packages/core/src/*.ts` | `v0.1` |
| `packages/core/test/fixtures/v0.1.0-npm/*.ts` | `packages/core/src/*.ts` | `v0.1.0-npm` |

`server.ts.txt` has a `.txt` ending so that it is not compiled or linted. Do not edit any of these files.
