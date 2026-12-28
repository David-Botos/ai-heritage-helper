#!/usr/bin/env node
// Talks to the live family tree. Run without arguments for help.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lookAgain, missing, research } from "../lib/research.mjs";

const HELP = `node tools/family.mjs <command>

  todo                               open questions and the next step for each
  queue                              what family added in the app and hasn’t been read, with their answers
  pulls                              the pull list: records waiting behind a wall, and where to get each
  find <part of a name>              people, with ids
  person <name or id>                everything saved about one person, with evidence
  gaps [name or id]                  what the map and timelines are missing, for everyone or one person
  document <id>                      one document: text, story, people, facts, pictures
  file <document id> <page> <save as>
                                     fetch a recording, note or picture, to listen to or read
  read '<json>'                      {"read":"documents","columns":["id","title"],"like":{"title":"%census%"}}
  check <changes.json>               would these changes work? keeps nothing
  save <changes.json>                save them, all or none
  untranslated                       what still needs Indonesian, and what family wrote in Indonesian that needs English
  translate <file.json>              save Indonesian: [{"from":"the exact English","to":"…"}]
  picture <document id> <page> <image> [original.pdf]
                                     add a picture to a document, with its light copy

Put your project's address in FAMILY_API: https://<your project>.supabase.co/functions/v1
The key is added by the cloud environment. Anywhere else, put it in FAMILY_KEY.`;

const BASE = process.env.FAMILY_API; // https://<your project>.supabase.co/functions/v1
const MAX_PIXELS = 16_000_000; // phones refuse bigger pictures
const sha = (b) => createHash("sha256").update(b).digest("hex");
const scratch = mkdtempSync(join(tmpdir(), "family-"));
process.on("exit", () => rmSync(scratch, { recursive: true, force: true }));

// curl, because it follows the cloud environment's proxy, which is what adds the key.
function post(path, body, type) {
  if (!BASE) throw new Error("Set FAMILY_API to https://<your project>.supabase.co/functions/v1 first.");
  const file = join(scratch, "body"), config = [`url = "${BASE}/${path}"`, `header = "content-type: ${type}"`];
  writeFileSync(file, body);
  if (process.env.FAMILY_KEY) config.push(`header = "X-Upload-Key: ${process.env.FAMILY_KEY}"`);
  const out = execFileSync("curl", ["-sS", "-m", "90", "-X", "POST", "--data-binary", `@${file}`, "-w", "\n%{http_code}", "-K", "-"], { input: config.join("\n"), encoding: "utf8", maxBuffer: 64e6 });
  const cut = out.lastIndexOf("\n"), status = Number(out.slice(cut + 1));
  let reply;
  try { reply = JSON.parse(out.slice(0, cut)); } catch { reply = { error: out.slice(0, cut) }; }
  if (status >= 300) throw new Error(`${status}: ${reply.error ?? reply.result ?? reply.message ?? "no answer"}`);
  return reply;
}
const ask = (q) => post("family-data", JSON.stringify(q), "application/json");
function rows(read, where, more) {
  const { rows: found, count } = ask({ read, where, limit: 1000, ...more });
  if (count > found.length) console.error(`Only ${found.length} of ${count} rows of ${read} are shown.`);
  return found;
}
const { inEnglishOnly, ...reading } = research({
  rows,
  untranslated: () => ask({ untranslated: "id" }).texts,
});
const change = async (file, check) => {
  const body = JSON.parse(readFileSync(file, "utf8")), reply = ask({ ...body, check }), look = check ? await lookAgain(body, rows) : missing(body);
  if (check) return { ...reply, ...(look.length && { look_again: look }) };
  // It's saved by now, so trouble with this mustn't look like trouble with that.
  let left = null;
  try { left = (await inEnglishOnly()).length; } catch {}
  return { ...reply, ...(look.length && { look_again: look }), ...(left !== 0 && { not_in_indonesian_yet: left === null ? "couldn't check" : `${left} texts. Run "untranslated", then "translate".` }) };
};

const commands = {
  ...reading,
  file(document, page, out) {
    const [f] = ask({ read: "document_files", where: { document_id: document, page: Number(page) } }).rows;
    if (!f) throw new Error("No such file.");
    const { url, mime, name } = ask({ file: f.id });
    execFileSync("curl", ["-sSf", "-m", "300", "-o", out, "-K", "-"], { input: `url = "${url}"` });
    if (sha(readFileSync(out)) !== f.sha256) throw new Error("The file changed on the way. Try again.");
    return { saved: out, name, mime };
  },
  read: (json) => ask(JSON.parse(json)),
  async translate(file) {
    const items = JSON.parse(readFileSync(file, "utf8"));
    let saved = 0;
    for (let i = 0; i < items.length; i += 500) saved += ask({ translate: "id", items: items.slice(i, i + 500) }).saved;
    return { saved, still_to_do: (await inEnglishOnly()).length };
  },
  check: (file) => change(file, true),
  save: (file) => change(file, false),
  async picture(document, page, image, pdf) {
    const { default: sharp } = await import("sharp");
    let body = readFileSync(image), meta = await sharp(body).metadata();
    if (!["jpeg", "png"].includes(meta.format) || meta.width * meta.height > MAX_PIXELS) {
      if (meta.width * meta.height > MAX_PIXELS) console.error("Made smaller so phones can open it. Pass the original PDF too, if there is one, so nothing is lost.");
      const k = Math.min(1, Math.sqrt(MAX_PIXELS / (meta.width * meta.height)));
      body = await sharp(body).rotate().resize({ width: Math.floor((meta.autoOrient?.width ?? meta.width) * k) }).jpeg({ quality: 92 }).toBuffer();
      meta = await sharp(body).metadata();
    }
    const { width, height } = meta.autoOrient ?? meta;
    const small = await sharp(body).rotate().resize(900, 1200, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#fff" }).jpeg({ quality: 80 }).toBuffer();
    const send = (bytes, more) => post(`add-picture?${new URLSearchParams({ document, sha256: sha(bytes), ...more })}`, bytes, "application/octet-stream").result;
    const source = pdf && readFileSync(pdf);
    return {
      ...(source && { pdf: send(source, { as: "pdf" }) }),
      picture: send(body, { as: "page", page, width, height, ...(source && { pdf: sha(source) }) }),
      small: send(small, { as: "small", page }),
    };
  },
};

const NEEDS = { person: 1, document: 1, read: 1, check: 1, save: 1, translate: 1, picture: 3, file: 3 };
const [command, ...args] = process.argv.slice(2);
if (!Object.hasOwn(commands, command ?? "") || args.length < (NEEDS[command] ?? 0)) {
  console.log(HELP);
  process.exitCode = command ? 1 : 0;
} else {
  try {
    console.log(JSON.stringify(await commands[command](...args), null, 1));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
