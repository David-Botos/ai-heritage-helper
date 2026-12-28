import { createClient } from "npm:@supabase/supabase-js@2";

// Reads, adds and corrects family records for a key its owner allowed to. It can't delete, and every save is recorded.
// POST JSON with an X-Upload-Key header, one of:
//   {"read":"people","columns":["id","display_name"],"where":{"id":["..."]},"like":{"display_name":"%ole%"},"order":"display_name","limit":100}
//   {"file":"<id in document_files>"}   an address that opens one recording or picture for ten minutes
//   {"untranslated":"id"}   what the app shows that has no translation yet
//   {"translate":"id","items":[{"from":"the exact English","to":"…"}]}
//   {"note":"Why this is being saved","changes":[...],"check":true}   see save_family_changes for what a change looks like
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const LIMIT = 1024 * 1024;
const TABLES = ["people", "places", "repositories", "documents", "document_files", "claims", "claim_evidence", "person_names", "person_facts", "parent_child", "partnerships", "close_ties", "events", "event_people", "document_people", "research_log", "helper_questions", "change_sets", "changes"];
const COLUMN = /^[a-z_]+$/;

const say = (status: number, body: unknown) => Response.json(typeof body === "string" ? { error: body } : body, { status });
const digest = async (text: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((x) => x.toString(16).padStart(2, "0")).join("");
const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

async function allowed(key: string | null) {
  if (!key || key.length > 200) return null;
  const { data } = await db.from("upload_keys").select("id, created_by, expires_at, revoked_at, can_edit_data").eq("key_hash", await digest(key)).maybeSingle();
  if (!data || !data.can_edit_data || data.revoked_at || new Date(data.expires_at) < new Date()) return null;
  // A key stops working if the person who made it stops being an owner.
  const { data: maker } = await db.from("members").select("role").eq("user_id", data.created_by).maybeSingle();
  if (maker?.role !== "owner") return null;
  await db.from("upload_keys").update({ last_used_at: new Date().toISOString() }).eq("id", data.id);
  return data.id as string;
}

async function read(q: Record<string, unknown>) {
  const { read: table, columns = [], where = {}, like = {}, order, limit = 200 } = q;
  if (typeof table !== "string" || !TABLES.includes(table)) return say(400, `Read one of: ${TABLES.join(", ")}.`);
  // Plain column names only, so a read can't reach through to other tables.
  if (!Array.isArray(columns) || !isRecord(where) || !isRecord(like) || ![...columns, ...Object.keys(where), ...Object.keys(like), order ?? "id"].every((c) => typeof c === "string" && COLUMN.test(c))) return say(400, "Those aren't column names.");
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 1000) return say(400, "The limit is 1 to 1000.");
  let ask = db.from(table).select(columns.length ? columns.join(",") : "*", { count: "exact" });
  for (const [c, v] of Object.entries(where)) ask = v === null ? ask.is(c, null) : Array.isArray(v) ? ask.in(c, v) : ask.eq(c, v as string);
  for (const [c, v] of Object.entries(like)) ask = ask.ilike(c, String(v));
  if (typeof order === "string") ask = ask.order(order);
  const { data, count, error } = await ask.limit(limit);
  return error ? say(400, error.message) : say(200, { count, rows: data });
}

Deno.serve(async (req) => {
  try {
    if (req.method !== "POST") return say(405, "Send a POST.");
    const key = await allowed(req.headers.get("x-upload-key"));
    if (!key) return say(401, "That key isn't valid for family data.");
    if (Number(req.headers.get("content-length") ?? 0) > LIMIT) return say(413, "Over 1 MB.");
    const text = await req.text();
    if (text.length > LIMIT) return say(413, "Over 1 MB.");
    let q: unknown;
    try { q = JSON.parse(text); } catch { return say(400, "That isn't JSON."); }
    if (!isRecord(q)) return say(400, "Send one JSON object.");
    if ("read" in q) return await read(q);
    if ("file" in q) {
      if (typeof q.file !== "string" || !/^[0-9a-f-]{36}$/.test(q.file)) return say(400, "Send the file's id.");
      const { data: f, error } = await db.from("document_files").select("bucket, object_path, mime, name").eq("id", q.file).maybeSingle();
      if (error) throw error;
      if (!f) return say(404, "No such file.");
      const { data: link, error: closed } = await db.storage.from(f.bucket).createSignedUrl(f.object_path, 600);
      return closed ? say(404, closed.message) : say(200, { url: link.signedUrl, mime: f.mime, name: f.name });
    }
    if ("untranslated" in q) {
      const { data, error } = await db.rpc("texts_to_translate", { p_lang: q.untranslated });
      return error ? say(400, error.message) : say(200, { texts: data });
    }
    if ("translate" in q) {
      const { data, error } = await db.rpc("save_translations", { p_key: key, p_lang: q.translate, p_items: q.items });
      return error ? say(422, `Nothing was saved. ${error.message}`) : say(200, { saved: data });
    }
    if (typeof q.note !== "string" || !Array.isArray(q.changes)) return say(400, "Send a read, or a note with changes.");
    const { data, error } = await db.rpc("save_family_changes", { p_key: key, p_note: q.note, p_changes: q.changes, p_check: q.check === true });
    if (error?.code === "FT001") return say(200, { would_work: true });
    return error ? say(422, `Nothing was saved. ${error.message}`) : say(200, data);
  } catch (e) {
    console.error(e);
    return say(500, "Something went wrong.");
  }
});
