import type { SupabaseClient } from "@supabase/supabase-js";
import { dateIsKnown, type T } from "./i18n";

/** What may be shown in another language. Quotes, transcripts, names and places stay as they were written. */
const SHOWN = new Set(["bio_md", "title", "story_title", "story", "statement", "rationale", "translation", "role", "question", "about", "citation", "rights", "why", "world", "what", "said", "was", "note"]);

/** An answer about a birth or death reads “3 May 1941, Harbour”: only the date in front changes. */
const ANSWER = new Set(["said", "was"]);
const answer = (t: T, text: string) => { const said = t.phrase(text), date = text.split(",")[0]; return said === text && dateIsKnown(date) ? t.date(date) + text.slice(date.length) : said; };

async function hash(text: string) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Puts saved translations into what was just loaded, in place. Whatever has none stays in English. */
export async function localize<D>(db: SupabaseClient, t: T, data: D): Promise<D> {
  if (t.lang === "en") return data;
  const found: { at: Record<string, unknown>; key: string; text: string }[] = [], seen = new Set<object>();
  const look = (x: unknown) => {
    if (typeof x !== "object" || x === null || seen.has(x)) return;
    seen.add(x);
    if (Array.isArray(x)) return x.forEach(look);
    for (const [key, v] of Object.entries(x)) if (typeof v === "string") { if (v && SHOWN.has(key)) found.push({ at: x as Record<string, unknown>, key, text: v }); } else look(v);
  };
  look(data);
  if (!found.length) return data;
  const hashes = new Map(await Promise.all([...new Set(found.map((f) => f.text))].map(async (text) => [text, await hash(text)] as const)));
  const { data: saved, error } = await db.rpc("translations_for", { p_lang: t.lang, p_hashes: [...hashes.values()] });
  if (error) console.error("Translations didn’t load:", error.message);
  for (const { at, key, text } of found) at[key] = (saved as Record<string, string> | null)?.[hashes.get(text)!] ?? (ANSWER.has(key) ? answer(t, text) : t.phrase(text));
  return data;
}
