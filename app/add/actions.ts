"use server";
import { getT } from "@/lib/lang";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireMember } from "@/lib/supabase-server";

const id = z.uuid(), at = z.number().min(0).max(1);
// The database checks all of this again. See 0015_photos_memories_helper.sql and 0021_who_and_when.sql.
const Input = z.discriminatedUnion("do", [
  z.object({ do: z.literal("tag"), document: id, person: id, page: z.number().int().min(1).max(1000).nullable(), x: at, y: at }),
  z.object({ do: z.literal("untag"), document: id, person: id }),
  z.object({ do: z.literal("memory"), people: z.array(id).max(40), text: z.string().max(10000), teller: z.string().max(120) }),
  z.object({ do: z.literal("reword"), document: id, text: z.string().max(10000), seen: z.string() }),
  z.object({ do: z.literal("face"), document: id, page: z.number().int().min(1).max(1000).nullable(), spot: z.object({ x: at, y: at, w: at, h: at }).nullable(), who: z.enum(["person", "new", "other", "unknown"]), person: id.nullable(),
    name: z.string().max(120).nullable(), near: id.nullable(), relation: z.enum(["parent", "sibling", "partner", "child", "family", "friend", "honorary aunt or uncle", "godparent", "neighbour"]).nullable(), others: z.array(id).max(2), kind: z.enum(["marriage", "divorced", "partner"]).nullable(), living: z.enum(["living", "deceased", "unknown"]), set: z.number().int().nullable() }),
  z.object({ do: z.literal("taken"), document: id, year: z.number().int().nullable(), month: z.number().int().nullable(), day: z.number().int().nullable(), about: z.boolean(), person: id.nullable(), age: z.number().int().nullable(), unknown: z.boolean(), set: z.number().int().nullable() }),
  z.object({ do: z.literal("answer"), question: id, state: z.enum(["answered", "unknown", "passed"]), text: z.string().max(2000) }),
]);
export type FamilyInput = z.input<typeof Input>;
/** `person` is who a face turned out to be, also when they’re new. */
export type Saved = { save: number | null; person?: string; error?: string };

/** Takes a photo away, and goes to where that can be undone: its own page would be gone. */
export async function removePhoto(document: string, page: number): Promise<{ error: string }> {
  const t = await getT(), input = z.object({ document: id, page: z.number().int().min(1).max(1000) }).safeParse({ document, page });
  if (!input.success) return { error: t("That wasn’t saved. Check your connection and try again.") };
  const { db } = await requireMember(), { data, error } = await db.rpc("remove_photo", { p_document: document, p_page: page });
  if (error) return { error: error.code === "FT002" ? t.phrase(error.message) : t("That wasn’t saved. Check your connection and try again.") };
  revalidatePath("/", "layout");
  const { save, whole } = data as { save: number; whole: boolean };
  redirect(whole ? `/documents?removed=${save}&photo=${document}` : `/documents/${document}?removed=${save}`);
}

export async function saveFamily(input: FamilyInput): Promise<Saved> {
  const t = await getT();
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { save: null, error: t("Something in there doesn’t look right. Check it and try again.") };
  const e = parsed.data, { db } = await requireMember();
  const { data, error } = await (
    e.do === "tag" ? db.rpc("tag_person", { p_document: e.document, p_person: e.person, p_page: e.page, p_x: e.x, p_y: e.y })
    : e.do === "untag" ? db.rpc("untag_person", { p_document: e.document, p_person: e.person })
    : e.do === "face" ? db.rpc("name_face", { p_document: e.document, p_page: e.page, p_spot: e.spot, p_who: e.who, p_person: e.person, p_name: e.name, p_near: e.near, p_relation: e.relation, p_with: e.others, p_kind: e.kind, p_living: e.living, p_set: e.set })
    : e.do === "taken" ? db.rpc("date_photo", { p_document: e.document, p_year: e.year, p_month: e.month, p_day: e.day, p_about: e.about, p_person: e.person, p_age: e.age, p_unknown: e.unknown, p_set: e.set })
    : e.do === "memory" ? db.rpc("add_memory", { p_people: e.people, p_text: e.text, p_teller: e.teller })
    : e.do === "reword" ? db.rpc("edit_memory", { p_document: e.document, p_text: e.text, p_seen: e.seen })
    : db.rpc("answer_question", { p_question: e.question, p_state: e.state, p_text: e.text }));
  // FT002 comes with a sentence written for people.
  if (error) return { save: null, error: error.code === "FT002" ? t.phrase(error.message) : t("That wasn’t saved. Check your connection and try again. What you typed is still here.") };
  revalidatePath("/", "layout");
  return typeof data === "object" && data ? { save: (data as Saved).save, person: (data as { person: string | null }).person ?? undefined } : { save: data as number | null };
}
