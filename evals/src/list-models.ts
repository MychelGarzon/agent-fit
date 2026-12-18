/** Lists the models the configured key can see, and checks GEMINI_MODEL. No generation calls. */
import { config, listModels } from "./llm.ts";

const { model } = config();
const models = await listModels();
const gen = models.filter((m) => m.actions.includes("generateContent"));
console.log(`Models visible to this key: ${models.length}, with generateContent: ${gen.length}\n`);
for (const m of gen.sort((a, b) => a.id.localeCompare(b.id))) {
  console.log(`${m.id.padEnd(36)} out=${String(m.outputTokenLimit ?? "?").padEnd(7)} thinking=${String(m.thinking ?? "?").padEnd(6)} ${m.displayName}`);
}
const target = models.find((m) => m.id === model);
console.log(`\nGEMINI_MODEL=${model}`);
console.log(
  target
    ? `  found; supportedActions: ${target.actions.join(", ")}; outputTokenLimit: ${target.outputTokenLimit ?? "?"}; thinking: ${target.thinking ?? "?"}`
    : "  NOT FOUND for this key",
);
