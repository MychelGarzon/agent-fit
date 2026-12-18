import { describe, expect, it } from "vitest";
import { checkEvidence, normalize, normalizeQuote } from "../src/evidence.js";

const TASK = "Can you build me an AI agent that keeps an eye on our website and texts me if it goes down? It happens every few weeks.";
const ok = (text: string, quote: string) => checkEvidence(text, quote);

describe("evidence check: accepted", () => {
  it("accepts an exact quote", () => {
    expect(ok(TASK, "texts me if it goes down")).toEqual({ ok: true });
  });

  it("ignores case", () => {
    expect(ok(TASK, "TEXTS ME IF IT GOES DOWN")).toEqual({ ok: true });
    expect(ok("TEXTS ME if it goes down", "texts me if")).toEqual({ ok: true });
  });

  it("ignores extra, odd and line-break whitespace", () => {
    expect(ok(TASK, "texts   me\n\tif it  goes down")).toEqual({ ok: true });
    expect(ok("texts me\n\nif it goes down", "texts me if it")).toEqual({ ok: true });
  });

  it("ignores quote marks and punctuation around the quote", () => {
    expect(ok(TASK, '"texts me if it goes down?"')).toEqual({ ok: true });
    expect(ok(TASK, "'texts me.'")).toEqual({ ok: true });
    expect(ok(TASK, "(texts me if it goes down)")).toEqual({ ok: true });
  });

  it("accepts a quote that is the whole task text", () => {
    expect(ok(TASK, TASK)).toEqual({ ok: true });
  });
});

describe("evidence check: curly and straight quotes and apostrophes are the same", () => {
  it("curly apostrophe in the text, straight in the quote", () => {
    expect(ok("We can\u2019t undo a sent email", "can't undo a sent email")).toEqual({ ok: true });
  });
  it("straight apostrophe in the text, curly in the quote", () => {
    expect(ok("We can't undo a sent email", "can\u2019t undo a sent email")).toEqual({ ok: true });
  });
  it("curly double quotes inside the text", () => {
    expect(ok('They call it \u201Cthe nightly sweep\u201D and it runs', 'it "the nightly sweep" and')).toEqual({ ok: true });
    expect(ok('They call it "the nightly sweep" and it runs', "it \u201Cthe nightly sweep\u201D and")).toEqual({ ok: true });
  });
  it("other apostrophe look-alikes (modifier letter, prime, grave, acute)", () => {
    for (const mark of ["\u02BC", "\u2032", "`", "\u00B4", "\u201B"]) {
      expect(ok(`customers${mark} data is private`, "customers' data is private"), mark).toEqual({ ok: true });
    }
  });
  it("normalize maps them to the same characters", () => {
    expect(normalize("\u2018a\u2019 \u201Cb\u201D")).toBe(`'a' "b"`);
  });
});

describe("evidence check: all dash types are the same", () => {
  const dashes = ["-", "\u2010", "\u2011", "\u2012", "\u2013", "\u2014", "\u2015", "\u2212", "\uFE58", "\uFE63", "\uFF0D"];
  it("each dash type in the text matches a hyphen in the quote, and the reverse", () => {
    for (const d of dashes) {
      expect(ok(`send the follow${d}up email now`, "the follow-up email"), `text has U+${d.charCodeAt(0).toString(16)}`).toEqual({ ok: true });
      expect(ok("send the follow-up email now", `the follow${d}up email`), `quote has U+${d.charCodeAt(0).toString(16)}`).toEqual({ ok: true });
    }
  });
  it("a spaced em dash matches a spaced hyphen", () => {
    expect(ok("pay the invoice \u2014 then archive it", "invoice - then archive")).toEqual({ ok: true });
  });
});

describe("evidence check: Unicode NFKC", () => {
  it("fullwidth letters and digits match their plain forms", () => {
    expect(ok("process \uFF10\uFF11\uFF12 invoices per day", "process 012 invoices")).toEqual({ ok: true });
    expect(ok("process 012 invoices per day", "\uFF50\uFF52\uFF4F\uFF43\uFF45\uFF53\uFF53 012")).toEqual({ ok: true });
  });
  it("a non-breaking space matches a plain space", () => {
    expect(ok("send\u00A0the\u00A0email now", "send the email")).toEqual({ ok: true });
  });
  it("ligatures expand (\uFB01 -> fi)", () => {
    expect(ok("we \uFB01le the reports", "we file the reports")).toEqual({ ok: true });
  });
  it("composed and decomposed accents are the same", () => {
    expect(ok("the caf\u00E9 menu", "the cafe\u0301 menu")).toEqual({ ok: true });
  });
  it("an ellipsis character matches three dots", () => {
    expect(ok("wait\u2026 then send it", "wait... then send")).toEqual({ ok: true });
  });
  it("zero-width characters and the soft hyphen are ignored", () => {
    expect(ok("texts\u200B me if it\u00AD goes down", "texts me if it goes down")).toEqual({ ok: true });
  });
});

describe("evidence check: downgraded", () => {
  it("empty quote", () => {
    expect(ok(TASK, "")).toEqual({ ok: false, reason: "empty" });
  });
  it("quote of only whitespace, quote marks or punctuation counts as empty", () => {
    expect(ok(TASK, "   ")).toEqual({ ok: false, reason: "empty" });
    expect(ok(TASK, '"" . ')).toEqual({ ok: false, reason: "empty" });
  });

  it("quote with one word is too short, even if it is in the text", () => {
    expect(ok(TASK, "website")).toEqual({ ok: false, reason: "too_short" });
    expect(ok(TASK, "texts")).toEqual({ ok: false, reason: "too_short" });
  });
  it("quote with two words but fewer than 8 characters is too short", () => {
    expect(ok(TASK, "me if")).toEqual({ ok: false, reason: "too_short" });
    expect(ok("pay it now", "pay it")).toEqual({ ok: false, reason: "too_short" });
  });
  it("the minimum is exactly 2 words and 8 characters", () => {
    expect(ok(TASK, "texts me")).toEqual({ ok: true }); // 8 characters, 2 words
    expect(ok("a b c d e f g h", "a b c d e f g h")).toEqual({ ok: true });
    expect(ok("texts mx", "texts mx")).toEqual({ ok: true });
    expect(ok("say hello yo", "hello yo")).toEqual({ ok: true });
    expect(ok("go to me", "go to me")).toEqual({ ok: true }); // 3 words, 8 characters
    expect(ok("go to m", "go to m")).toEqual({ ok: false, reason: "too_short" }); // 7 characters
  });
  it("a long single word is still too short (needs 2 words)", () => {
    expect(ok("internationalization", "internationalization")).toEqual({ ok: false, reason: "too_short" });
  });
  it("length is counted after trimming edge punctuation", () => {
    expect(ok("texts me if", '"me if."')).toEqual({ ok: false, reason: "too_short" });
  });

  it("a paraphrase is not in the text", () => {
    expect(ok(TASK, "sends me a text message when the site is down")).toEqual({ ok: false, reason: "not_in_task_text" });
  });
  it("two pieces of the text joined together are not one stretch of the text", () => {
    expect(ok(TASK, "keeps an eye ... texts me")).toEqual({ ok: false, reason: "not_in_task_text" });
    expect(ok(TASK, "keeps an eye texts me")).toEqual({ ok: false, reason: "not_in_task_text" });
  });
  it("a quote in a different word order is not in the text", () => {
    expect(ok(TASK, "goes down if it texts me")).toEqual({ ok: false, reason: "not_in_task_text" });
  });
  it("a quote that is longer than the text is not in the text", () => {
    expect(ok("texts me", "texts me if it goes down")).toEqual({ ok: false, reason: "not_in_task_text" });
  });
  it("a quote from a different task is not in the text", () => {
    expect(ok(TASK, "refund the customer's card")).toEqual({ ok: false, reason: "not_in_task_text" });
  });
});

describe("evidence check: the quote must start and end on word boundaries", () => {
  const splits = { ok: false, reason: "splits_word" };

  it("a quote that starts inside a word does not match", () => {
    expect(ok("we welcome if it helps", "come if it")).toEqual(splits);
    expect(ok("a restart after midnight", "start after midnight")).toEqual(splits);
  });
  it("a quote that ends inside a word does not match", () => {
    expect(ok("we welcomed if you like", "we welcome")).toEqual(splits);
    expect(ok("send the invoices now", "send the invoice")).toEqual(splits);
  });
  it("the example from the review: 'come if' does not match inside 'welcome if' (here it is also too short)", () => {
    expect(ok("you are welcome if you like", "come if")).toEqual({ ok: false, reason: "too_short" });
    expect(ok("you are welcome if you like", "come if you")).toEqual(splits);
  });
  it("a quote that starts and ends on whole words matches", () => {
    expect(ok("you are welcome if you like", "welcome if you")).toEqual({ ok: true });
  });
  it("the start and the end of the text are boundaries", () => {
    expect(ok("send the invoices", "send the invoices")).toEqual({ ok: true });
    expect(ok("send the invoices now", "send the invoices")).toEqual({ ok: true });
    expect(ok("then send the invoices", "send the invoices")).toEqual({ ok: true });
  });
  it("a different split of the same words, each side a whole word, is not affected", () => {
    expect(ok("come if it rains, welcome if it snows", "come if it rains")).toEqual({ ok: true });
  });

  describe("punctuation at the edges counts as a boundary", () => {
    it.each([
      ["a comma after the quote", "Please send the invoices, then archive them.", "send the invoices"],
      ["a period after the quote", "Please send the invoices. Then stop.", "send the invoices"],
      ["a question mark after the quote", "Can you send the invoices? It is urgent.", "send the invoices"],
      ["a semicolon after the quote", "We send the invoices; they pay later.", "send the invoices"],
      ["a colon before the quote", "Task: send the invoices every week", "send the invoices"],
      ["parentheses around the quote", "It runs nightly (send the invoices) and stops.", "send the invoices"],
      ["quote marks around the quote", 'The job says "send the invoices" and waits.', "send the invoices"],
      ["curly quote marks around the quote", "The job says \u201Csend the invoices\u201D and waits.", "send the invoices"],
      ["a slash before the quote", "reads/send the invoices now", "send the invoices"],
      ["a dash with spaces before the quote", "Step one - send the invoices now", "send the invoices"],
      ["an em dash with spaces after the quote", "Send the invoices \u2014 then wait.", "send the invoices"],
      ["a line break after the quote", "Send the invoices\nthen wait", "send the invoices"],
      ["an ellipsis after the quote", "Send the invoices\u2026 maybe later", "send the invoices"],
    ])("%s", (_name, text, quote) => {
      expect(ok(text, quote)).toEqual({ ok: true });
    });

    it("punctuation inside the quote is kept and must match", () => {
      expect(ok("Hello, world; send it now.", "hello, world; send it")).toEqual({ ok: true });
      expect(ok("Hello world send it now.", "hello, world; send it")).toEqual({ ok: false, reason: "not_in_task_text" });
    });
    it("punctuation at the edges of the quote is trimmed, then the words are checked", () => {
      expect(ok("Please send the invoices, then archive them.", '"send the invoices,"')).toEqual({ ok: true });
      expect(ok("Please resend the invoices, then archive them.", '"send the invoices,"')).toEqual(splits);
    });
  });

  describe("apostrophes and hyphens inside a word do not make a boundary", () => {
    it("a quote cannot stop before the 's in can't", () => {
      expect(ok("we can't undo a sent email", "we can")).toEqual({ ok: false, reason: "too_short" });
      expect(ok("then we can't undo it", "then we can")).toEqual(splits);
    });
    it("a quote cannot start after the apostrophe", () => {
      expect(ok("then we can't undo it", "t undo it now")).toEqual({ ok: false, reason: "not_in_task_text" });
      expect(ok("they won't undo it", "t undo it")).toEqual(splits);
    });
    it("the whole contraction matches", () => {
      expect(ok("then we can't undo it", "we can't undo it")).toEqual({ ok: true });
    });
    it("a plural possessive is a boundary, because the apostrophe has a space after it", () => {
      expect(ok("it holds all customers' data safely", "all customers")).toEqual({ ok: true });
      expect(ok("it holds all customers' data safely", "all customers' data")).toEqual({ ok: true });
    });
    it("a quote cannot cut a hyphenated word in half", () => {
      expect(ok("send the follow-up email now", "send the follow")).toEqual(splits);
      expect(ok("send the follow-up email now", "up email now")).toEqual(splits);
      expect(ok("send the follow-up email now", "send the follow-up email")).toEqual({ ok: true });
    });
    it("other dash types and curly apostrophes behave the same way", () => {
      expect(ok("send the follow\u2013up email now", "send the follow")).toEqual(splits);
      expect(ok("then we can\u2019t undo it", "then we can")).toEqual(splits);
      expect(ok("then we can\u2019t undo it", "we can't undo it")).toEqual({ ok: true });
    });
    it("a dash with spaces around it separates words", () => {
      expect(ok("pay it now - then stop", "pay it now")).toEqual({ ok: true });
      expect(ok("pay it now - then stop", "now - then")).toEqual({ ok: true });
    });
  });

  describe("digits, accents and other scripts count as word characters", () => {
    it("a quote cannot stop inside a number", () => {
      expect(ok("process invoices over 500 per day", "invoices over 50")).toEqual(splits);
      expect(ok("process invoices over 500 per day", "invoices over 500")).toEqual({ ok: true });
    });
    it("a quote cannot stop before an accented letter that continues the word", () => {
      expect(ok("open the caf\u00E9s menu", "open the caf\u00E9")).toEqual(splits);
      expect(ok("open the caf\u00E9 menu", "open the caf\u00E9")).toEqual({ ok: true });
    });
    it("a letter plus a combining accent that has no precomposed form stays one character", () => {
      // q + U+0301 has no single-character form, so NFKC leaves the mark separate. It is still part of the word.
      expect(ok("open the baq\u0301 menu", "open the baq")).toEqual(splits);
      expect(ok("open the baq\u0301 menu", "open the baq\u0301")).toEqual({ ok: true });
    });
    it("a precomposed and a decomposed accent give the same result", () => {
      expect(ok("the caf\u00E9s menu", "the cafe\u0301")).toEqual(splits);
      expect(ok("the cafe\u0301s menu", "the caf\u00E9")).toEqual(splits);
    });
    it("a quote that ends right before a symbol is on a boundary", () => {
      expect(ok("costs 50$ per month", "costs 50")).toEqual({ ok: true }); // exactly 8 characters, 2 words
      expect(ok("it costs 50$ per month", "it costs 50")).toEqual({ ok: true });
    });
    it("underscores are word characters, so a quote cannot stop inside an identifier", () => {
      expect(ok("run the sync_orders job nightly", "run the sync")).toEqual(splits);
      expect(ok("run the sync_orders job nightly", "run the sync_orders job")).toEqual({ ok: true });
    });
  });

  describe("every occurrence is tried", () => {
    it("a later occurrence on word boundaries is accepted even if an earlier one splits a word", () => {
      expect(ok("we welcome if it helps. Please come if it suits you.", "come if it")).toEqual({ ok: true });
    });
    it("a quote that only ever appears inside longer words is downgraded", () => {
      expect(ok("we welcome if it helps. Also welcome if it rains.", "come if it")).toEqual(splits);
    });
  });

  it("is checked after normalization: invisible characters and fullwidth letters do not hide a split", () => {
    expect(ok("we wel\u200Bcome if it helps", "come if it")).toEqual(splits);
    expect(ok("we welcome if it helps", "\uFF43\uFF4F\uFF4D\uFF45 if it")).toEqual(splits);
    expect(ok("we welcome if it helps", "\uFF57\uFF45\uFF4C\uFF43\uFF4F\uFF4D\uFF45 if it")).toEqual({ ok: true });
  });

  it("a quote that is not in the text at all is still not_in_task_text, not splits_word", () => {
    expect(ok("we welcome if it helps", "refund the card")).toEqual({ ok: false, reason: "not_in_task_text" });
  });
});

describe("evidence check: known limits", () => {
  it("a real quote that does not support the value is accepted. The check cannot judge meaning.", () => {
    // Imagine the caller sends writes: "none" with this quote. The task texts someone, which is a write.
    // The quote is in the text, so the check accepts it.
    expect(ok(TASK, "texts me if it goes down")).toEqual({ ok: true });
    expect(ok(TASK, "keeps an eye on our website")).toEqual({ ok: true });
  });
  it("text in a script written without spaces has no 2-word quote, so it is always downgraded (safe direction)", () => {
    expect(ok("\u6BCE\u9031\u6708\u66DC\u65E5\u306B\u9001\u308B", "\u6708\u66DC\u65E5\u306B\u9001\u308B")).toEqual({ ok: false, reason: "too_short" });
  });
  it("a caller that supplies its own taskText passes the check with any quote it put there", () => {
    expect(ok("this task never writes anything", "never writes anything")).toEqual({ ok: true });
  });
});

describe("normalize", () => {
  it("is idempotent", () => {
    const s = "  The \u201CCaf\u00E9\u201D \u2014 it\u2019s  OK\u2026  ";
    expect(normalize(normalize(s))).toBe(normalize(s));
  });
  it("normalizeQuote trims edge quote marks and punctuation but not inner ones", () => {
    expect(normalizeQuote(' "don\u2019t send it." ')).toBe("don't send it");
  });
});
