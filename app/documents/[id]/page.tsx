import { getT } from "@/lib/lang";
import { looksIndonesian } from "@/lib/i18n";
import { localize } from "@/lib/translate";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AddScan } from "@/components/AddScan";
import { DocNotes } from "@/components/DocNotes";
import { Helper } from "@/components/Helper";
import { Memory } from "@/components/Memory";
import { More } from "@/components/More";
import { PhotoPeople } from "@/components/PhotoPeople";
import { PortraitPicker } from "@/components/PortraitPicker";
import { Removed, RemovePhoto } from "@/components/RemovePhoto";
import { ReplacePicture } from "@/components/ReplacePicture";
import { ReviewForm } from "@/components/ReviewForm";
import { ScanViewer } from "@/components/ScanViewer";
import { JustAdded } from "@/components/JustAdded";
import { loadDoc, loadEditing } from "@/lib/data";
import { loadAnswers, loadHelper } from "@/lib/helper";
import { kindName } from "@/lib/kinds";
import { loadAsked } from "@/lib/who";
import { requireMember } from "@/lib/supabase-server";
import { fileName } from "@/lib/talk";

export default async function DocumentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string | string[]; new?: string | string[]; face?: string | string[]; removed?: string | string[] }> }) {
  const t = await getT();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { from, new: added, face, removed } = await searchParams;
  const { db, canEdit, isOwner, userId } = await requireMember();
  const [doc, questions, answers, editing, asked] = await Promise.all([loadDoc(db, id), canEdit ? loadHelper(db, id) : [], canEdit ? loadAnswers(db, id) : [], canEdit ? loadEditing(db, t, null) : null, canEdit ? loadAsked(db, id, userId) : []]);
  if (!doc) notFound();
  const written = looksIndonesian(doc.transcript);
  await localize(db, t, [doc, questions, answers]);
  const mine = canEdit && (isOwner || doc.uploaded_by === userId);
  const files = await Promise.all(doc.document_files.sort((a, b) => a.page - b.page).filter((f) => f.mime.startsWith("image/")).map(async (f) => {
    const { data } = await db.storage.from(f.bucket).createSignedUrl(f.object_path, 3600);
    return data ? [{ url: data.signedUrl, bucket: f.bucket, path: f.object_path, page: f.page }] : [];
  }));
  const pages = files.flat();
  const recordings = (await Promise.all(doc.document_files.filter((f) => !f.mime.startsWith("image/")).map(async (f) => {
    const name = f.name ?? t("File {n}", { n: f.page }), ext = f.object_path.match(/\.\w+$/)?.[0] ?? "", store = db.storage.from(f.bucket);
    // A long recording can outlast an hour.
    const [play, keep] = await Promise.all([store.createSignedUrl(f.object_path, 6 * 3600), store.createSignedUrl(f.object_path, 6 * 3600, { download: name.endsWith(ext) ? name : `${name}${ext}` })]);
    return play.data && keep.data ? [{ name: fileName(t, name), mime: f.mime, play: play.data.signedUrl, keep: keep.data.signedUrl }] : [];
  }))).flat();
  const named = doc.document_people.flatMap((d) => (d.person ? [{ id: d.person.id, name: d.person.display_name }] : []));
  const fresh = Number(added), memory = doc.memory_by && doc.transcript;
  const photo = editing && doc.kind === "photo" && pages.length > 0;
  const { data: faces } = photo && named.length ? await db.from("people").select("id").in("id", named.map((n) => n.id)).not("portrait_path", "is", null) : { data: null };
  const tagged = doc.document_people.flatMap((d) => (d.person ? [{ id: d.person.id, name: d.person.display_name, portrait: !!faces?.some((f) => f.id === d.person!.id), page: (d.region && doc.document_files.find((f) => f.id === d.file_id)?.page) || null, x: d.region?.x ?? 0, y: d.region?.y ?? 0 }] : []));
  const back = named.find((n) => n.id === from);
  const sources = [...pages.map(({ url }) => ({ url })), ...(doc.iiif_url ? [{ iiif: doc.iiif_url }] : [])];
  // Everything here is for later, so it stays out of the way. Someone who can only look has less, and sees it all.
  // Names and years are on the page already. An age isn’t.
  const told = answers.filter((a) => (a.topic === "face" ? false : a.topic !== "taken" || / was about \d+$/.test(a.answer))).map((a) => (a.topic === "taken" ? { ...a, answer: t.phrase(a.answer) } : a));
  const answered = told.length > 0 && (
    <section><h2 className="text-xl font-bold">{t("What family told us about it")}</h2><dl className="mt-2 space-y-3">{told.map((a) => <div key={a.id}><dt className="text-leaf">{a.question}</dt><dd className="whitespace-pre-line break-words text-lg">{a.answer}</dd>{a.source?.translation && <dd className="whitespace-pre-line break-words text-leaf">{t("In English")}: {a.source.translation}</dd>}</div>)}</dl></section>
  );
  const review = canEdit && !memory && doc.kind !== "interview" && <ReviewForm id={doc.id} status={doc.review_status} note={doc.review_note ?? ""} />;
  const addPage = canEdit && !memory && <AddScan documentId={doc.id} more={doc.document_files.length > 0} />;
  const viewer = sources.length > 0 && <ScanViewer sources={sources} label={t("Scan of {title}", { title: doc.title })} />;
  const footer = (
    <footer className="space-y-1 text-leaf"><p>{doc.citation}</p><p>{t("Rights: {rights}", { rights: doc.rights })}</p>{doc.source_url?.startsWith("https://") && <a href={doc.source_url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center underline underline-offset-4">{t("Open at the source")}</a>}</footer>
  );
  const question = <Helper questions={questions} pages={pages} />, isNew = Number.isSafeInteger(fresh) && fresh > 0, undecided = doc.review_status === "lead", empty = doc.document_files.length === 0;
  const notes = memory ? { ...doc, transcript: null } : doc;
  return (
    <main className="mx-auto max-w-3xl space-y-6 p-4 pb-16 pt-[max(1rem,env(safe-area-inset-top))]">
      <Link href={back ? `/people/${back.id}` : "/documents"} className="inline-flex min-h-11 items-center font-semibold text-leaf">← {back ? back.name : t("Documents")}</Link>
      <header><h1 className="text-3xl font-bold leading-tight text-balance">{doc.title}</h1><p className="mt-1 text-leaf">{t(kindName(doc.kind))}{doc.date_text && `, ${t.date(doc.date_text)}`}{doc.place && `, ${doc.place.name}`}</p></header>
      {canEdit && Number.isSafeInteger(Number(removed)) && Number(removed) > 0 && <Removed save={Number(removed)} back={`/documents/${doc.id}`} />}
      {canEdit && isNew && <JustAdded save={fresh} />}
      {isNew && question}
      {photo ? <PhotoPeople documentId={doc.id} pages={pages} tagged={tagged} people={editing.people} first={questions[0]?.page} asked={asked} dated={!!doc.date_text || doc.aged !== null} start={tagged.find((p) => p.id === face)?.id ?? (isNew && tagged.length === 1 && !tagged[0].portrait ? tagged[0].id : null)} /> : viewer}
      {recordings.length > 0 && <section><h2 className="text-xl font-bold">{t("Recordings and files")}</h2><ul className="mt-2 space-y-3">{recordings.map((r) => (
        <li key={r.play} className="rounded-2xl bg-paper p-4 text-ink">
          <p className="break-words font-semibold">{r.name}</p>
          {r.mime.startsWith("audio/") && <audio controls preload="none" src={r.play} aria-label={r.name} className="mt-2 w-full" />}
          {r.mime.startsWith("video/") && <video controls playsInline preload="metadata" src={r.play} aria-label={r.name} className="mt-2 w-full rounded-xl" />}
          <a href={r.keep} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{t("Download")}</a>
        </li>
      ))}</ul></section>}
      {empty && addPage}
      {!isNew && question}
      {t.lang === "en" && written && !doc.translation && <p className="text-leaf">{t("Written in Indonesian. The English will be added.")}</p>}
      {memory && <Memory id={doc.id} text={doc.transcript!} by={doc.memory_by!} canEdit={isOwner || (canEdit && doc.uploaded_by === userId)} />}
      <DocNotes doc={notes} only={photo ? "words" : undefined} />
      {undecided && review}
      {canEdit ? (
        <More>
          {doc.to_read && <p className="font-semibold">{t("Waiting to be read")}</p>}
          {photo && mine && (
            <section className="rounded-2xl bg-paper p-5 text-ink">
              <h2 className="text-xl font-bold">{t("Change the photo")}</h2>
              {doc.date_text && <Link href={`/documents/${id}/who?only=when`} className="mt-2 inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{t("Change when it was taken")}</Link>}
              <ul className="divide-y divide-moss/25">{pages.map((p, i) => (
                <li key={p.page} className={pages.length > 1 ? "py-3" : ""}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {pages.length > 1 && <p className="flex items-center gap-3 font-bold"><img src={p.url} alt="" loading="lazy" className="size-16 rounded-xl bg-leaf object-cover" />{t("Page {n}", { n: i + 1 })}</p>}
                  <ReplacePicture photo documentId={doc.id} page={p.page} />
                  <RemovePhoto documentId={doc.id} page={p.page} only={pages.length === 1 && !recordings.length} />
                </li>
              ))}</ul>
            </section>
          )}
          {photo && viewer}
          {answered}
          {photo && <DocNotes doc={notes} only="facts" />}
          {!empty && addPage}
          {!photo && mine && pages.length === 1 && <ReplacePicture documentId={doc.id} page={pages[0].page} />}
          {!photo && pages.length > 0 && named.length > 0 && <PortraitPicker documentId={doc.id} pages={pages} people={named} />}
          {!undecided && review}
          {footer}
        </More>
      ) : footer}
    </main>
  );
}
