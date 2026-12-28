// Runs every check at once, a few at a time. Each has its own throwaway database, so they can't get in each other's way.
import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const left = ["tools/check-words.mjs", "tools/check-words.test.mjs", "tools/check-private.test.mjs", "tools/connector.test.mjs", "tools/faces.test.mjs", "tools/gaps.test.mjs", "tools/search.test.mjs", ...readdirSync(join(ROOT, "supabase/tests")).filter((f) => f.endsWith(".test.mjs")).map((f) => `supabase/tests/${f}`)];
let failed = 0;
const one = (file) => new Promise((done) => {
  const run = spawn(process.execPath, ["--no-warnings", file], { cwd: ROOT });
  let out = "";
  run.stdout.on("data", (d) => (out += d)); run.stderr.on("data", (d) => (out += d));
  run.on("close", (code) => { if (code !== 0) failed++; console.log(`${code === 0 ? "ok  " : "FAIL"} ${file}\n${out.trim()}\n`); done(); });
});
const worker = async () => { while (left.length) await one(left.shift()); };
await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, worker));
console.log(failed ? `${failed} failed` : "all passed");
process.exitCode = failed ? 1 : 0;
