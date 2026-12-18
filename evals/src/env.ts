import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

/**
 * Read settings from the repo's .env file only, so values exported in the shell are never
 * used by accident. Secrets read here are never printed.
 */
export function readDotEnv(): Record<string, string | undefined> {
  const path = new URL("../../.env", import.meta.url);
  if (!existsSync(path)) {
    throw new Error("No .env file at the repo root. Copy .env.example to .env and fill it in.");
  }
  return parseEnv(readFileSync(path, "utf8"));
}

export function required(env: Record<string, string | undefined>, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`.env has no ${name} value.`);
  return value;
}
