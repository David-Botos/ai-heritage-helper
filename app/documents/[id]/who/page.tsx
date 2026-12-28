import { notFound } from "next/navigation";
import { z } from "zod";
import { WhoIsIt } from "@/components/WhoIsIt";
import { loadDoc, loadEditing } from "@/lib/data";
import { getT } from "@/lib/lang";
import { requireMember } from "@/lib/supabase-server";
import { dayOf } from "@/lib/taken";
import { localize } from "@/lib/translate";
import { loadWho } from "@/lib/who";

/** Going through a photo: who is this, one face at a time, and when was it taken? */
export default async function Who({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<"save" | "taken" | "ask" | "only", string | string[] | undefined>> }) {
  const t = await getT(), { id } = await params, { save, taken, ask, only } = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const { db, canEdit, isOwner, personId, userId } = await requireMember();
  if (!canEdit) notFound();
  const [doc, editing, who] = await Promise.all([loadDoc(db, id), loadEditing(db, t, null), loadWho(db, id, userId)]);
  const [{ data: known }, { data: myFace }, { data: faces }] = await Promise.all([db.rpc("known_faces"), personId ? db.rpc("face_choice", { p_person: personId }) : { data: null }, db.from("people").select("id").not("portrait_path", "is", null)]);
  if (!doc || doc.kind !== "photo") notFound();
  await localize(db, t, [doc]);
  const files = doc.document_files.filter((f) => f.mime.startsWith("image/")).sort((a, b) => a.page - b.page);
  const pages = (await Promise.all(files.map(async (f) => {
    const { data } = await db.storage.from(f.bucket).createSignedUrl(f.object_path, 3600);
    return data ? [{ url: data.signedUrl, bucket: f.bucket, path: f.object_path, page: f.page }] : [];
  }))).flat();
  if (!pages.length) notFound();
  const people = doc.document_people.flatMap((d) => (d.person ? [d] : []));
  const tagged = people.map((d) => ({ id: d.person!.id, name: d.person!.display_name, portrait: !!faces?.some((f) => f.id === d.person!.id), page: (d.region && files.find((f) => f.id === d.file_id)?.page) || null, x: d.region?.x ?? 0, y: d.region?.y ?? 0 }));
  const number = Number(save), mine = isOwner || doc.uploaded_by === userId;
  return (
    <main className="mx-auto max-w-lg p-4 pb-16 pt-[max(1rem,env(safe-area-inset-top))]">
      <WhoIsIt documentId={id} pages={pages} tagged={tagged} people={editing.people} {...who} me={personId} known={known ?? []} mine={myFace} portraits={(faces ?? []).map((f) => f.id)}
        set={Number.isSafeInteger(number) && number > 0 ? number : null} taken={dayOf(typeof taken === "string" ? taken : null)} first={typeof ask === "string" ? ask : null}
        only={only === "when" ? "when" : null} dated={!!doc.date_text} canDate={mine || !doc.date_text} />
    </main>
  );
}
