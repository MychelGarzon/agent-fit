/**
 * Evidence check for risk fields.
 *
 * A risk field arrives as "unknown" or { value, evidence }. The evidence must be a quote taken
 * from the user's task text. This module checks one thing: that the quote appears in the text, on whole words.
 *
 * It cannot judge meaning. A real quote paired with a wrong value passes. See the trust boundary
 * in TRUST_BOUNDARY, which is also part of the tool descriptions.
 */

/** Minimum quote size, after normalization and trimming: at least 2 words and 8 characters. */
export const MIN_WORDS = 2;
export const MIN_CHARS = 8;

export type DowngradeReason = "empty" | "too_short" | "not_in_task_text" | "splits_word";

export const REASON_TEXT: Record<DowngradeReason, string> = {
  empty: "The evidence quote is empty.",
  too_short: `The evidence quote is too short. It needs at least ${MIN_WORDS} words and ${MIN_CHARS} characters.`,
  not_in_task_text: "The evidence quote was not found in taskText. Quote the user's words exactly; a paraphrase is not accepted.",
  splits_word:
    "The evidence quote appears in taskText only where it starts or ends in the middle of a word. Quote whole words, from the start of a word to the end of a word.",
};

export const TRUST_BOUNDARY =
  "Trust boundary: the caller provides both taskText and the quotes. The check stops accidental guesses, not a caller that invents the task text. The server cannot verify that taskText came from the user.";

export const EVIDENCE_LIMIT =
  "This check only confirms that the quote appears in taskText. It cannot judge whether the quote supports the value: a real quote paired with a wrong value is accepted.";

const SINGLE_QUOTES = /[\u2018\u2019\u201A\u201B\u2032\u2035`\u00B4\u02BC\u02B9]/g;
const DOUBLE_QUOTES = /[\u201C\u201D\u201E\u201F\u2033\u2036\u00AB\u00BB\u301D\u301E\u301F\uFF02]/g;
// Hyphen, non-breaking hyphen, figure dash, en dash, em dash, horizontal bar, minus sign,
// small and fullwidth hyphen-minus, double oblique hyphen, soft hyphen handled separately.
const DASHES = /[\u2010\u2011\u2012\u2013\u2014\u2015\u2212\u2E3A\u2E3B\uFE58\uFE63\uFF0D\u2043]/g;
// Zero-width characters and the soft hyphen are invisible, so text that differs only by them reads the same.
const INVISIBLE = /\u00AD|\u200B|\u200C|\u200D|\u2060|\uFEFF/g;
const EDGE_PUNCTUATION = /^[\s"'.,;:!?()[\]{}<>]+|[\s"'.,;:!?()[\]{}<>]+$/g;

/**
 * Normalize text for comparison: Unicode NFKC, lowercase, curly and straight quotes and
 * apostrophes treated as the same, all dash types treated as the same, invisible characters
 * removed, runs of whitespace collapsed to one space.
 */
export function normalize(text: string): string {
  // Quotes and dashes are mapped before NFKC, which would otherwise rewrite some of them (the acute
  // accent becomes a space plus a combining mark), and again after, in case NFKC produced new ones.
  const unify = (t: string) => t.replace(INVISIBLE, "").replace(SINGLE_QUOTES, "'").replace(DOUBLE_QUOTES, '"').replace(DASHES, "-");
  return unify(unify(text).normalize("NFKC")).toLowerCase().replace(/\s+/g, " ").trim();
}

/** Normalize a quote and trim quote marks and punctuation from its ends, so `"texts me."` matches `texts me if`. */
export function normalizeQuote(quote: string): string {
  return normalize(quote).replace(EDGE_PUNCTUATION, "");
}

export type EvidenceResult = { ok: true } | { ok: false; reason: DowngradeReason };

const WORD_CHAR = /[\p{L}\p{N}\p{M}_]/u;
/** An apostrophe or hyphen between two word characters is part of the word: can't, follow-up. */
const CONNECTORS = new Set(["'", "-"]);

/** For each UTF-16 unit of the (already normalized) text: is it inside a word? */
function wordMask(text: string): boolean[] {
  const letters = new Array<boolean>(text.length).fill(false);
  for (let i = 0; i < text.length; ) {
    const ch = String.fromCodePoint(text.codePointAt(i) ?? 0);
    const isWord = WORD_CHAR.test(ch);
    for (let k = 0; k < ch.length; k++) letters[i + k] = isWord;
    i += ch.length;
  }
  const mask = [...letters];
  for (let i = 1; i < text.length - 1; i++) {
    if (CONNECTORS.has(text.charAt(i)) && letters[i - 1] === true && letters[i + 1] === true) mask[i] = true;
  }
  return mask;
}

/** A cut between two units splits a word when both neighbours are inside a word. */
const splitsWord = (mask: boolean[], at: number) => at > 0 && at < mask.length && mask[at - 1] === true && mask[at] === true;

/**
 * Checks one quote against the task text. The quote must be one unbroken stretch of the text
 * (after normalization) that starts and ends on word boundaries: "come if it" does not match
 * inside "welcome if it", and "we can" does not match inside "we can't". Punctuation, spaces and
 * the start or end of the text are boundaries. A hyphenated or apostrophe compound (follow-up,
 * can't) counts as one word. It does not check meaning.
 */
export function checkEvidence(taskText: string, evidence: string): EvidenceResult {
  const quote = normalizeQuote(evidence);
  if (quote === "") return { ok: false, reason: "empty" };
  const words = quote.split(" ").length;
  if (words < MIN_WORDS || quote.length < MIN_CHARS) return { ok: false, reason: "too_short" };

  const text = normalize(taskText);
  let from = text.indexOf(quote);
  if (from < 0) return { ok: false, reason: "not_in_task_text" };
  const mask = wordMask(text);
  // Every occurrence is tried: one may split a word while a later one does not.
  while (from >= 0) {
    if (!splitsWord(mask, from) && !splitsWord(mask, from + quote.length)) return { ok: true };
    from = text.indexOf(quote, from + 1);
  }
  return { ok: false, reason: "splits_word" };
}
