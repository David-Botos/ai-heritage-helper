#!/usr/bin/env node
// This repository is public, so nothing about the family may go into it. Before a push, this compares every new line and
// commit message with the names and places in the tree. It needs FAMILY_API, and the key family.mjs uses.
//
//   node tools/check-private.mjs              what isn't on GitHub yet (.githooks/pre-push runs this)
//   node tools/check-private.mjs --all        every file and every commit
//
// A place that is also an ordinary word can be let through with ALLOW_WORDS="Lead,Mobile", after looking at each one.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const letters = "\\p{L}\\p{M}";
const quoted = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
const has = (text, word, flags) => new RegExp(`(?<![${letters}])${quoted(word)}(?![${letters}])`, flags).test(text);

/** What in `text` is about the family. A full name counts anywhere. A surname or town counts unless `known`, what's public already, has it too: many are ordinary words. */
export function found(text, { names, surnames, places }, known = "", allowed = []) {
  const ok = new Set(allowed.map((w) => w.toLowerCase())), words = new Set([...surnames, ...places.map((p) => p.split(",")[0].trim())].filter((w) => w?.length > 2));
  return [
    ...new Set(names.filter((n) => /\S\s+\S/.test(n) && !ok.has(n.toLowerCase()) && has(text, n, "iu"))),
    ...[...words].filter((w) => !ok.has(w.toLowerCase()) && has(text, w, "u") && !has(known, w, "u")),
  ];
}

function main() {
  const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1e9 });
  if (!process.env.FAMILY_API) return console.error("Not checked for family names: FAMILY_API isn't set. That's fine if you don't have a family tree of your own connected.");
  const read = (table, columns) => {
    const { rows, count } = JSON.parse(execFileSync(process.execPath, ["--no-warnings", fileURLToPath(new URL("family.mjs", import.meta.url)), "read", JSON.stringify({ read: table, columns, limit: 1000 })], { encoding: "utf8", maxBuffer: 1e8 }));
    if (count > rows.length) throw new Error(`Only ${rows.length} of ${count} ${table} could be read, so this can't be sure.`);
    return rows;
  };
  const people = read("people", ["display_name"]).map((p) => p.display_name), other = read("person_names", ["given", "surname"]);
  const family = { names: [...people, ...other.filter((n) => n.given && n.surname).map((n) => `${n.given} ${n.surname}`)], surnames: other.map((n) => n.surname).concat(people.filter((n) => /\s/.test(n.trim())).map((n) => n.trim().split(/\s+/).at(-1))).filter(Boolean), places: read("places", ["name"]).map((p) => p.name) };
  const all = process.argv.includes("--all"), skip = ["--", ".", ":!package-lock.json", ":!*.bin", ":!.claude/skills"];
  const range = ["HEAD", ...(all ? [] : ["--not", "--remotes"])];
  // The messages are read on their own: with a list of files, git leaves out commits that didn't touch any of them.
  const fresh = git("log", "--format=%B", ...range) + git("log", "-p", "-m", "--no-color", "--format=", ...range, ...skip).split("\n").filter((l) => !/^(-|\+\+\+ |@@)/.test(l)).join("\n");
  let known = "";
  if (!all) try { known = git("grep", "-hI", "", "origin/main", ...skip); } catch {}
  const bad = found(fresh, family, known, (process.env.ALLOW_WORDS ?? "").split(",").filter(Boolean));
  if (!bad.length) return console.log("No family names or places in what's new.");
  console.error(`Stopped: this repository is public, and these are in the family tree:\n${bad.map((b) => `  ${b}`).join("\n")}\nTake them out of the files and the commit messages, then push again.`);
  process.exitCode = 1;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main();
