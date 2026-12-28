import type { SupabaseClient } from "@supabase/supabase-js";
import type { T } from "./i18n";
import { makeThumb, thumbPath } from "./scan";

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const LIMIT = 20 * 1024 * 1024;
/** Pictures and PDFs are asked for separately: with both in one list, Android opens Files and not the photo gallery. */
export const PICTURES = "image/jpeg,image/png,image/webp";
export const PDF = "application/pdf";
const isPdf = (file: File) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);
const digest = async (bytes: ArrayBuffer) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");

/** What’s wrong with a file, before anything is sent. */
export function problemWith(file: File, t: T) {
  if (!isPdf(file) && !EXT[file.type]) return t("{file} isn’t a PDF, or a JPEG, PNG or WebP picture.", { file: file.name });
  return file.size > LIMIT ? t("{file} is over 20 MB.", { file: file.name }) : null;
}

/** The most the free storage takes in one file. */
const FILE_LIMIT = 50 * 1024 * 1024;
const isPicture = (file: File) => isPdf(file) || !!EXT[file.type];
/** The same, where any kind of file is welcome. */
export function problemWithAny(file: File, t: T) {
  if (isPicture(file)) return problemWith(file, t);
  if (!file.size) return t("{file} is empty.", { file: file.name });
  return file.size > FILE_LIMIT ? t("{file} is over 50 MB, which is too big to send. If it’s a video, try sending only the sound.", { file: file.name }) : null;
}
/** Sends recordings, transcripts and anything else as they are. Pictures and PDFs become pages. */
export async function sendFiles(db: SupabaseClient, t: T, documentId: string, files: File[], set: number | null, say: (text: string) => void, sent: (left: File[]) => void) {
  for (const [i, file] of files.entries()) {
    const wrong = problemWithAny(file, t), done = () => sent(files.slice(i + 1));
    if (wrong) throw new Error(wrong);
    if (isPicture(file)) { await sendPictures(db, t, documentId, [file], set, say, () => {}); done(); continue; }
    say(files.length > 1 ? t("Sending {n} of {total}. Keep this page open.", { n: i + 1, total: files.length }) : t("Sending. Keep this page open."));
    const sha256 = await digest(await file.arrayBuffer());
    const path = `${documentId}/${sha256}.${file.name.match(/\.([a-z0-9]{1,5})$/i)?.[1].toLowerCase() ?? "bin"}`;
    // Only sound and video are opened in the app. Everything else is a plain download, so it needs no kind.
    const mime = /^(audio|video)\/[a-z0-9.+-]+/.exec(file.type)?.[0] ?? "application/octet-stream";
    const up = await db.storage.from("originals").upload(path, file, { contentType: mime });
    if (up.error && !/exist/i.test(up.error.message)) throw new Error(t("{file} didn’t upload. Check your connection and try again.", { file: file.name }));
    const { error } = await db.rpc("add_file", { p_document: documentId, p_path: path, p_mime: mime, p_sha256: sha256, p_name: file.name.slice(0, 200), p_set: set });
    // Saved by an earlier try whose answer never arrived.
    if (error && error.code !== "23505") throw new Error(t("{file} wasn’t saved. Try again.", { file: file.name }));
    done();
  }
}

/** Puts a better picture in the place of one page. The old one is kept, so this can be undone. */
export async function replacePicture(db: SupabaseClient, t: T, documentId: string, page: number, file: File): Promise<number> {
  const wrong = problemWith(file, t) ?? (isPdf(file) ? t("Choose a picture, not a PDF.") : null);
  if (wrong) throw new Error(wrong);
  const sha256 = await digest(await file.arrayBuffer());
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error(t("{file} couldn’t be opened as a picture.", { file: file.name })); });
  const { width, height } = bitmap, small = await makeThumb(bitmap), path = `${documentId}/${sha256}.${EXT[file.type]}`;
  bitmap.close();
  const up = await db.storage.from("originals").upload(path, file, { contentType: file.type });
  if (up.error && !/exist/i.test(up.error.message)) throw new Error(t("{file} didn’t upload. Check your connection and try again.", { file: file.name }));
  if (small) await db.storage.from("derivatives").upload(thumbPath(path), small, { contentType: "image/jpeg" });
  const { data, error } = await db.rpc("replace_page", { p_document: documentId, p_page: page, p_path: path, p_mime: file.type, p_sha256: sha256, p_width: width, p_height: height });
  if (error) throw new Error(error.code === "FT002" ? t.phrase(error.message) : t("{file} wasn’t saved. Try again.", { file: file.name }));
  return data as number;
}

/**
 * Sends originals straight to private storage, then records each as a page. The database decides who may write.
 * `sent` says how far it got after each page, so a try that stops halfway can carry on: `left` is what still has to go.
 */
export async function sendPictures(db: SupabaseClient, t: T, documentId: string, files: File[], set: number | null, say: (text: string) => void, sent: (now: { set: number; pages: number; left: File[] }) => void) {
  const { data: there, error } = await db.from("document_files").select("page,object_path").eq("document_id", documentId);
  if (error) throw new Error(t("That didn’t start. Check your connection and try again."));
  let next = Math.max(0, ...there.map((f) => f.page as number)) + 1, pages = 0;
  const have = new Set(there.map((f) => f.object_path as string));
  const store = async (path: string, body: Blob, name: string) => {
    const up = await db.storage.from("originals").upload(path, body, { contentType: body.type });
    // Already stored: an earlier try may have stopped before the page was recorded.
    if (up.error && !/exist/i.test(up.error.message)) throw new Error(t("{file} didn’t upload. Check your connection and try again.", { file: name }));
  };
  const save = async (body: Blob, name: string, left: File[], path?: string) => {
    const sha256 = await digest(await body.arrayBuffer());
    const bitmap = await createImageBitmap(body).catch(() => { throw new Error(t("{file} couldn’t be opened as a picture.", { file: name })); });
    const { width, height } = bitmap, small = await makeThumb(bitmap);
    bitmap.close();
    const object_path = path ?? `${documentId}/${sha256}.${EXT[body.type]}`;
    await store(object_path, body, name);
    // Without the small copy the page falls back to the original, so a failure here is fine.
    if (small) await db.storage.from("derivatives").upload(thumbPath(object_path), small, { contentType: "image/jpeg" });
    const { data, error } = await db.rpc("add_page", { p_document: documentId, p_page: next, p_path: object_path, p_mime: body.type, p_sha256: sha256, p_width: width, p_height: height, p_set: set });
    if (error) throw new Error(error.code === "23505" ? t("{file} is already here, or someone else just added a page. Reload to check.", { file: name }) : t("{file} wasn’t saved. Try again.", { file: name }));
    set = data as number;
    next++; pages++;
    sent({ set, pages, left });
  };
  for (const [i, file] of files.entries()) {
    say(files.length > 1 ? t("Adding {n} of {total}…", { n: i + 1, total: files.length }) : t("Adding…"));
    const wrong = problemWith(file, t), rest = files.slice(i + 1);
    if (wrong) throw new Error(wrong);
    if (!isPdf(file)) { await save(file, file.name, rest); continue; }
    const bytes = await file.arrayBuffer();
    const { readPdf } = await import("./pdf");
    const doc = await readPdf(bytes, file.name, t);
    try {
      // The PDF itself is kept too. Its pages are named after it, so adding it twice is caught and a failed try can resume.
      const base = `${documentId}/${await digest(bytes)}`;
      await store(`${base}.pdf`, new Blob([bytes], { type: "application/pdf" }), file.name);
      const missing = Array.from({ length: doc.pages }, (_, n) => n + 1).filter((n) => !have.has(`${base}-${n}.jpg`));
      if (!missing.length) throw new Error(t("{file} is already here.", { file: file.name }));
      for (const n of missing) {
        say(t("Adding page {n} of {total}…", { n, total: doc.pages }));
        await save(await doc.picture(n), t("Page {n} of {file}", { n, file: file.name }), n === missing.at(-1) ? rest : files.slice(i), `${base}-${n}.jpg`);
      }
    } finally {
      await doc.close();
    }
  }
}
