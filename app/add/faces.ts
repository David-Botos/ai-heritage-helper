"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getT } from "@/lib/lang";
import { requireMember } from "@/lib/supabase-server";

// Recognising people in photos. The rules are in 0022_recognise.sql, which checks all of this again.
const id = z.uuid(), print = z.array(z.number().min(-1.01).max(1.01)).length(128);
export type Guess = { face: number; person_id: string; sure: boolean };

/** Who these faces look like. The numbers are compared and forgotten. An empty list when it can't be done, because then the app simply asks. */
export async function whoLooksLike(document: string, faces: (number[] | null)[], year: number | null): Promise<Guess[]> {
  const input = z.object({ document: id, faces: z.array(print.nullable()).min(1).max(40), year: z.number().int().nullable() }).safeParse({ document, faces, year });
  if (!input.success) return [];
  const { db } = await requireMember(), { data } = await db.rpc("who_looks_like", { p_document: document, p_faces: faces, p_year: year });
  return (data as Guess[] | null) ?? [];
}

/** Learn from a face someone confirmed. `grown`: a person said they were an adult in it. False when it wasn't kept. */
export async function rememberFace(document: string, person: string, numbers: number[], grown: boolean): Promise<boolean> {
  if (!id.safeParse(document).success || !id.safeParse(person).success || !print.safeParse(numbers).success) return false;
  const { db } = await requireMember(), { data } = await db.rpc("remember_face", { p_document: document, p_person: person, p_print: numbers, p_grown: grown });
  return data === true;
}

export async function chooseFaces(person: string, yes: boolean): Promise<{ error?: string }> {
  const { db } = await requireMember(), { error } = await db.rpc("choose_faces", { p_person: person, p_yes: yes });
  const t = await getT();
  if (error) return { error: t("That wasn’t saved. Check your connection and try again.") };
  revalidatePath("/", "layout");
  return {};
}

export type FacePhoto = { document: string; title: string; page: number; path: string; /** Where they're already marked. */ mark: { x: number; y: number } | null; /** Nobody else is said to be in it. */ alone: boolean };
/** The photos someone is in, so they can point at their own face. */
export async function photosOf(person: string): Promise<FacePhoto[]> {
  if (!id.safeParse(person).success) return [];
  const { db } = await requireMember();
  const { data } = await db.from("document_people").select("document_id,file_id,region,document:documents(id,title,kind,date_from,review_status,document_files(id,page,object_path,mime),document_people(person_id))").eq("person_id", person);
  type Row = { document_id: string; file_id: string | null; region: { x: number; y: number } | null; document: { title: string; kind: string; date_from: string | null; review_status: string; document_files: { id: string; page: number; object_path: string; mime: string }[]; document_people: { person_id: string }[] } | null };
  return ((data as unknown as Row[] | null) ?? []).flatMap((r) => (r.document?.kind === "photo" && r.document.review_status !== "rejected" ? [{ ...r, document: r.document }] : []))
    .sort((a, b) => (b.document.date_from ?? "").localeCompare(a.document.date_from ?? ""))
    .flatMap((r) => r.document.document_files.filter((f) => f.mime.startsWith("image/") && (!r.file_id || r.file_id === f.id)).sort((a, b) => a.page - b.page)
      .map((f) => ({ document: r.document_id, title: r.document.title, page: f.page, path: f.object_path, mark: r.file_id ? r.region : null, alone: r.document.document_people.length === 1 })))
    .slice(0, 16);
}
