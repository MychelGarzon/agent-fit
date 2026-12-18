/**
 * Tries the built server with two example calls, using the official MCP client over stdio.
 * Prints a short summary. It does not touch Claude Code.
 *
 *   pnpm --filter @agent-fit/mcp build
 *   node packages/mcp/scripts/try.ts
 */
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const server = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const client = new Client({ name: "agent-fit-try", version: "0.0.0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [server], stderr: "pipe" }));

// Call 1: get_questions. No arguments.
const q = (await client.callTool({ name: "get_questions", arguments: {} })).structuredContent as {
  questions: { field: string; kind: string; needsEvidence: boolean }[];
};
console.log("Call 1: get_questions");
for (const x of q.questions) console.log(`  ${x.field.padEnd(26)} ${x.kind}${x.needsEvidence ? ", needs evidence" : ""}`);

// Call 2: recommend_approach. One risk field has a real quote, one has an invented quote.
const taskText =
  "Can you build me an AI agent that keeps an eye on our website and texts me if it goes down? It happens every few weeks.";
const args = {
  taskText,
  profile: {
    stepsKnownInAdvance: "yes",
    judgment: "none",
    nextStepDependsOnResults: "no",
    separableSubtasks: "none",
    writes: { value: "irreversible", evidence: "texts me if it goes down" }, // a real quote
    sensitiveData: { value: "none", evidence: "no personal data is involved" }, // not in the text
    outputCheckable: "unknown",
    inputSource: "unknown",
    volumePerDay: "unknown",
  },
};
const out = (await client.callTool({ name: "recommend_approach", arguments: args })).structuredContent as {
  recommendation: { approach: string; provisional?: string[]; openQuestions?: { field: string; assumed: string }[] };
  evidenceCheck: { accepted: { field: string; value: string; evidence: string }[]; downgraded: { field: string; reason: string }[] };
};
console.log("\nCall 2: recommend_approach");
console.log(`  approach: ${out.recommendation.approach}`);
for (const a of out.evidenceCheck.accepted) console.log(`  accepted:   ${a.field} = ${a.value}  (quote: "${a.evidence}")`);
for (const d of out.evidenceCheck.downgraded) console.log(`  downgraded: ${d.field} (${d.reason})`);
console.log(`  provisional guardrail items: ${out.recommendation.provisional?.length ?? 0}`);
for (const o of out.recommendation.openQuestions ?? []) console.log(`  open question: ${o.field} (assumed ${o.assumed})`);

await client.close();
