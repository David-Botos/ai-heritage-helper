"use server";
import { getT } from "@/lib/lang";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMember } from "@/lib/supabase-server";

/** Puts back everything one save changed. Returns what to tell the person if it can't be done. */
export async function undoChange(save: number): Promise<{ error?: string }> {
  const t = await getT();
  if (!z.int().positive().safeParse(save).success) return { error: t("That can’t be undone.") };
  const { db } = await requireMember();
  const { error } = await db.rpc("undo_change", { p_set: save });
  // FT002 comes with a sentence written for people. See 0013_history_and_undo.sql.
  if (error) return { error: error.code === "FT002" ? t.phrase(error.message.replaceAll("'", "’")) : t("That wasn’t undone. Check your connection and try again.") };
  revalidatePath("/", "layout");
  return {};
}
