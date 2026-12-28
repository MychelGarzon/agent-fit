# MCP server setup

The agent-fit MCP server lets an AI assistant ask you the right questions about a task, then
recommend the simplest design that can do it. It has two read-only tools. It makes no network
calls and calls no model.

| Tool | What it does |
|---|---|
| `get_questions` | Returns the questionnaire: one question per field, with short guidance. |
| `recommend_approach` | Takes the task text and a profile. Returns an approach, or the questions still open. |

## Quick install

You need Node 20 or later. Add the published package to Claude Code:

```sh
claude mcp add agent-fit -- npx -y agent-fit-mcp
```

Then skip to "4. What the assistant should do". Sections 1 to 3 below are the route from source.

### Install as a Claude Code plugin

```bash
claude plugin marketplace add MychelGarzon/agent-fit
claude plugin install agent-fit@agent-fit
```

The plugin starts the server with npx (pinned to `agent-fit-mcp@0.2.1`). Nothing leaves your machine.

## From source

### 1. Build

You need Node 20 or later (the repo pins 24 in `.nvmrc`) and pnpm.

```sh
pnpm install
pnpm build
```

This builds `packages/core` first, then `packages/mcp`. The server entry point is
`packages/mcp/dist/index.js`.

### 2. Try it without Claude Code

```sh
node packages/mcp/scripts/try.ts
```

It starts the built server as a child process, makes two calls with the official MCP client and
prints a summary. Expected output:

```
Call 1: get_questions
  stepsKnownInAdvance        structural
  ...
  writes                     risk, needs evidence
  ...

Call 2: recommend_approach
  approach: workflow
  accepted:   writes = irreversible  (quote: "texts me if it goes down")
  downgraded: sensitiveData (not_in_task_text)
  provisional guardrail items: 5
  open question: sensitiveData (assumed both)
```

The two calls, as tool arguments:

1. `get_questions` takes no arguments.
2. `recommend_approach`:

```json
{
  "taskText": "Can you build me an AI agent that keeps an eye on our website and texts me if it goes down? It happens every few weeks.",
  "profile": {
    "stepsKnownInAdvance": "yes",
    "judgment": "none",
    "nextStepDependsOnResults": "no",
    "separableSubtasks": "none",
    "writes": { "value": "irreversible", "evidence": "texts me if it goes down" },
    "sensitiveData": { "value": "none", "evidence": "no personal data is involved" },
    "outputCheckable": "unknown",
    "inputSource": "unknown",
    "volumePerDay": "unknown"
  }
}
```

The `writes` quote is in the text, so it is accepted. The `sensitiveData` quote is not in the
text, so that field is treated as `unknown` and gets the strictest guardrails.

### 3. Add it to Claude Code

Use an absolute path. Options go before the server name, and `--` separates them from the command:

```sh
claude mcp add --transport stdio agent-fit -- node /absolute/path/to/agent-fit/packages/mcp/dist/index.js
```

Check it and use it:

```sh
claude mcp list              # shows agent-fit and whether it connected
claude mcp get agent-fit     # details for one server
```

Inside Claude Code, run `/mcp` to see its status and tools. The tools appear as
`mcp__agent-fit__get_questions` and `mcp__agent-fit__recommend_approach`.

To remove it:

```sh
claude mcp remove agent-fit
```

#### Scope

| Flag | Who can use it | Stored in |
|---|---|---|
| (none) or `--scope local` | You, in the current project | `~/.claude.json` |
| `--scope user` | You, in every project | `~/.claude.json` |
| `--scope project` | Everyone on the project | `.mcp.json` in the project root, meant to be committed. Claude Code asks for approval before using it. |

A project-scoped entry looks like this. Use your own path:

```json
{
  "mcpServers": {
    "agent-fit": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/agent-fit/packages/mcp/dist/index.js"]
    }
  }
}
```

The `claude mcp add` syntax above is from the current Claude Code MCP docs
(https://code.claude.com/docs/en/mcp). The docs do not say that stdio is the default transport, so
the command passes `--transport stdio` explicitly.

## 4. What the assistant should do

The tool descriptions tell the assistant to:

- ask you about anything unknown, instead of inventing an answer;
- answer a risk field (`writes`, `sensitiveData`, `outputCheckable`, `inputSource`) only if you
  stated it, with an exact quote from your words;
- show you each accepted risk value with its quote, so you can correct it;
- ask you the open questions in the result.

See [mcp-design-notes.md](mcp-design-notes.md) for how the evidence check works and what it cannot do.

## 5. Make Claude call it

Other connected tools can tell Claude to build an agent as soon as you say "agent". For example,
an n8n server routes "build me an agent" straight to its agent builder. The tool descriptions
ask Claude to call agent-fit first, but two more steps make that reliable.

**The skill.** [`skills/agent-fit/SKILL.md`](../skills/agent-fit/SKILL.md) tells Claude to run
agent-fit whenever you ask what to build, or ask for an agent, assistant or automation; to ask
you about unknown fields; to show you the quotes; and not to build until you have seen the
recommendation. Claude Code loads skills from `.claude/skills/` in a project or from
`~/.claude/skills/`, not from `skills/`, so link or copy it there:

```sh
# every project on this machine
mkdir -p ~/.claude/skills
ln -s /absolute/path/to/agent-fit/skills/agent-fit ~/.claude/skills/agent-fit

# or one project only
mkdir -p .claude/skills
cp -R /absolute/path/to/agent-fit/skills/agent-fit .claude/skills/
```

Run `/reload-skills` if it does not appear. You can also call it by hand with `/agent-fit`.

**A line in CLAUDE.md.** Add this to the project's `CLAUDE.md`, or to `~/.claude/CLAUDE.md` for
every project:

```
Before building any agent or workflow, call the agent-fit tool and follow its recommendation.
```

## Troubleshooting

- **Server shows as failed:** run `node packages/mcp/dist/index.js` by hand. It should print
  `[agent-fit] 0.2.0 ready on stdio` (or your version) to stderr and then wait. If the file is missing, run `pnpm build`.
- **Nothing happens when I run it by hand:** that is normal. It waits for an MCP client on stdin.
- **Logs:** the server writes to stderr only. stdout carries the protocol, so do not add `console.log`.
