// What stops family names from being pushed to a public repository.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { found } from "./check-private.mjs";
let pass = 0, fail = 0;
const family = { names: ["Ana Reed", "Ben", "Øyvind Åsen"], surnames: ["Reed", "Åsen", "May"], places: ["Harbour, Maine", "Lead, Dakota"] };
const is = (n, text, want, known, allowed) => { const got = found(text, family, known, allowed); JSON.stringify(got) === JSON.stringify(want) ? pass++ : (fail++, console.log("FAIL", n, got)); };
is("nothing", "A tree on a phone", []);
is("a full name, however it's typed", "photo of ana  reed", ["Ana Reed"]);
is("a surname", "the Reed family", ["Reed"]);
is("a town, without its state", "born in Harbour", ["Harbour"]);
is("letters beyond English", "Øyvind Åsen", ["Øyvind Åsen", "Åsen"]);
is("part of a longer word", "Reeds, Åsenfjord", []);
is("an ordinary word written small", "lead the way, may I", []);
is("one name alone is too common", "Ben", []);
is("a word that's public already", "in May", [], "3 May 1900");
is("a full name, even if it's public already", "Ana Reed", ["Ana Reed"], "Ana Reed");
is("let through by hand", "Lead with it", [], "", ["lead"]);
// The whole check, in a throwaway repository with a made-up tree.
const dir = mkdtempSync(join(tmpdir(), "private-")), git = (...a) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { cwd: dir, encoding: "utf8" });
try {
  mkdirSync(join(dir, "tools")); cpSync(new URL("check-private.mjs", import.meta.url), join(dir, "tools/check-private.mjs"));
  writeFileSync(join(dir, "tools/family.mjs"), `const t = JSON.parse(process.argv[3]).read, rows = { people: [{ display_name: "Ana R" + "eed" }], person_names: [], places: [] }[t]; console.log(JSON.stringify({ count: rows.length, rows }));`);
  writeFileSync(join(dir, "a.txt"), "In May\n"); git("init", "-q", "-b", "main"); git("config", "core.hooksPath", "/dev/null"); git("add", "-A"); git("commit", "-qm", "Start"); git("update-ref", "refs/remotes/origin/main", "HEAD");
  const check = (n, want, env = { FAMILY_API: "x" }) => { const r = spawnSync(process.execPath, ["tools/check-private.mjs"], { cwd: dir, encoding: "utf8", env: { ...process.env, FAMILY_API: "", ...env } }); r.status === want ? pass++ : (fail++, console.log("FAIL", n, r.status, r.stderr)); };
  const back = () => git("reset", "-q", "--hard", "origin/main"), write = (f, s) => { writeFileSync(join(dir, f), s); git("add", "-A"); };
  check("nothing new", 0);
  git("commit", "-q", "--allow-empty", "-m", "For Ana Reed"); check("in a message alone", 1); check("no tree connected", 0, {}); back();
  write("package-lock.json", "{}"); git("commit", "-qm", "Reed"); check("in the message of a commit whose files are skipped", 1); back();
  write("b.txt", "The Reed family\n"); git("commit", "-qm", "Add"); check("in a file", 1);
  write("b.txt", "A family\n"); git("commit", "-qm", "Change"); check("taken out again, but still in the history", 1); back();
  write("Reed.txt", "x\n"); git("commit", "-qm", "Add"); check("in a file's name", 1);
} finally { rmSync(dir, { recursive: true, force: true }); }
console.log("private test: pass", pass, "fail", fail);
process.exitCode = fail ? 1 : 0;
