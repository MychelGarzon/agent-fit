#!/usr/bin/env node
/**
 * agent-fit MCP server over stdio.
 * stdout carries the protocol. Anything for humans goes to stderr.
 */
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { SERVER_NAME, SERVER_VERSION, createServer } from "./server.js";

serveStdio(createServer, {
  onerror: (error) => console.error(`[${SERVER_NAME}] ${error.message}`),
});
console.error(`[${SERVER_NAME}] ${SERVER_VERSION} ready on stdio`);
