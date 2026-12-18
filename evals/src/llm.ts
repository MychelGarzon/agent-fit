/**
 * The only file that knows which LLM provider the evals use.
 * To switch providers, rewrite this file. The eval logic only calls complete().
 *
 * Provider: Google Gemini, via the official @google/genai SDK (models.generateContent).
 * Settings: model defaults, with one exception: maxOutputTokens is set to the model's own
 * maximum (outputTokenLimit, read from the API), so thinking tokens cannot cut off the answer.
 * Thinking level, temperature and everything else are left at the model's defaults, unless the
 * caller passes CompleteOptions (a system prompt, a temperature, a JSON schema for the answer).
 * With no options the request is exactly what it was before options existed.
 */
import { setTimeout as sleep } from "node:timers/promises";
import { ApiError, GoogleGenAI } from "@google/genai";
import { readDotEnv, required } from "./env.ts";

export type CallStatus = "ok" | "blocked" | "truncated" | "error";

export interface Completion {
  status: CallStatus;
  text: string;
  /** Why the call was blocked, truncated or failed. Never contains the key. */
  detail?: string;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  /** 429 retries used for this call (0 to MAX_RETRIES). */
  retries: number;
}

/** Optional extras for one call. All are left out of the request when not given. */
export interface CompleteOptions {
  /** Sent as the system instruction. The prompt argument is then only the user message. */
  system?: string;
  temperature?: number;
  /** A JSON schema. The model is asked to answer with JSON of this shape. */
  jsonSchema?: unknown;
}

export const PROVIDER = "Google Gemini API (@google/genai, models.generateContent)";
const MAX_RETRIES = 3;

interface Settings {
  apiKey: string;
  model: string;
  delayMs: number;
}

let settings: Settings | undefined;
let client: GoogleGenAI | undefined;
let lastCallAt = 0;
let outputLimit: number | undefined;

function load(): Settings {
  if (!settings) {
    const env = readDotEnv();
    settings = {
      apiKey: required(env, "GEMINI_API_KEY"),
      model: required(env, "GEMINI_MODEL"),
      delayMs: Number(env.GEMINI_DELAY_MS?.trim() || 5000),
    };
    if (!Number.isFinite(settings.delayMs) || settings.delayMs < 0) throw new Error("GEMINI_DELAY_MS must be a number >= 0");
  }
  return settings;
}

/** Model and pacing from .env. The key stays private to this file. */
export function config(): { model: string; delayMs: number } {
  const { model, delayMs } = load();
  return { model, delayMs };
}

function ai(): GoogleGenAI {
  client ??= new GoogleGenAI({ apiKey: load().apiKey });
  return client;
}

/** Fails fast if the configured model ID does not exist for this key. Not a generation call. */
export async function checkModel(): Promise<{ name: string; outputTokenLimit: number }> {
  const m = await ai().models.get({ model: config().model });
  if (!m.supportedActions?.includes("generateContent")) throw new Error(`${config().model} does not support generateContent`);
  if (!m.outputTokenLimit) throw new Error(`The API reported no outputTokenLimit for ${config().model}`);
  outputLimit = m.outputTokenLimit;
  return { name: m.name ?? config().model, outputTokenLimit: m.outputTokenLimit };
}

export interface ModelInfo {
  id: string;
  displayName: string;
  actions: string[];
  outputTokenLimit?: number;
  thinking?: boolean;
}

/** Every model this key can see, as reported by the API. Not a generation call. */
export async function listModels(): Promise<ModelInfo[]> {
  const out: ModelInfo[] = [];
  for await (const m of await ai().models.list()) {
    out.push({
      id: (m.name ?? "").replace(/^models\//, ""),
      displayName: m.displayName ?? "",
      actions: m.supportedActions ?? [],
      outputTokenLimit: m.outputTokenLimit,
      thinking: m.thinking,
    });
  }
  return out;
}

/** Retry delay the API suggests in a 429 body (RetryInfo "retryDelay": "17s"), if any. */
function suggestedDelayMs(message: string): number | undefined {
  const m = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(message);
  return m?.[1] ? Math.ceil(Number(m[1]) * 1000) : undefined;
}

/** Send one prompt and return the text. Paces calls, and retries 429s at most 3 times. */
export async function complete(prompt: string, options: CompleteOptions = {}): Promise<Completion> {
  const { model, delayMs } = config();
  if (outputLimit === undefined) await checkModel();
  let retries = 0;
  for (;;) {
    const wait = lastCallAt + delayMs - Date.now();
    if (wait > 0) await sleep(wait);
    lastCallAt = Date.now();
    try {
      const res = await ai().models.generateContent({
        model,
        contents: prompt,
        config: {
          maxOutputTokens: outputLimit,
          ...(options.system !== undefined && { systemInstruction: options.system }),
          ...(options.temperature !== undefined && { temperature: options.temperature }),
          ...(options.jsonSchema !== undefined && { responseMimeType: "application/json", responseJsonSchema: options.jsonSchema }),
        },
      });
      const usage = res.usageMetadata;
      const tokens = {
        inputTokens: usage?.promptTokenCount ?? 0,
        outputTokens: usage?.candidatesTokenCount ?? 0,
        thinkingTokens: usage?.thoughtsTokenCount ?? 0,
      };
      const blocked = res.promptFeedback?.blockReason;
      const finish = res.candidates?.[0]?.finishReason;
      if (blocked) return { status: "blocked", text: "", detail: `prompt blocked: ${blocked}`, retries, ...tokens };
      if (finish && finish !== "STOP" && finish !== "MAX_TOKENS") {
        return { status: "blocked", text: res.text ?? "", detail: `finishReason ${finish}`, retries, ...tokens };
      }
      if (finish === "MAX_TOKENS") {
        return { status: "truncated", text: res.text ?? "", detail: "finishReason MAX_TOKENS", retries, ...tokens };
      }
      return { status: "ok", text: res.text ?? "", retries, ...tokens };
    } catch (e) {
      if (e instanceof ApiError && e.status === 429 && retries < MAX_RETRIES) {
        retries++;
        const backoff = suggestedDelayMs(e.message) ?? 10_000 * 2 ** (retries - 1);
        console.warn(`  429 rate limited, retry ${retries}/${MAX_RETRIES} in ${Math.round(backoff / 1000)}s`);
        await sleep(backoff);
        continue;
      }
      const msg = String((e as Error).message ?? e).split(load().apiKey).join("[redacted]").slice(0, 300);
      const detail = e instanceof ApiError ? `API error ${e.status}: ${msg}` : `error: ${msg}`;
      return { status: "error", text: "", detail, retries, inputTokens: 0, outputTokens: 0, thinkingTokens: 0 };
    }
  }
}
