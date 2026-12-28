"use server";
import { getT } from "@/lib/lang";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMember } from "@/lib/supabase-server";

const Input = z.object({ id: z.uuid(), status: z.enum(["lead", "accepted", "rejected"]), note: z.string().trim().max(2000) });
export type Reviewed = { save: number | null; error?: string };

export async function reviewDocument(_: Reviewed, form: FormData): Promise<Reviewed> {
  const t = await getT();
  const input = Input.safeParse({ id: form.get("id"), status: form.get("status"), note: form.get("note") ?? "" });
  if (!input.success) return { save: null, error: t("That wasn’t saved. Try again.") };
  const { db } = await requireMember();
  const { data, error } = await db.rpc("review_document", { p_document: input.data.id, p_status: input.data.status, p_note: input.data.note });
  if (error) return { save: null, error: t("That wasn’t saved. Check your connection and try again.") };
  revalidatePath("/", "layout");
  return { save: data as number | null };
}
