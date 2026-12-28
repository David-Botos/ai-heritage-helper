"use server";
import { getT } from "@/lib/lang";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMember } from "@/lib/supabase-server";

const whole = (min: number, max: number) => z.number().int().min(min).max(max).nullable();
const how = z.string().max(500), person = z.uuid(), which = z.enum(["father", "mother"]).nullable();
// The database checks all of this again, and decides what each change means. See 0014_edit_by_hand.sql, 0023_fix_a_parent.sql, 0024_what_happened.sql, 0026_two_people.sql and 0027_same_person.sql.
const Edit = z.discriminatedUnion("do", [
  z.object({ do: z.literal("life"), person, kind: z.enum(["birth", "death"]), year: whole(1000, 2200), month: whole(1, 12), day: whole(1, 31), about: z.boolean(), place: z.uuid().nullable(), placeName: z.string().max(120), how, seen: z.object({ id: z.uuid(), date_text: z.string().nullable(), place_id: z.uuid().nullable() }).nullable() }),
  z.object({ do: z.literal("rename"), person, name: z.string().max(120), seen: z.string() }),
  z.object({ do: z.literal("name"), person, kind: z.enum(["known as", "birth", "variant", "also known as"]), name: z.string().max(120), surname: z.string().max(60), how }),
  z.object({ do: z.literal("relative"), person, relation: z.enum(["parent", "sibling", "partner", "child"]), existing: z.uuid().nullable(), name: z.string().max(120), living: z.enum(["living", "deceased", "unknown"]), others: z.array(z.uuid()).max(2), kind: z.enum(["marriage", "divorced", "partner"]).nullable(), how }),
  z.object({ do: z.literal("half"), person, existing: z.uuid().nullable(), name: z.string().max(120), living: z.enum(["living", "deceased", "unknown"]), shared: z.uuid(), other: z.uuid().nullable(), otherName: z.string().max(120), which, how }),
  z.object({ do: z.literal("parent"), person, parent: z.uuid(), instead: z.boolean(), other: z.uuid().nullable(), otherName: z.string().max(120), which, how }),
  z.object({ do: z.literal("couple"), person, other: z.uuid(), kind: z.enum(["marriage", "divorced", "partner"]), year: whole(1000, 2200), month: whole(1, 12), day: whole(1, 31), about: z.boolean(), how, seen: z.string().max(40) }),
  z.object({ do: z.literal("split"), person, name: z.string().max(120), living: z.enum(["living", "deceased", "unknown"]), items: z.array(z.object({ t: z.enum(["name", "event", "fact", "document", "parent", "child", "partner", "close"]), id: z.uuid() })).max(1000), how }),
  z.object({ do: z.literal("same"), person, other: z.uuid(), how }),
  z.object({ do: z.literal("different"), person, other: z.uuid() }),
  z.object({ do: z.literal("join"), person, other: z.uuid(), named: z.uuid(), birth: z.uuid().nullable(), death: z.uuid().nullable() }),
  z.object({ do: z.literal("wrong"), person, text: z.string().max(1000) }),
  z.object({ do: z.literal("settle"), question: z.uuid(), answer: z.enum(["kept", "taken", "done"]) }),
]);
export type EditInput = z.input<typeof Edit>;
/** `save` is the number to undo, or null if there was nothing new. `asked` means a record disagrees, so the owner will settle it. */
export type Edited = { save: number | null; asked?: boolean; person?: string; error?: string };

export async function saveEdit(input: EditInput): Promise<Edited> {
  const t = await getT();
  const parsed = Edit.safeParse(input);
  if (!parsed.success) return { save: null, error: t("Something in there doesn’t look right. Check it and try again.") };
  const e = parsed.data, { db } = await requireMember();
  const { data, error } = await (
    e.do === "life" ? db.rpc("save_life_event", { p_person: e.person, p_kind: e.kind, p_year: e.year, p_month: e.month, p_day: e.day, p_about: e.about, p_place: e.place, p_place_name: e.placeName, p_how: e.how, p_seen: e.seen ?? {} })
    : e.do === "rename" ? db.rpc("rename_person", { p_person: e.person, p_name: e.name, p_seen: e.seen })
    : e.do === "name" ? db.rpc("add_name", { p_person: e.person, p_kind: e.kind, p_name: e.name, p_surname: e.surname, p_how: e.how })
    : e.do === "relative" ? db.rpc("add_relative", { p_person: e.person, p_relation: e.relation, p_existing: e.existing, p_name: e.name, p_living: e.living, p_with: e.others, p_kind: e.kind, p_how: e.how })
    : e.do === "half" ? db.rpc("add_half_sibling", { p_person: e.person, p_existing: e.existing, p_name: e.name, p_living: e.living, p_shared: e.shared, p_other: e.other, p_other_name: e.otherName, p_which: e.which, p_how: e.how })
    : e.do === "parent" ? db.rpc("fix_parent", { p_person: e.person, p_parent: e.parent, p_instead: e.instead, p_existing: e.other, p_name: e.otherName, p_which: e.which, p_how: e.how })
    : e.do === "couple" ? db.rpc("what_happened", { p_a: e.person, p_b: e.other, p_kind: e.kind, p_year: e.year, p_month: e.month, p_day: e.day, p_about: e.about, p_how: e.how, p_seen: e.seen })
    : e.do === "split" ? db.rpc("split_person", { p_person: e.person, p_name: e.name, p_living: e.living, p_items: e.items, p_how: e.how })
    : e.do === "same" ? db.rpc("say_same", { p_person: e.person, p_other: e.other, p_how: e.how })
    : e.do === "different" ? db.rpc("not_same", { p_a: e.person, p_b: e.other })
    : e.do === "join" ? db.rpc("join_people", { p_a: e.person, p_b: e.other, p_named: e.named, p_birth: e.birth, p_death: e.death })
    : e.do === "wrong" ? db.rpc("say_wrong", { p_person: e.person, p_text: e.text })
    : db.rpc("settle_question", { p_question: e.question, p_answer: e.answer }));
  // FT002 comes with a sentence written for people.
  if (error) return { save: null, error: error.code === "FT002" ? t.phrase(error.message) : t("That wasn’t saved. Check your connection and try again. What you typed is still here.") };
  revalidatePath("/", "layout");
  return typeof data === "object" && data ? (data as Edited) : { save: data as number | null };
}
