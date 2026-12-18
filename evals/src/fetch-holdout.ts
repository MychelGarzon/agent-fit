/**
 * Fetches the full opening post of each holdout case into evals/holdout/local/<id>.txt, so the
 * evals can later run on the same text the labellers read. The text is the forum authors' and is
 * never committed (evals/holdout/local/ is git-ignored). Only hashes.json is committed: it holds
 * the SHA-256 of each file (sha256) and of the raw cooked HTML it came from (raw_sha256), and no post text.
 *
 *   pnpm eval:fetch-holdout
 *
 * Takes only posts[0].cooked of each topic's .json. Replies are ignored. One request every two
 * seconds. Any status other than 200 stops the run with the case id and the status; there are no
 * retries. hashes.json is written only when all cases were fetched.
 */
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadHoldout } from "./holdout.ts";

export const USER_AGENT = "agent-fit-evals, personal research";
const DELAY_MS = 2000;

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e.startsWith("#x") || e.startsWith("#X")) return String.fromCodePoint(parseInt(e.slice(2), 16));
    if (e.startsWith("#")) return String.fromCodePoint(parseInt(e.slice(1), 10));
    return NAMED[e.toLowerCase()] ?? m;
  });
}

/**
 * Converts Discourse "cooked" HTML to plain text. Keeps line breaks and bullet points, drops images
 * and quoted blocks, keeps link text and code text. Does not summarize or edit the words.
 */
export function htmlToText(html: string): string {
  let s = html;
  s = s.replace(/<blockquote\b[\s\S]*?<\/blockquote>/gi, "");
  s = s.replace(/<aside\b[^>]*class="[^"]*quote[^"]*"[\s\S]*?<\/aside>/gi, "");
  s = s.replace(/<div class="lightbox-wrapper">[\s\S]*?<\/div>\s*<\/div>|<div class="lightbox-wrapper">[\s\S]*?<\/a>\s*<\/div>/gi, "");
  s = s.replace(/<img\b[^>]*>/gi, "");
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<li\b[^>]*>/gi, "\n- ");
  s = s.replace(/<\/(p|div|ul|ol|pre|h[1-6]|tr|table)>/gi, "\n\n");
  s = s.replace(/<(p|div|ul|ol|pre|h[1-6]|tr|table)\b[^>]*>/gi, "\n");
  s = s.replace(/<[^>]+>/g, "");
  s = decodeEntities(s);
  return (
    s
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim() + "\n"
  );
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const cases = loadHoldout();
  const dir = fileURLToPath(new URL("../holdout/local/", import.meta.url));
  mkdirSync(dir, { recursive: true });
  const hashes: { id: string; sha256: string; raw_sha256: string; fetched_at: string; chars: number }[] = [];

  for (const [i, c] of cases.entries()) {
    if (i > 0) await sleep(DELAY_MS);
    const res = await fetch(`${c.source_url}.json`, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } });
    if (res.status !== 200) {
      console.error(`${c.id}: HTTP ${res.status} for ${c.source_url}.json. Stopped. ${hashes.length} of ${cases.length} fetched; hashes.json not written.`);
      process.exit(1);
    }
    const json = (await res.json()) as { post_stream?: { posts?: { cooked?: string }[] } };
    const cooked = json.post_stream?.posts?.[0]?.cooked;
    if (typeof cooked !== "string") {
      console.error(`${c.id}: no post_stream.posts[0].cooked in the response. Stopped.`);
      process.exit(1);
    }
    const text = htmlToText(cooked);
    writeFileSync(`${dir}${c.id}.txt`, text);
    hashes.push({
      id: c.id,
      sha256: createHash("sha256").update(text).digest("hex"),
      raw_sha256: createHash("sha256").update(cooked).digest("hex"),
      fetched_at: new Date().toISOString(), chars: text.length,
    });
    console.log(`${c.id}  ${text.length} chars  ${JSON.stringify(text.slice(0, 80))}`);
  }

  writeFileSync(fileURLToPath(new URL("../holdout/hashes.json", import.meta.url)), JSON.stringify(hashes, null, 2) + "\n");
  console.log(`Wrote hashes.json for ${hashes.length} cases.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
