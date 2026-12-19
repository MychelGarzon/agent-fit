// Builds the publishable package: one bundled dist/index.js with @agent-fit/core inlined,
// only. Run through "pnpm build:publish" (also runs on npm pack and npm publish).
import { build } from "esbuild";
import { chmodSync, rmSync } from "node:fs";

rmSync("dist", { recursive: true, force: true });

// This package is a command line server only, so there is no library entry and no type files to ship.
// The bin: bundle core into it. The MCP SDK and zod stay external (normal dependencies).
await build({
  entryPoints: ["src/index.ts"],
  outfile: "dist/index.js",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  external: ["@modelcontextprotocol/server", "@modelcontextprotocol/server/*", "zod"],
  allowOverwrite: true,
  logLevel: "warning",
});
chmodSync("dist/index.js", 0o755);
