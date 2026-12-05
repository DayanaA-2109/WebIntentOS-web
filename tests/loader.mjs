// Lets `node --experimental-strip-types` import our extensionless TypeScript modules.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export async function resolve(specifier, context, nextResolve) {
  let url = null;
  if (specifier.startsWith("@/")) url = pathToFileURL(path.join(root, specifier.slice(2))).href;
  else if (specifier.startsWith(".") && context.parentURL) url = new URL(specifier, context.parentURL).href;

  if (url && !/\.[a-z]+$/i.test(url)) {
    for (const ext of [".ts", ".tsx"]) {
      if (fs.existsSync(fileURLToPath(url + ext))) return nextResolve(url + ext, context);
    }
  }
  return nextResolve(url ?? specifier, context);
}
