# MCP server design notes

## Package and SDK

- Server: `@modelcontextprotocol/server` 2.5.0. Tests use `@modelcontextprotocol/client` 2.5.0.
- The official README calls the v2 split packages "the stable release line". The single package
  `@modelcontextprotocol/sdk` (v1.x) is in maintenance mode, with security fixes for at least six
  months after v2 shipped on 2026-07-27. The server uses v2.
- Transport: stdio, through `serveStdio` from `@modelcontextprotocol/server/stdio`. The older
  `server.connect(new StdioServerTransport())` serves only 2025-era clients.
- Requires Node 20 or later and zod 4.
- Both tools are annotated `readOnlyHint: true`, `idempotentHint: true`, `destructiveHint: false`, `openWorldHint: false`.
- No network, no API keys, no model calls, no files written, no state kept between calls.

## `recommend_approach` input

```
taskText   string, 1 to 20,000 characters: the user's own words, unedited
profile
  stepsKnownInAdvance, judgment, nextStepDependsOnResults, separableSubtasks
             plain values, or "unknown"
  toolLoopInOneStep
             the same, and optional: missing means "unknown". Added in 0.2.0, so 0.1.0 calls still work
  writes, sensitiveData, outputCheckable, inputSource
             "unknown", or { value, evidence }   (evidence: a quote from taskText, up to 500 characters)
  volumePerDay
             a number, or "unknown"
reviewThresholdPerDay   optional number (default 200, a value the author chose, not a researched one)
```

Unknown keys are rejected. A risk field sent as a bare value, without evidence, is rejected as invalid input.

## Output

```
recommendation   exactly what core returns: an approach with its guardrails, approval points,
                 failure paths and metrics, or needs_info with the questions to ask.
                 For a decision it also has `provisional` and `openQuestions`.
                 An open question with `couldChangeApproachTo` can change the approach itself.
evidenceCheck
  accepted       [{ field, value, evidence }]    echoed so a person can read the value next to its quote
  downgraded     [{ field, claimedValue, evidence, reason, explanation }]
                 reason is one of: empty, too_short, not_in_task_text, splits_word
  note           what the check cannot do
```

## Why risk fields need evidence

Risk fields never change the approach. An unknown one gets the strictest guardrails. So a guessed
weaker value silently removes guardrails, and a guessed stricter value only adds some. In the test b
runs, the model filled a weaker value than the strictest where the label said "unknown" in 9 of 66
cases, and in 29 of 66 on the broad definition (see `evals/RESULTS.md`). Asking for a quote makes a guess visible.

## The evidence check

A risk field with a value is accepted only if its quote passes four tests, in this order:

1. **Not empty.** Empty after trimming gives `empty`.
2. **Long enough.** At least 2 words and 8 characters, after normalization and trimming. Otherwise `too_short`.
3. **In the text.** The normalized quote is a substring of the normalized `taskText`. Otherwise `not_in_task_text`.
4. **On word boundaries.** Some occurrence of the quote in the text starts and ends on a word boundary. `"come if it"` does not match inside `"welcome if it"`. If the quote appears only where it cuts a word, the reason is `splits_word`.

A failed field is treated as `unknown`. Core then assumes the strictest value, marks the dependent
guardrails provisional and adds an open question. A downgrade only ever moves toward stricter guardrails.
A downgraded field gives exactly the result of sending `"unknown"` for it, and this is tested.

**Normalization** is applied to both sides: Unicode NFKC, lowercase, curly and straight quotes and
apostrophes treated as the same, all dash types treated as the same, invisible characters (zero-width
characters, soft hyphen) removed, and runs of whitespace collapsed. Quote marks and punctuation are
also trimmed from the ends of the quote, so `"texts me."` matches `texts me if`. The boundary check runs
on the normalized text, so a hidden zero-width character or a fullwidth letter cannot hide a split.

**What a word boundary is.** A cut splits a word when the characters on both sides of it are inside a word.
Inside a word means a letter, a digit, a combining mark or an underscore (any script), or an apostrophe or
hyphen that sits between two such characters. So:

- Spaces, punctuation, quote marks, parentheses, slashes, line breaks and the start or end of the text are boundaries.
- `can't` and `follow-up` each count as one word. `"we can"` does not match inside `"we can't"`, and `"up email"` does not match inside `"follow-up email"`.
- A plural possessive such as `customers'` has a space after the apostrophe, so `"all customers"` still matches `"all customers' data"`.
- Digits count: `"over 50"` does not match inside `"over 500"`.
- If the quote occurs more than once, every occurrence is tried. One on word boundaries is enough.

### Edge cases

| Case | Result |
|---|---|
| Exact quote, different case or spacing | accepted |
| Curly apostrophe in the text, straight in the quote (or the reverse) | accepted |
| Any dash type in the text, hyphen in the quote (or the reverse) | accepted |
| Fullwidth letters, non-breaking spaces, ligatures, decomposed accents | accepted (NFKC) |
| Quote wrapped in quote marks, ending in a period | accepted |
| Paraphrase | downgraded: `not_in_task_text` |
| Two pieces of the text joined with "..." or a space | downgraded: `not_in_task_text` |
| Words in a different order | downgraded: `not_in_task_text` |
| One word, or fewer than 8 characters | downgraded: `too_short` |
| Empty quote | downgraded: `empty` |
| The whole task text as the quote | accepted |
| **A real quote that does not support the value** | **accepted** |
| A quote that starts or ends in the middle of a word (`come if it` in `welcome if it`) | downgraded: `splits_word` |
| A quote that stops before `'t` in `can't`, or inside `follow-up` | downgraded: `splits_word` |
| Punctuation, quote marks, parentheses or a line break right next to the quote | accepted (these are boundaries) |
| The quote occurs twice, once inside a longer word and once on whole words | accepted |

## What the check cannot do

A substring check cannot judge meaning. If the caller sends `writes: "none"` with the real quote
`"texts me if it goes down"`, the check accepts it, although that task writes. The tool says this in
its description and in every result (`evidenceCheck.note`).

## Trust boundary

The caller provides both `taskText` and the quotes. The check stops accidental guesses, not a caller
that invents the task text. The server cannot verify that `taskText` came from the user. A caller
that writes its own task text can make any quote pass. The check is a guard against a well-meaning
assistant that fills in a field it should have left unknown. It is not a defense against a hostile
or compromised caller. This note is part of both tool descriptions.

## What is tested

- **Evidence check (73 tests):** every row of the edge-case table, each Unicode rule, the exact length boundary,
  word boundaries with 13 kinds of edge punctuation, contractions, hyphenated words, digits, accents, repeated
  occurrences, and the accepted limits listed above.
- **Logic (20 tests):** accepted and downgraded fields, downgraded equals `"unknown"`, needs_info for unknown
  structural fields, the threshold option, the input schema, and the output schemas.
- **Integration (19 tests):** a real MCP client spawns the built server over stdio. It checks the tool list,
  read-only annotations, the text of both descriptions, each tool call, error handling for bad input,
  that the server keeps serving after an error, and that it exits when the client closes.
- I also broke the code on purpose in seven places (no substring check, no NFKC, trusting a downgraded
  field, removing the trust boundary text, ignoring word boundaries, treating apostrophes and hyphens as
  boundaries, trying only the first occurrence) and confirmed that tests fail each time.

## Known limits of the check

- It cannot judge meaning (above).
- It is a text match, so it does not understand languages. Scripts written without spaces (Chinese, Japanese,
  Thai) never produce a quote of 2 words, so those quotes are always downgraded. That is the safe direction,
  but such a caller can never get a risk value accepted. Fixing it needs a rule for those scripts, which is not built.
- A hyphenated or apostrophe compound counts as one word, so a quote cannot start or stop inside it.
  This is stricter than some readers would expect, and it is the safe direction.

## What is not tested

- Whether a quote supports its value. The check cannot judge that.
- Text in other languages, beyond lowercasing, NFKC and the letter and digit classes of Unicode.
- Any MCP client other than the official SDK client, including Claude Code itself.
- A caller that supplies its own `taskText` (documented above as outside the boundary).

## Possible v0.2: large tool sets

Not built. When a single agent needs a very large tool set, listing every tool in the model's context is expensive. Cloudflare's Code Mode gives the model two tools instead: one to search the API and one to run code that calls it ([post](https://blog.cloudflare.com/code-mode-mcp/)). Cloudflare reports 1.17 million tokens down to about 1,000 for more than 2,500 endpoints.

For agent-fit this would be a new profile field (a rough tool count) and new rules that add "consider Code Mode" as advice. It has a cost: the model writes code, so a sandbox is needed. That does not fit "no LLM in the core", so it stays advice in the output and never enters the engine. Any rule change needs new cases and a new frozen run. The v0.1 results do not change.
