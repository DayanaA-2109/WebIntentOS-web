// Runs every test file. Works the same on Windows, macOS and Linux.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
let failed = 0;
for (const file of readdirSync(dir).filter((f) => f.endsWith(".test.ts")).sort()) {
  console.log(`\n== ${file}`);
  const r = spawnSync(process.execPath, ["--experimental-strip-types", "--import", "./tests/register.mjs", `tests/${file}`], { cwd: join(dir, ".."), stdio: "inherit" });
  if (r.status !== 0) failed++;
}
console.log(failed ? `\n${failed} test file(s) FAILED` : "\nAll test files passed");
process.exit(failed ? 1 : 0);
