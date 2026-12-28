"use server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import { LANGS, type Lang } from "@/lib/i18n";
import { currentMember } from "@/lib/supabase-server";

/** Kept on this phone, and with the member, so their next phone starts in it too. */
export async function chooseLanguage(to: Lang) {
  const lang = z.enum(LANGS).safeParse(to);
  if (!lang.success) return;
  (await cookies()).set("lang", lang.data, { maxAge: 60 * 60 * 24 * 365, path: "/", sameSite: "lax", secure: process.env.NODE_ENV === "production" });
  const { db, member } = await currentMember();
  if (member) await db.rpc("set_language", { p_lang: lang.data });
  revalidatePath("/", "layout");
}
