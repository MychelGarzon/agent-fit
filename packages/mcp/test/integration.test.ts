/**
 * Integration tests: a real MCP client (the official SDK client) spawns the built server
 * (dist/index.js) as a separate process and talks to it over stdio.
 * `pnpm test` builds first. The tests fail with a clear message if dist/ is missing.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { RISK_FIELD_INSTRUCTION } from "@agent-fit/core";
import { QuestionsOutputSchema, RecommendOutputSchema } from "../src/recommend.js";

const SERVER = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const TEXT =
  "Can you build me an AI agent that keeps an eye on our website and texts me if it goes down? It happens every few weeks and I only find out when customers complain.";

let client: Client;
let transport: StdioClientTransport;

const profile = (over: Record<string, unknown> = {}) => ({
  stepsKnownInAdvance: "yes",
  judgment: "none",
  nextStepDependsOnResults: "no",
  separableSubtasks: "none",
  writes: "unknown",
  sensitiveData: "unknown",
  outputCheckable: "unknown",
  inputSource: "unknown",
  volumePerDay: "unknown",
  ...over,
});

const call = (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args });
type Structured = { evidenceCheck: { accepted: unknown[]; downgraded: unknown[] } } & Record<string, unknown>;
const structured = (r: Awaited<ReturnType<typeof call>>) => r.structuredContent as Structured;

beforeAll(async () => {
  if (!existsSync(SERVER)) throw new Error(`Build the server first: pnpm --filter @agent-fit/mcp build (missing ${SERVER})`);
  client = new Client({ name: "agent-fit-test-client", version: "0.0.0" });
  transport = new StdioClientTransport({ command: process.execPath, args: [SERVER], stderr: "pipe" });
  await client.connect(transport);
});

afterAll(async () => {
  await client.close();
});

describe("tools list", () => {
  it("exposes exactly two tools, both read-only", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["get_questions", "recommend_approach"]);
    for (const t of tools) {
      expect(t.annotations?.readOnlyHint, t.name).toBe(true);
      expect(t.annotations?.destructiveHint, t.name).toBe(false);
      expect(t.annotations?.openWorldHint, t.name).toBe(false);
    }
  });

  it("both descriptions carry the risk-field instruction, the show-the-quote rule and the trust boundary", async () => {
    const { tools } = await client.listTools();
    for (const t of tools) {
      const d = t.description ?? "";
      expect(d, t.name).toContain(RISK_FIELD_INSTRUCTION);
      expect(d, t.name).toMatch(/show the user each accepted risk value together with its quote, so the user can correct it/i);
      expect(d, t.name).toMatch(/Trust boundary: the caller provides both taskText and the quotes/);
      expect(d, t.name).toMatch(/not a caller that invents the task text/);
    }
  });

  it("both descriptions say when to call them and that the word \"agent\" does not decide the design", async () => {
    const { tools } = await client.listTools();
    for (const t of tools) {
      const d = t.description ?? "";
      expect(d.startsWith("Call this before you choose between a workflow"), t.name).toBe(true);
      expect(d, t.name).toMatch(/a single agent or multiple agents/);
      expect(d, t.name).toMatch(/anything the user calls an "agent" or "assistant", including in n8n or any agent framework/);
      expect(d, t.name).toMatch(/The user's word "agent" does not decide the design/);
      expect(d, t.name).toMatch(/Do not answer the design question from memory/);
    }
  });

  it("recommend_approach tells the caller to ask the user about unknowns and states what the check cannot do", async () => {
    const { tools } = await client.listTools();
    const d = tools.find((t) => t.name === "recommend_approach")?.description ?? "";
    expect(d).toMatch(/Ask the user about unknowns instead of inventing answers/);
    expect(d).toMatch(/needs_info/);
    expect(d).toMatch(/cannot judge whether the quote supports the value/);
    expect(d).toMatch(/starts or ends in the middle of a word/);
    expect(d).toMatch(/real quote paired with a wrong value is accepted/);
    expect(d).toMatch(/Read-only/);
  });

  it("the descriptions name the agent step and explain the tool loop field", async () => {
    const { tools } = await client.listTools();
    const get = (n: string) => tools.find((t) => t.name === n)?.description ?? "";
    for (const t of tools) expect(t.description, t.name).toMatch(/a workflow with one agent step/);
    expect(get("get_questions")).toMatch(/answer stepsKnownInAdvance for the steps around it/);
    expect(get("recommend_approach")).toMatch(/workflow_with_agent_step/);
    expect(get("recommend_approach")).toMatch(/couldChangeApproachTo, ask it first/);
  });

  it("get_questions tells the caller not to invent answers", async () => {
    const { tools } = await client.listTools();
    const d = tools.find((t) => t.name === "get_questions")?.description ?? "";
    expect(d).toMatch(/Do not invent answers/);
    expect(d).toMatch(/"unknown"/);
  });

  it("recommend_approach has an input schema that requires taskText and a profile", async () => {
    const { tools } = await client.listTools();
    const schema = tools.find((t) => t.name === "recommend_approach")?.inputSchema as { required?: string[] };
    expect(schema.required).toEqual(expect.arrayContaining(["taskText", "profile"]));
  });
});

describe("get_questions", () => {
  it("returns the questionnaire, valid against its output schema", async () => {
    const r = await call("get_questions");
    expect(r.isError).toBeFalsy();
    const out = QuestionsOutputSchema.parse(structured(r));
    expect(out.questions).toHaveLength(10);
    expect(out.riskFieldInstruction).toBe(RISK_FIELD_INSTRUCTION);
    // The text block mirrors the structured content for clients that ignore structuredContent.
    const text = (r.content as { type: string; text: string }[])[0]?.text ?? "";
    expect(JSON.parse(text)).toEqual(structured(r));
  });
});

describe("recommend_approach", () => {
  it("returns an approach, the evidence it accepted and no downgrades for a real quote", async () => {
    const r = await call("recommend_approach", {
      taskText: TEXT,
      profile: profile({ writes: { value: "irreversible", evidence: "texts me if it goes down" } }),
    });
    expect(r.isError).toBeFalsy();
    const out = RecommendOutputSchema.parse(structured(r));
    expect(out.recommendation.approach).toBe("workflow");
    expect(out.evidenceCheck.accepted).toEqual([{ field: "writes", value: "irreversible", evidence: "texts me if it goes down" }]);
    expect(out.evidenceCheck.downgraded).toEqual([]);
  });

  it("accepts a call written for 0.1.0 (no toolLoopInOneStep), keeps its approach and offers the new question", async () => {
    const r = await call("recommend_approach", { taskText: TEXT, profile: profile({ judgment: "bounded" }) });
    expect(r.isError).toBeFalsy();
    const { recommendation } = RecommendOutputSchema.parse(structured(r));
    if (recommendation.approach === "needs_info") throw new Error("expected a decision");
    expect(recommendation.approach).toBe("workflow_with_llm_step");
    expect(recommendation.openQuestions.at(-1)).toMatchObject({ field: "toolLoopInOneStep", assumed: "no", couldChangeApproachTo: "workflow_with_agent_step" });
  });

  it("returns workflow_with_agent_step when one step needs a tool loop", async () => {
    const r = await call("recommend_approach", { taskText: TEXT, profile: profile({ judgment: "bounded", toolLoopInOneStep: "yes" }) });
    const { recommendation } = RecommendOutputSchema.parse(structured(r));
    expect(recommendation.approach).toBe("workflow_with_agent_step");
  });

  it("downgrades an invented quote and returns provisional guardrails and an open question", async () => {
    const r = await call("recommend_approach", {
      taskText: TEXT,
      profile: profile({ writes: { value: "none", evidence: "it only reads data and never sends anything" } }),
    });
    const out = RecommendOutputSchema.parse(structured(r));
    expect(out.evidenceCheck.downgraded).toEqual([
      expect.objectContaining({ field: "writes", claimedValue: "none", reason: "not_in_task_text" }),
    ]);
    if (out.recommendation.approach === "needs_info") throw new Error("expected a decision");
    expect(out.recommendation.provisional.length).toBeGreaterThan(0);
    expect(out.recommendation.openQuestions.map((q) => q.field)).toContain("writes");
  });

  it("downgrades a quote that starts in the middle of a word, over the wire", async () => {
    const r = await call("recommend_approach", {
      taskText: "We welcome if it helps. Please text me when the site goes down.",
      profile: profile({ writes: { value: "irreversible", evidence: "come if it helps" } }),
    });
    expect(structured(r).evidenceCheck.accepted).toEqual([]);
    expect(structured(r).evidenceCheck.downgraded).toEqual([expect.objectContaining({ field: "writes", reason: "splits_word" })]);
  });

  it("matches a quote across case, whitespace and curly apostrophes over the wire", async () => {
    const r = await call("recommend_approach", {
      taskText: "We can\u2019t undo a sent email. Please  automate\nit.",
      profile: profile({ writes: { value: "irreversible", evidence: "CAN'T UNDO a sent EMAIL" } }),
    });
    expect(structured(r).evidenceCheck.accepted).toHaveLength(1);
  });

  it("returns needs_info with questions when structural fields are unknown", async () => {
    const r = await call("recommend_approach", {
      taskText: "We get a lot of supplier invoices and want to use AI to deal with them faster.",
      profile: profile({ stepsKnownInAdvance: "unknown", judgment: "unknown", nextStepDependsOnResults: "unknown", separableSubtasks: "unknown" }),
    });
    const out = RecommendOutputSchema.parse(structured(r));
    expect(out.recommendation.approach).toBe("needs_info");
    if (out.recommendation.approach !== "needs_info") return;
    expect(out.recommendation.questions.map((q) => q.field)).toContain("judgment");
  });

  it("is deterministic: the same call twice gives the same result", async () => {
    const args = { taskText: TEXT, profile: profile() };
    expect(structured(await call("recommend_approach", args))).toEqual(structured(await call("recommend_approach", args)));
  });

  it("rejects a risk field sent without evidence, and keeps serving afterwards", async () => {
    const bad = await call("recommend_approach", { taskText: TEXT, profile: profile({ writes: "irreversible" }) });
    expect(bad.isError).toBe(true);
    const text = (bad.content as { text: string }[])[0]?.text ?? "";
    expect(text.length).toBeGreaterThan(0);
    const good = await call("get_questions");
    expect(good.isError).toBeFalsy();
  });

  it("rejects missing arguments and unknown keys", async () => {
    expect((await call("recommend_approach", {})).isError).toBe(true);
    expect((await call("recommend_approach", { taskText: TEXT, profile: profile(), extra: true })).isError).toBe(true);
  });
});

describe("process", () => {
  it("exits when the client closes its end", async () => {
    const c = new Client({ name: "short-lived", version: "0.0.0" });
    const t = new StdioClientTransport({ command: process.execPath, args: [SERVER], stderr: "pipe" });
    await c.connect(t);
    const pid = t.pid;
    expect(pid).toBeTypeOf("number");
    await c.close();
    await new Promise((resolve) => setTimeout(resolve, 500));
    let alive = true;
    try {
      process.kill(pid as number, 0);
    } catch {
      alive = false;
    }
    expect(alive).toBe(false);
  });
});
