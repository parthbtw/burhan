// Module hooks so plain Node can run the web app's TypeScript modules from scripts/.
// Node strips the types itself; these hooks only add what the Next.js bundler normally does:
// the "@/" path alias, extensionless relative imports, JSON imports, and an empty "server-only".
import { existsSync, readFileSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join, resolve as resolvePath } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const WEB_ROOT = resolvePath(
  dirname(fileURLToPath(import.meta.url)),
  "../../apps/web",
);
const EMPTY = "data:text/javascript,export%20{}";

function candidate(base) {
  if (existsSync(base) && statSync(base).isFile()) return base;
  for (const ext of [".ts", ".tsx", ".js", ".mjs"]) {
    if (existsSync(base + ext)) return base + ext;
  }
  for (const index of ["index.ts", "index.tsx", "index.js"]) {
    const file = join(base, index);
    if (existsSync(file)) return file;
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: EMPTY, shortCircuit: true };
    let base = null;
    if (specifier.startsWith("@/")) base = join(WEB_ROOT, specifier.slice(2));
    else if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL?.startsWith("file:") &&
      !context.parentURL.includes("/node_modules/")
    ) {
      base = resolvePath(dirname(fileURLToPath(context.parentURL)), specifier);
    }
    if (base) {
      const file = candidate(base);
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith("file:") && url.endsWith(".json")) {
      const text = readFileSync(fileURLToPath(url), "utf8");
      return {
        format: "module",
        source: `export default ${text};`,
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  },
});
