import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Issue #7: after building from a recommendation, the skill reports every guardrail with a status and its enforcer. */
const skill = readFileSync(new URL("../../../skills/agent-fit/SKILL.md", import.meta.url), "utf8");
const step = (n: number) => {
  const m = new RegExp(`^${n}\\. [\\s\\S]*?(?=^\\d+\\. |^\\S|^$\\n^[^ |])`, "m").exec(skill);
  return m?.[0] ?? "";
};
const report = step(7);

describe("skill: guardrail report", () => {
  it("keeps its frontmatter with name and description", () => {
    expect(skill).toMatch(/^---\nname: agent-fit\ndescription: .+\n---\n/);
  });

  it("has a step 7 after the build step (6) that runs when the build is finished", () => {
    expect(step(6)).toMatch(/Do not start building until the user has seen the recommendation/);
    expect(report).toMatch(/^7\. When the build is finished, report the guardrails\./);
    expect(skill.indexOf("\n6. ")).toBeLessThan(skill.indexOf("\n7. "));
  });

  it("covers every item of guardrails, humanApproval and failurePaths, with none skipped, and leaves out metrics", () => {
    for (const key of ["`guardrails`", "`humanApproval`", "`failurePaths`"]) expect(report).toContain(key);
    expect(report).toMatch(/every item/);
    expect(report).toMatch(/none skipped/);
    expect(report).toMatch(/Do not report metrics\./);
  });

  it("defines the three statuses and asks for the enforcing node or code", () => {
    expect(report).toMatch(/\*\*done\*\*: a node or code enforces it on every path\. Name it\./);
    expect(report).toMatch(/\*\*partly done\*\*: .*Say what is missing\./);
    expect(report).toMatch(/\*\*not done\*\*: nothing enforces it\. Write "none" as the enforcer and give the reason\./);
    expect(report).toMatch(/an n8n node by its name, or a file and function/);
  });

  it("counts a prompt instruction alone as partly done, and never lets an item without an enforcer be done", () => {
    expect(report).toMatch(/A prompt instruction alone is\s+always partly done, never done\./);
    expect(report).toMatch(/An item with no enforcing node or code is never done\./);
  });

  it("marks provisional items and conditional items that do not apply", () => {
    expect(report).toContain("`provisional`");
    expect(report).toMatch(/"If" or "Where"/);
    expect(report).toMatch(/does not apply/);
  });

  it("shows an example table with one row per status", () => {
    expect(report).toMatch(/\| Guardrail \| Status \| Enforced by \|/);
    for (const s of ["| done |", "| partly done", "| not done"]) expect(report).toContain(s);
  });

  it("names n8n enforcers and says a system prompt line is only partly done", () => {
    const n8n = skill.slice(skill.indexOf("## If the user builds in n8n"));
    expect(n8n).toMatch(/guardrail report in step 7/);
    expect(n8n).toMatch(/system\s+prompt is a prompt instruction, so it counts as partly done/);
  });
});
