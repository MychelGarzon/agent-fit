# Privacy

agent-fit runs on your machine as a local MCP server over stdio.

- It makes no network requests and has no telemetry or analytics.
- It reads only the text your client passes to its tools (the task description and answers to its questions). It also reads its own package.json to report its version.
- It does not read your files, environment variables or credentials, and it does not store anything.
- It writes only short status lines to stderr (a ready message and error messages).

The evals in this repository call an LLM provider, but they are development tools. They are not part of the plugin or the npm package and do not run when you use the plugin.

Questions: open an issue at https://github.com/MychelGarzon/agent-fit/issues.
