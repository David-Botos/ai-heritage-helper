import { createClient } from "npm:@supabase/supabase-js@2";

// Adds one file to a document that already exists. It never reads back, changes or removes anything.
// POST the raw bytes with an X-Upload-Key header, and in the address:
//   document, sha256             always
//   as=pdf                       the PDF some pages came from
//   as=page, page, width, height a picture (and pdf=<sha256> if it came from a stored PDF)
//   as=small, page               the light copy of a page that is already recorded
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const LIMIT = 20 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/, SHA = /^[0-9a-f]{64}$/;
const TYPES: [string, string, number[]][] = [["image/jpeg", "jpg", [0xff, 0xd8, 0xff]], ["image/png", "png", [0x89, 0x50, 0x4e, 0x47]], ["application/pdf", "pdf", [0x25, 0x50, 0x44, 0x46]]];

const say = (status: number, result: string) => Response.json({ result }, { status });
const digest = async (b: Uint8Array<ArrayBuffer>) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join("");

async function allowed(key: string | null) {
  if (!key || key.length > 200) return false;
  const { data } = await db.from("upload_keys").select("id, created_by, expires_at, revoked_at").eq("key_hash", await digest(new TextEncoder().encode(key))).maybeSingle();
  if (!data || data.revoked_at || new Date(data.expires_at) < new Date()) return false;
  // A key stops working if the person who made it stops being an owner.
  const { data: maker } = await db.from("members").select("role").eq("user_id", data.created_by).maybeSingle();
  if (maker?.role !== "owner") return false;
  await db.from("upload_keys").update({ last_used_at: new Date().toISOString() }).eq("id", data.id);
  return true;
}

async function store(bucket: string, path: string, body: Uint8Array<ArrayBuffer>, contentType: string) {
  const { error } = await db.storage.from(bucket).upload(path, body, { contentType, upsert: false });
  // Names come from the contents, so a file that is already there is the same file.
  if (error && !/exist/i.test(error.message)) throw error;
}

Deno.serve(async (req) => {
  try {
    if (req.method !== "POST") return say(405, "Send a POST.");
    if (!(await allowed(req.headers.get("x-upload-key")))) return say(401, "That key isn't valid.");
    if (Number(req.headers.get("content-length") ?? 0) > LIMIT) return say(413, "Over 20 MB.");
    const body = new Uint8Array(await req.arrayBuffer());
    if (body.length > LIMIT) return say(413, "Over 20 MB.");

    const q = new URL(req.url).searchParams;
    const as = q.get("as"), doc = q.get("document") ?? "", sha256 = q.get("sha256") ?? "", pdf = q.get("pdf");
    const [page, width, height] = ["page", "width", "height"].map((k) => Number(q.get(k)));
    if (!UUID.test(doc) || !SHA.test(sha256) || (pdf !== null && !SHA.test(pdf))) return say(400, "The document or sha256 is missing or malformed.");
    if (await digest(body) !== sha256) return say(422, "The file changed on the way. Send it again.");
    const type = TYPES.find(([, , magic]) => magic.every((b, i) => body[i] === b));
    if (!type || (as === "pdf") !== (type[1] === "pdf")) return say(415, "Wrong kind of file.");
    const found = await db.from("documents").select("id").eq("id", doc).maybeSingle();
    if (found.error) throw found.error;
    if (!found.data) return say(404, "No such document.");

    if (as === "pdf") {
      await store("originals", `${doc}/${sha256}.pdf`, body, type[0]);
      return say(200, "stored");
    }
    if (!Number.isInteger(page) || page < 1 || page > 1000) return say(400, "The page is missing.");
    const at = await db.from("document_files").select("object_path").eq("document_id", doc).eq("page", page).maybeSingle();
    if (at.error) throw at.error;

    if (as === "small") {
      if (!at.data) return say(404, "Add the page first.");
      if (type[1] !== "jpg") return say(415, "Wrong kind of file.");
      await store("derivatives", `thumbs/${at.data.object_path.replace(/\.\w+$/, "")}.jpg`, body, type[0]);
      return say(200, "stored");
    }
    if (as !== "page") return say(400, "Say what it is with as=page, small or pdf.");
    if (![width, height].every((n) => Number.isInteger(n) && n > 0 && n < 30000)) return say(400, "The width or height is missing.");
    const object_path = `${doc}/${pdf ? `${pdf}-${page}` : sha256}.${type[1]}`;
    if (at.data) return at.data.object_path === object_path ? say(200, "already here") : say(409, "That page already has a different picture.");
    await store("originals", object_path, body, type[0]);
    const { error } = await db.from("document_files").insert({ document_id: doc, page, bucket: "originals", object_path, mime: type[0], sha256, width, height });
    if (error) throw error;
    return say(201, "added");
  } catch (e) {
    console.error(e);
    return say(500, "Something went wrong.");
  }
});
