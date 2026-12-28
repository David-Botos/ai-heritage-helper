import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { faceOf } from "./data";
import type { FaceTurn, HelperQuestion, TreePerson } from "./types";

/** What the person signed in could answer now, the most useful first, with the photo or face each one is about. */
export async function loadHelper(db: SupabaseClient, document?: string): Promise<HelperQuestion[]> {
  const { data, error } = await db.rpc("open_questions");
  if (error) throw new Error(error.message);
  const rows = (data as HelperQuestion[]).filter((q) => !document || q.document_id === document);
  const docs = [...new Set(rows.flatMap((q) => q.document_id ?? []))], people = [...new Set(rows.flatMap((q) => (!q.document_id && q.person_id) || []))];
  const [titles, files, faces] = await Promise.all([
    document || !docs.length ? null : db.from("documents").select("id,title").in("id", docs),
    document || !docs.length ? null : db.from("document_files").select("document_id,page,object_path,mime").in("document_id", docs).order("page"),
    document || !people.length ? null : db.from("people").select("id,display_name,portrait_path").in("id", people),
  ]);
  return rows.map(({ id, document_id, person_id, question, topic, page, spot }) => {
    const face = faces?.data?.find((p) => p.id === person_id), all = (files?.data ?? []).filter((f) => f.document_id === document_id && f.mime.startsWith("image/")), one = all.filter((f) => f.page === page);
    return { id, document_id, person_id, question, topic, page: page ?? null, spot: spot ?? null, about: titles?.data?.find((d) => d.id === document_id)?.title ?? (face?.display_name as string | undefined),
      pictures: face?.portrait_path ? [faceOf(face.portrait_path)!] : (one.length ? one : all).slice(0, 4).map((f) => `/picture?page=${encodeURIComponent(f.object_path)}`) };
  });
}

/** People with no photo on the tree who are in one already. Whether it shows a face is found out on the phone: a gravestone is a photo too. */
export async function loadFaces(db: SupabaseClient, people: TreePerson[]): Promise<FaceTurn[]> {
  const { data, error } = await db.from("documents").select("id,document_files(id,page,bucket,object_path,mime),document_people(person_id,file_id,region)").eq("kind", "photo").eq("review_status", "accepted");
  if (error) throw new Error(error.message);
  const docs = data as unknown as { id: string; document_files: { id: string; page: number; bucket: string; object_path: string; mime: string }[]; document_people: { person_id: string; file_id: string | null; region: { x: number; y: number } | null }[] }[];
  return people.filter((p) => !p.portrait).flatMap(({ id, display_name }) => {
    const photos = docs.flatMap((d) => {
      const me = d.document_people.find((x) => x.person_id === id), files = d.document_files.filter((f) => f.mime.startsWith("image/")).sort((a, b) => a.page - b.page), on = me?.region ? files.findIndex((f) => f.id === me.file_id) : -1;
      return me && files.length ? [{ document: d.id, alone: d.document_people.length === 1, spot: on >= 0 ? { page: on, x: me.region!.x, y: me.region!.y } : null, pages: files.map((f) => ({ url: `/picture?page=${encodeURIComponent(f.object_path)}`, bucket: f.bucket, path: f.object_path })) }] : [];
    }).sort((a, b) => Number(!!b.spot) - Number(!!a.spot) || Number(b.alone) - Number(a.alone));
    // A new photo of them asks again.
    return photos.length ? [{ id: `photo:${id}:${photos.length}`, who: { id, name: display_name }, photos }] : [];
  }).sort((a, b) => Number(!!b.photos[0].spot || b.photos[0].alone) - Number(!!a.photos[0].spot || a.photos[0].alone));
}

/** What family has said about one document, through the helper. */
export async function loadAnswers(db: SupabaseClient, document: string) {
  const { data, error } = await db.from("helper_questions").select("id,topic,question,answer,source:documents!helper_questions_answer_document_id_fkey(translation)").eq("document_id", document).eq("state", "answered").order("created_at").order("sort");
  if (error) throw new Error(error.message);
  return data as unknown as { id: string; topic: string | null; question: string; answer: string; source: { translation: string | null } | null }[];
}

/** How many things family added that Claude hasn’t read yet. */
export async function countQueue(db: SupabaseClient) {
  return (await db.from("documents").select("id", { count: "exact", head: true }).eq("to_read", true)).count ?? 0;
}

/** How many things want this person’s attention, for the number beside Documents. Questions have their own place, on the tree. */
export async function countForYou(db: SupabaseClient, { isOwner }: { isOwner: boolean }) {
  const count = { count: "exact", head: true } as const;
  const [leads, settle] = await Promise.all([
    db.from("documents").select("id", count).eq("review_status", "lead"),
    isOwner ? db.from("family_questions").select("id", count).is("answer", null) : null,
  ]);
  return { all: (leads.count ?? 0) + (settle?.count ?? 0), settle: settle?.count ?? 0 };
}
