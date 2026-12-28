# npm 0.1.0 rule set (fixture)

A byte-for-byte copy of `packages/core/src/*.ts` from git tag `v0.1.0-npm`, the commit that
`agent-fit-mcp@0.1.0` was built from. Tag `v0.2-rc` has the same files. It has the v0.1 approach
rules plus the guardrail rules G13, G4c, G12c, G15, G14 and G16.

`../../v010-compat.test.ts` compares the current rules with it, and `evals/test/frozen-archive.test.ts`
checks its hashes against the old freeze files. Do not edit these files. To check one by hand:

```
git show v0.1.0-npm:packages/core/src/rules.ts | shasum -a 256
shasum -a 256 packages/core/test/fixtures/v0.1.0-npm/rules.ts
```
