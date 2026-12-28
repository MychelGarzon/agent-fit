/**
 * The core that npm 0.1.0 was built from, loaded from its byte-exact fixture. The v0.1 labelling kit
 * and run d of the v0.2 holdout use it, so changes to live core cannot change them.
 */
import { register } from "node:module";

register("./js-to-ts-hook.mjs", import.meta.url);
export const core010 = await import("../../packages/core/test/fixtures/v0.1.0-npm/index.ts");
