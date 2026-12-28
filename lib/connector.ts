import "server-only";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { z } from "zod";
import { SUPABASE_KEY, SUPABASE_URL } from "./env";
import { checklist, SAVING, START } from "./connector-rules";
import { preview } from "./preview.mjs";
import { inParts, lookAgain, missing, research } from "./research.mjs";

// What a family member's own Claude can do. It acts as them: the database decides what they may see and save, as it does for the app.
// The saving rules are in supabase/migrations/0017_connect_claude.sql.

export type Guest = { db: SupabaseClient; email: string; role: string; personId: string | null; language: string | null };

/** Who this sign-in belongs to. `null` means sign in again; "no" means they're known but may not use this. */
export async function whoIs(token: string | undefined): Promise<Guest | "no" | null> {
  if (!token) return null;
  const db = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  // getClaims checks the signature. getUser asks whether the sign-in is still good, so disconnecting works at once.
  const [claims, user] = await Promise.all([db.auth.getClaims(token), db.auth.getUser(token)]).catch(() => [null, null]);
  if (!claims?.data || !user?.data.user) return null;
  if (!claims.data.claims.client_id) return "no";
  const { data: member, error } = await db.from("members").select("role, person_id, language").eq("user_id", user.data.user.id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!member || member.role === "viewer") return "no";
  return { db, email: user.data.user.email ?? "", role: member.role, personId: member.person_id, language: member.language };
}

const TABLES = ["people", "places", "repositories", "documents", "document_files", "claims", "claim_evidence", "person_names", "person_facts", "parent_child", "partnerships", "close_ties", "events", "event_people", "document_people", "research_log", "helper_questions", "change_sets", "changes"] as const;
const column = z.string().regex(/^[a-z_]+$/), id = z.uuid();
type Row = Record<string, unknown>;
type More = { columns?: string[]; like?: Record<string, string>; order?: string };

function reader(db: SupabaseClient) {
  const get = async (table: string, where: Row, { columns, like = {}, order }: More, limit: number) => {
    let ask = db.from(table).select(columns?.length ? columns.join(",") : "*", { count: "exact" });
    for (const [c, v] of Object.entries(where)) ask = v === null ? ask.is(c, null) : Array.isArray(v) ? ask.in(c, v) : ask.eq(c, v);
    for (const [c, v] of Object.entries(like)) ask = ask.ilike(c, v);
    if (order) ask = ask.order(order);
    const { data, count, error } = await ask.limit(limit);
    if (error) throw new Error(error.message);
    const rows = data as unknown as Row[];
    for (const r of rows) delete r.search;
    return { rows, count: count ?? rows.length };
  };
  const rows = inParts(async (table: string, where: Row, more: More) => (await get(table, where, more, 1000)).rows) as (table: string, where: Row, more: More) => Promise<Row[]>;
  return { get, rows };
}

const SKILL = join(process.cwd(), ".claude/skills/genealogy-research");
const LONGEST = 100_000;
const text = (value: unknown): CallToolResult => {
  const said = typeof value === "string" ? value : JSON.stringify(value);
  return { content: [{ type: "text", text: said.length > LONGEST ? `${said.slice(0, LONGEST)}\n\n[Cut off here: too long. Ask for less at a time.]` : said }] };
};

/** Small enough to send, and as clear as that allows. Handwriting needs the size more than the colour, so ask for part of a page to see more. */
async function forLooking(file: Buffer, area?: { left: number; top: number; width: number; height: number }) {
  let picture = sharp(file).rotate();
  if (area) {
    const { autoOrient: { width: w, height: h } } = await sharp(file).metadata();
    const left = Math.min(w - 1, Math.floor(area.left * w)), top = Math.min(h - 1, Math.floor(area.top * h));
    picture = picture.extract({ left, top, width: Math.max(1, Math.min(w - left, Math.ceil(area.width * w))), height: Math.max(1, Math.min(h - top, Math.ceil(area.height * h))) });
  }
  const base = await picture.flatten({ background: "#fff" }).toBuffer();
  let out = Buffer.alloc(0);
  for (const [size, quality] of [[1568, 75], [1568, 55], [1300, 50], [1000, 45], [800, 40]]) {
    out = await sharp(base).resize(size, size, { fit: "inside", withoutEnlargement: true }).webp({ quality }).toBuffer();
    if (out.length < 100_000) break;
  }
  return out;
}

export function connector({ db, role, personId, language }: Guest) {
  const server = new McpServer({ name: "family-tree", title: "Family tree", version: "1.0.0" }, { instructions: "A private family archive. Call start_here first in every conversation: it says who you’re helping and how." });
  const { get, rows } = reader(db);
  const call = async (name: string, args: object) => { const { data, error } = await db.rpc(name, args); if (error) throw Object.assign(new Error(error.message), { code: error.code }); return data; };
  const tree = research({ rows, untranslated: () => call("untranslated_with_claude", { p_lang: "id" }) });
  const reads = { readOnlyHint: true, openWorldHint: false }, writes = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false };
  /** Trouble goes back as words Claude can act on. */
  const run = async (work: () => Promise<unknown>): Promise<CallToolResult> => {
    try { return text(await work()); } catch (e) { return { ...text(e instanceof Error ? e.message : "That didn’t work."), isError: true }; }
  };

  server.registerTool("start_here", { title: "Start here", description: "Call this first in every conversation. Says who you’re helping, and how to help them.", annotations: reads }, () => run(async () => {
    const [me] = personId ? await rows("people", { id: personId }, { columns: ["id", "display_name"] }) : [];
    return `${START}\n\nYou’re helping: ${me ? `${me.display_name} (person ${me.id} in the tree)` : "someone who isn’t linked to a person in the tree yet, so ask who they are"}. ${role === "owner" ? "This is the owner." : "They can add and correct. The owner settles disagreements."}${language === "id" ? " Their app is in Indonesian." : ""}`;
  }));

  server.registerTool("guide", { title: "How to", description: "Topic “saving”: the shape and rules for saving, needed before the first save. Topic “checklist”: getting everything out of a record. Other topics: evidence, identity, handwriting, naming customs, and sources for each region. Without a topic, gives the main research guide and the list.", inputSchema: { topic: z.string().max(80).optional() }, annotations: reads }, ({ topic }) => run(async () => {
    if (topic === "saving") return SAVING;
    if (topic === "checklist") return checklist(await readFile(join(process.cwd(), "AGENTS.md"), "utf8"));
    const topics = (await readdir(join(SKILL, "references"))).filter((f) => f.endsWith(".md") && !/^gedcom|^vault/.test(f)).map((f) => f.slice(0, -3)).sort(), list = ["saving", "checklist", ...topics].join(", ");
    if (!topic) return `Topics: ${list}\n\nWhere this disagrees with start_here or “saving”, they are right. Its scripts and case folders aren’t used here.\n\n${await readFile(join(SKILL, "SKILL.md"), "utf8")}`;
    if (!topics.includes(topic)) throw new Error(`Choose one of: ${list}`);
    return readFile(join(SKILL, "references", `${topic}.md`), "utf8");
  }));

  server.registerTool("find_people", { title: "Find people", description: "People in the tree whose name contains this, with their ids. Leave the name out for everyone.", inputSchema: { name: z.string().max(100).optional() }, annotations: reads }, ({ name }) => run(() => tree.find(name)));
  server.registerTool("person", { title: "One person", description: "Everything saved about one person, with the evidence for each part.", inputSchema: { who: z.string().min(1).max(100).describe("A name or an id") }, annotations: reads }, ({ who }) => run(() => tree.person(who)));
  server.registerTool("gaps", { title: "What’s missing", description: "What the map and timelines are missing for one person, or for everyone.", inputSchema: { who: z.string().max(100).optional().describe("A name or an id. Leave out for everyone, which is long.") }, annotations: reads }, ({ who }) => run(() => tree.gaps(who)));
  server.registerTool("open_questions", {
    title: "Open questions", description: "The research log: what’s still open, what was tried, and the next step. Ten at a time.",
    inputSchema: { about: z.string().max(100).optional().describe("Only those that mention this"), only_to_fetch: z.boolean().optional().describe("Only records someone has to go and get"), skip: z.number().int().min(0).optional() }, annotations: reads,
  }, ({ about, only_to_fetch, skip = 0 }) => run(async () => {
    const found = ((await (only_to_fetch ? tree.pulls() : tree.todo())) as object[]).filter((q) => !about || JSON.stringify(q).toLowerCase().includes(about.toLowerCase()));
    return { total: found.length, showing: `${skip + 1} to ${Math.min(found.length, skip + 10)}`, questions: found.slice(skip, skip + 10) };
  }));
  server.registerTool("queue", { title: "What hasn’t been read", description: "Photos, papers and memories family added in the app that nobody has researched yet, with who’s in them and what family said. “Read the queue” means this.", annotations: reads }, () => run(() => tree.queue()));
  server.registerTool("document", { title: "One document", description: "One document: its text, story, people, the facts it supports, and its pages.", inputSchema: { id }, annotations: reads }, (a) => run(() => tree.document(a.id)));
  server.registerTool("look_at_page", {
    title: "Look at a page", description: "Shows a photo or scan, with who’s in it and what family said about it. For small writing, ask for part of the page: it comes from the full-size original.",
    inputSchema: { document_id: id, page: z.number().int().min(1).max(1000).default(1), area: z.object({ left: z.number().min(0).max(1), top: z.number().min(0).max(1), width: z.number().gt(0).max(1), height: z.number().gt(0).max(1) }).optional().describe("Parts of the whole page, from the top left. The top right quarter is left 0.5, top 0, width 0.5, height 0.5.") }, annotations: reads,
  }, async ({ document_id, page, area }) => {
    try {
      const { file, about } = await tree.page(document_id, page);
      if (!String(file.mime).startsWith("image/")) throw new Error(`That one isn’t a picture (${file.mime}), so it can’t be shown here. What’s known about it: ${JSON.stringify(about)}`);
      const { data, error } = await db.storage.from(String(file.bucket)).download(String(file.object_path));
      if (error) throw new Error("The picture didn’t open. Try again.");
      return { content: [{ type: "text", text: JSON.stringify({ ...about, ...(area && { showing: "only part of the page" }) }) }, { type: "image", mimeType: "image/webp", data: (await forLooking(Buffer.from(await data.arrayBuffer()), area)).toString("base64") }] };
    } catch (e) { return { ...text(e instanceof Error ? e.message : "The picture didn’t open."), isError: true }; }
  });
  server.registerTool("read_records", {
    title: "Search records", description: "Looks records up in one table. Use it to search documents, places and repositories before adding one, and to see how similar records are worded.",
    inputSchema: { table: z.enum(TABLES), columns: z.array(column).max(40).optional(), where: z.record(column, z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.string()).max(100)])).optional().describe("Exact matches"), like: z.record(column, z.string().max(200)).optional().describe('Part of a text, such as {"title":"%census%"}'), order: column.optional(), limit: z.number().int().min(1).max(200).default(50) }, annotations: reads,
  }, ({ table, where = {}, limit, ...more }) => run(() => get(table, where, more, limit)));

  const change = z.looseObject({ add: z.string().optional(), edit: z.string().optional(), as: z.string().optional(), row: z.record(z.string(), z.unknown()).optional(), key: z.record(z.string(), z.unknown()).optional(), set: z.record(z.string(), z.unknown()).optional() });
  const note = z.string().min(3).max(500).describe("What this saves and why, in plain words. The family sees it."), changes = z.array(change).min(1).max(200).describe("In the shape the guide topic “saving” shows");
  const items = z.array(z.object({ from: z.string().min(1).describe("The exact English"), to: z.string().describe("The Indonesian. Empty if it’s in Indonesian already.") })).min(1).max(500);
  server.registerTool("check_changes", { title: "Check before saving", description: "Would these changes work, what exactly would they add or change, and what did they leave out? Keeps nothing. Tell the person what will_save lists, in their language, before saving.", inputSchema: { note, changes }, annotations: reads }, (a) => run(async () => {
    try { await call("save_with_claude", { p_note: a.note, p_changes: a.changes, p_check: true }); } catch (e) { if ((e as { code?: string }).code !== "FT001") throw e; }
    // Reading what's there now is extra: trouble with it doesn't mean the changes are wrong.
    const will_save = await preview(a, rows).catch(() => "Couldn’t be listed. Read the records you’re changing, and tell them the old and new wording yourself.");
    const look_again = await lookAgain(a, rows);
    return { would_work: true, will_save, ...(look_again.length && { look_again }) };
  }));
  server.registerTool("save_changes", { title: "Save to the family tree", description: "Saves changes, all or none, under this person’s name. Run check_changes first, tell them what will_save lists, and wait until they agree.", inputSchema: { note, changes, indonesian: items.optional().describe("Indonesian for every title, story, statement, rationale, life story and event wording in these changes") }, annotations: writes }, (a) => run(async () => {
    const done = await call("save_with_claude", { p_note: a.note, p_changes: a.changes, p_check: false }), look_again = missing(a);
    // It's saved by now, so trouble with the rest mustn't look like trouble with that.
    let words: object = {};
    try {
      if (a.indonesian) await call("translate_with_claude", { p_lang: "id", p_items: a.indonesian });
      const left = (await tree.inEnglishOnly()).length;
      if (left) words = { not_in_indonesian_yet: `${left} texts. Use untranslated, then save_translations.` };
    } catch { words = { indonesian: "The changes are saved, but not the Indonesian. Send that again with save_translations." }; }
    return { ...done, ...(look_again.length && { look_again }), ...words };
  }));
  server.registerTool("untranslated", { title: "What needs translating", description: "What the app shows that has no Indonesian yet, and what family wrote in Indonesian that has no English.", annotations: reads }, () => run(() => tree.untranslated()));
  server.registerTool("save_translations", { title: "Save Indonesian", description: "Saves the Indonesian for English text in the app.", inputSchema: { items }, annotations: writes }, (a) => run(async () => ({ saved: await call("translate_with_claude", { p_lang: "id", p_items: a.items }), still_to_do: (await tree.inEnglishOnly()).length })));
  return server;
}
