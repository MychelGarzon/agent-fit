/**
 * Collects holdout posts by the rule in evals/holdout-v0.2/COLLECTION-RULE.md. No model, no API key.
 *
 *   node src/hybrid/collect.ts --stage 1
 *   node src/hybrid/collect.ts --stage 2
 *
 * Writes posts.json (link, date, stage), hashes.json, and the text of each first message to local/,
 * which git ignores. Prints counts only, never a title or a text, so whoever runs it stays blind.
 * One request every two seconds, no retries. Nothing is written unless the whole stage worked.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { USER_AGENT, htmlToText } from "../fetch-holdout.ts";
import { loadHoldout } from "../holdout.ts";
import { DIR, PostsSchema, loadPassBar, type Post, type PostsFile } from "./spec.ts";

export const RULE = {
  host: "https://community.n8n.io",
  category: "Help me Build my Workflow",
  from: "2026-06-01",
  to: "2026-11-30",
  searches: ["keep searching until", "retry until", "check the result and try again", "search multiple sources", "find missing information"],
  perSearch: 14,
} as const;
const MAX_PAGES = 200;

export type GetJson = (path: string) => Promise<unknown>;
interface Topic {
  id: number;
  slug: string;
  created_at: string;
  pinned?: boolean;
  category_id?: number;
}
export interface Found {
  topic: number;
  url: string;
  created: string;
}

const day = (t: Topic) => t.created_at.slice(0, 10);
const inWindow = (t: Topic) => day(t) >= RULE.from && day(t) <= RULE.to;
const newestFirst = (a: Topic, b: Topic) => b.created_at.localeCompare(a.created_at) || b.id - a.id;
const found = (t: Topic): Found => ({ topic: t.id, url: `${RULE.host}/t/${t.slug}/${t.id}`, created: day(t) });
export const topicOf = (url: string) => Number(/\/(\d+)\/?$/.exec(new URL(url).pathname)?.[1]);

async function category(get: GetJson): Promise<{ id: number; slug: string }> {
  const { categories } = (await get("/site.json")) as { categories: { id: number; name: string; slug: string }[] };
  const c = categories.find((x) => x.name.trim().toLowerCase() === RULE.category.toLowerCase());
  if (!c) throw new Error(`The forum has no category called "${RULE.category}". Stopped.`);
  return c;
}

/** Stage 1: topics by creation date, newest first, inside the window. */
export async function stage1(get: GetJson, skip: ReadonlySet<number>, max: number): Promise<Found[]> {
  const c = await category(get);
  const topics = new Map<number, Topic>();
  for (let page = 0; page < MAX_PAGES; page++) {
    const { topic_list } = (await get(`/c/${c.slug}/${c.id}/l/latest.json?order=created&ascending=false&page=${page}`)) as { topic_list: { topics: Topic[] } };
    const normal = topic_list.topics.filter((t) => !t.pinned);
    for (const t of normal) if (inWindow(t) && !skip.has(t.id)) topics.set(t.id, t);
    if (topic_list.topics.length === 0 || normal.some((t) => day(t) < RULE.from) || topics.size >= max) break;
  }
  return [...topics.values()].sort(newestFirst).slice(0, max).map(found);
}

/** Stage 2: the fixed searches, in order, each with its newest topics that are not already in the set. */
export async function stage2(get: GetJson, skip: ReadonlySet<number>, max: number): Promise<Found[]> {
  const c = await category(get);
  const out: Found[] = [];
  const seen = new Set(skip);
  const before = new Date(Date.parse(RULE.to) + 86_400_000).toISOString().slice(0, 10);
  for (const words of RULE.searches) {
    const topics = new Map<number, Topic>();
    for (let page = 1; page < MAX_PAGES; page++) {
      const q = `${words} #${c.slug} in:first after:${RULE.from} before:${before} order:latest_topic`;
      const r = (await get(`/search.json?q=${encodeURIComponent(q)}&page=${page}`)) as {
        topics?: Topic[];
        grouped_search_result?: { more_full_page_results?: boolean | null };
      };
      for (const t of r.topics ?? []) if (inWindow(t) && !t.pinned && t.category_id === c.id) topics.set(t.id, t);
      if (!r.topics?.length || !r.grouped_search_result?.more_full_page_results) break;
    }
    const fresh = [...topics.values()].filter((t) => !seen.has(t.id)).sort(newestFirst).slice(0, RULE.perSearch);
    for (const t of fresh) {
      seen.add(t.id);
      out.push(found(t));
    }
  }
  return out.slice(0, max);
}

/** The first message of a topic as plain text, with the same conversion as v0.1. */
export async function firstMessage(get: GetJson, topic: number): Promise<{ text: string; raw: string }> {
  const json = (await get(`/t/${topic}.json`)) as { post_stream?: { posts?: { cooked?: string }[] } };
  const raw = json.post_stream?.posts?.[0]?.cooked;
  if (typeof raw !== "string") throw new Error(`Topic ${topic}: no first message in the response. Stopped.`);
  return { text: htmlToText(raw), raw };
}

export const number = (posts: readonly Found[], start: number, stage: 1 | 2): Post[] =>
  posts.map((p, i) => ({ id: `p${String(start + i + 1).padStart(3, "0")}`, url: p.url, created: p.created, stage }));

let last = 0;
const getJson: GetJson = async (path) => {
  await new Promise((r) => setTimeout(r, Math.max(0, last + 2000 - Date.now())));
  last = Date.now();
  const res = await fetch(RULE.host + path, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } });
  if (res.status !== 200) throw new Error(`HTTP ${res.status} from the forum. Stopped, nothing was written.`);
  return res.json();
};

async function main() {
  const stage = Number(process.argv[process.argv.indexOf("--stage") + 1]);
  if (stage !== 1 && stage !== 2) {
    console.error("Use --stage 1 or --stage 2.");
    process.exit(2);
  }
  const bar = loadPassBar();
  const postsUrl = new URL("posts.json", DIR);
  const hashesUrl = new URL("hashes.json", DIR);
  if (existsSync(new URL("frozen-v0.2.json", DIR))) throw new Error("The holdout is frozen. No more posts.");
  const file: PostsFile = existsSync(postsUrl) ? PostsSchema.parse(JSON.parse(readFileSync(postsUrl, "utf8"))) : { collected: [], posts: [] };
  if (file.collected.some((c) => c.stage === stage)) throw new Error(`Stage ${stage} was already collected. It runs once.`);
  if (stage === 2 && file.collected.length === 0) throw new Error("Collect and label stage 1 first.");

  const skip = new Set([...loadHoldout().map((c) => topicOf(c.source_url)), ...file.posts.map((p) => topicOf(p.url))]);
  const max = stage === 1 ? bar.maxPostsStage1 : bar.maxPostsTotal - file.posts.length;
  const posts = number(await (stage === 1 ? stage1 : stage2)(getJson, skip, max), file.posts.length, stage);
  const texts: { id: string; text: string; raw: string }[] = [];
  for (const p of posts) texts.push({ id: p.id, ...(await firstMessage(getJson, topicOf(p.url))) });

  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  const at = new Date().toISOString();
  const local = fileURLToPath(new URL("local/", DIR));
  mkdirSync(local, { recursive: true });
  for (const t of texts) writeFileSync(`${local}${t.id}.txt`, t.text);
  const old = existsSync(hashesUrl) ? (JSON.parse(readFileSync(hashesUrl, "utf8")) as unknown[]) : [];
  const hashes = [...old, ...texts.map((t) => ({ id: t.id, sha256: sha(t.text), raw_sha256: sha(t.raw), fetched_at: at, chars: t.text.length }))];
  writeFileSync(hashesUrl, JSON.stringify(hashes, null, 2) + "\n");
  const next: PostsFile = { collected: [...file.collected, { stage, at }], posts: [...file.posts, ...posts] };
  writeFileSync(postsUrl, JSON.stringify(PostsSchema.parse(next), null, 2) + "\n");
  console.log(`Stage ${stage}: ${posts.length} posts. Total: ${next.posts.length}. No titles or texts are printed on purpose.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
