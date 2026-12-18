/**
 * Node resolve hook: a relative import that ends in .js and is not found is retried as .ts.
 * Only used to load the frozen v0.1 fixture (packages/core/test/fixtures/v0.1), whose files
 * import each other as "./engine.js" but exist as .ts.
 */
export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (e) {
    if (e && e.code === "ERR_MODULE_NOT_FOUND" && /^\.\.?\/.*\.js$/.test(specifier)) {
      return nextResolve(specifier.replace(/\.js$/, ".ts"), context);
    }
    throw e;
  }
}
