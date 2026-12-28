import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Spot } from "./faces";

/** What it takes to go through the faces in a photo: who belongs to whom, when they lived, and which faces have been dealt with. */
export type WhoData = {
  kin: Record<string, { parents: string[]; partners: string[]; children: string[] }>;
  years: Record<string, { born?: number; died?: number }>;
  asked: Asked[];
};
export type Asked = { id: string; page: number; path: string; spot: Spot; /** Nothing more to ask this person about it. */ done: boolean };

export async function loadWho(db: SupabaseClient, document: string, me: string): Promise<WhoData> {
  const [links, couples, lives, asked] = await Promise.all([
    db.from("parent_child").select("parent_id,child_id,claim:claims(grade)"), db.from("partnerships").select("person_a,person_b"),
    db.from("events").select("kind,date_text,date_from,event_people(person_id,role)").in("kind", ["birth", "death"]), loadAsked(db, document, me),
  ]);
  const error = links.error ?? couples.error ?? lives.error;
  if (error) throw new Error(error.message);
  const kin: WhoData["kin"] = {}, of = (id: string) => (kin[id] ??= { parents: [], partners: [], children: [] }), years: WhoData["years"] = {};
  for (const l of links.data as unknown as { parent_id: string; child_id: string; claim: { grade: string } | null }[]) if (l.claim?.grade !== "disproven") { of(l.child_id).parents.push(l.parent_id); of(l.parent_id).children.push(l.child_id); }
  for (const c of couples.data as { person_a: string; person_b: string }[]) { of(c.person_a).partners.push(c.person_b); of(c.person_b).partners.push(c.person_a); }
  for (const e of lives.data as unknown as { kind: string; date_text: string | null; date_from: string | null; event_people: { person_id: string; role: string }[] }[]) {
    const year = Number(e.date_from?.slice(0, 4) ?? e.date_text?.match(/\d{4}/)?.[0]);
    if (year) for (const p of e.event_people) if (p.role === "subject") (years[p.person_id] ??= {})[e.kind === "birth" ? "born" : "died"] ??= year;
  }
  return { kin, years, asked };
}

export async function loadAsked(db: SupabaseClient, document: string, me: string): Promise<Asked[]> {
  const { data, error } = await db.from("helper_questions").select("id,page,spot,state,passed").eq("document_id", document).eq("topic", "face");
  if (error) throw new Error(error.message);
  return (data as { id: string; page: number; spot: Spot & { path: string }; state: string | null; passed: string[] }[]).map(({ id, page, spot: { path, ...spot }, state, passed }) => ({ id, page, path, spot, done: !!state || passed.includes(me) }));
}
