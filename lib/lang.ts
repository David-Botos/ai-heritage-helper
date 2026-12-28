import "server-only";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { LANGS, makeT, type Lang } from "./i18n";
import { INDONESIAN } from "./indonesian";
import { currentMember } from "./supabase-server";

const known = (x: string | null | undefined) => LANGS.find((l) => l === x);
/** What was chosen on this phone, or else for this person, or else what the phone itself is set to. */
export const getLang = cache(async (): Promise<Lang> => known((await cookies()).get("lang")?.value) ?? known((await currentMember()).member?.language) ?? (/^(id|in)\b/i.test((await headers()).get("accept-language") ?? "") ? "id" : "en"));
export const wordsFor = (lang: Lang) => (lang === "id" ? INDONESIAN : {});
export const getT = cache(async () => { const lang = await getLang(); return makeT(lang, wordsFor(lang)); });
