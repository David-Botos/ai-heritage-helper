"use client";
import { useT } from "@/components/Lang";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { browserClient } from "@/lib/supabase-browser";
import type { T } from "@/lib/i18n";
import { kindName } from "@/lib/kinds";
import { localize } from "@/lib/translate";
import { DOC_NOTES, type DocFile, type DocNotesData, type Original } from "@/lib/types";
import { AddScan } from "./AddScan";
import { DocNotes, Learned } from "./DocNotes";
import { ScanViewer } from "./ScanViewer";

/** Kinds that exist on paper somewhere, so a picture is worth asking for. */
const ON_PAPER = ["census", "certificate", "military", "newspaper", "obituary", "photo", "letter"];
/** How many show on a person’s page before “Show all”. */
const FIRST = { seen: 6, text: 3 };
const about = (t: T, d: Original) => [t(kindName(d.kind)), d.date_text && t.date(d.date_text)].filter(Boolean).join(", ");

/** One person's documents, as pictures. `strip` scrolls sideways in the tree's panel; otherwise they fill the page. */
export function Originals({ docs, personId, strip, canEdit }: { docs: Original[]; personId: string; strip?: boolean; canEdit?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState<Original | null>(null);
  const [all, setAll] = useState(false);
  const [broken, setBroken] = useState<string[]>([]);
  const shown = (d: Original) => (d.thumb && !broken.includes(d.id) ? d.thumb : null);
  const seen = docs.filter(shown), text = docs.filter((d) => !shown(d));
  const lost = (id: string) => setBroken((was) => [...was, id]);
  // Private pictures skip the image optimizer.
  const picture = (d: Original, className: string, whole = true) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={shown(d)!} alt="" loading="lazy" onError={() => lost(d.id)} style={whole && d.ratio ? { aspectRatio: d.ratio } : undefined} className={className} />
  );
  const viewer = open && <Viewer docs={[...seen, ...text]} start={open.id} personId={personId} onClose={() => setOpen(null)} />;

  if (strip) return (
    <>
      <ul className="-mx-4 mt-2 flex snap-x scroll-px-4 gap-3 overflow-x-auto overscroll-x-contain px-4 pb-2">{[...seen, ...text].map((d) => (
        <li key={d.id} className="shrink-0 snap-start">
          <button onClick={() => setOpen(d)} aria-label={t("Open {title}", { title: d.title })} className="block h-44 overflow-hidden rounded-xl border-2 border-moss/40 text-left">
            {shown(d) ? picture(d, "h-full w-auto min-w-24 max-w-64 bg-pine-deep object-cover object-top") : (
              <span className="flex h-full w-36 flex-col justify-between p-3"><span className="line-clamp-5 font-semibold leading-snug">{d.title}</span><span className="text-sm text-fern">{t("Read the text")}</span></span>
            )}
          </button>
        </li>
      ))}</ul>
      {viewer}
    </>
  );

  // Someone with many documents gets a first look, so the rest of their page is near. One left over isn't worth a tap.
  const few = !all && Math.max(0, seen.length - FIRST.seen) + Math.max(0, text.length - FIRST.text) > 1;
  return (
    <>
      {seen.length > 0 && <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">{(few ? seen.slice(0, FIRST.seen) : seen).map((d) => (
        <li key={d.id}>
          <button onClick={() => setOpen(d)} className="flex h-full w-full flex-col overflow-hidden rounded-2xl bg-paper text-left text-ink">
            {picture(d, "aspect-[4/3] w-full shrink-0 bg-pine-deep object-cover object-top", false)}
            <span className="block p-3"><span className="line-clamp-3 font-bold leading-snug">{d.title}</span><span className="mt-0.5 block text-sm text-fern">{about(t, d)}{d.pages > 1 && `, ${t("{n} pages", { n: d.pages })}`}</span>{d.to_read && <span className="mt-1 block text-sm font-semibold text-fern">{t("Waiting to be read")}</span>}</span>
          </button>
        </li>
      ))}</ul>}
      {text.length > 0 && (
        <div className="mt-6">
          <h3 className="font-bold text-leaf">{seen.length ? t("Text only, no picture yet") : t("We have the text of these, but no pictures yet")}</h3>
          <ul className="mt-1 divide-y divide-moss">{(few ? text.slice(0, FIRST.text) : text).map((d) => (
            <li key={d.id} className="py-3">
              <button onClick={() => setOpen(d)} className="block min-h-11 w-full text-left"><span className="block text-lg font-semibold leading-snug underline decoration-leaf/50 underline-offset-4">{d.title}</span><span className="block text-leaf">{about(t, d)}</span></button>
              {canEdit && ON_PAPER.includes(d.kind) && <div className="mt-2"><AddScan documentId={d.id} label={t("Add the original")} /></div>}
            </li>
          ))}</ul>
        </div>
      )}
      {few && <button type="button" onClick={() => setAll(true)} className="mt-4 min-h-12 w-full rounded-full border-2 border-leaf px-5 font-semibold">{t("Show all {n} documents", { n: docs.length })}</button>}
      {viewer}
    </>
  );
}

/** The documents that turned out to have something to tell, by headline. Each opens the document itself. */
export function Stories({ docs, personId, strip }: { docs: Original[]; personId: string; strip?: boolean }) {
  const [open, setOpen] = useState<Original | null>(null);
  return (
    <>
      <ul className={strip ? "mt-2 space-y-2" : "mt-3 space-y-3"}>{docs.filter((d) => d.story).map((d) => (
        <li key={d.id}><button onClick={() => setOpen(d)} className={`block min-h-11 w-full rounded-2xl text-left text-ink ${strip ? "border-2 border-moss/40 px-4 py-2.5" : "bg-leaf p-5"}`}>
          <span className={`block font-bold leading-snug ${strip ? "" : "text-xl"}`}>{d.story_title}</span>
          {!strip && <span className="mt-1 line-clamp-3 font-read text-lg">{d.story}</span>}
        </button></li>
      ))}</ul>
      {open && <Viewer docs={docs} start={open.id} personId={personId} onClose={() => setOpen(null)} />}
    </>
  );
}

type Loaded = { id: string; sources: ({ url: string } | { iiif: string })[]; notes: DocNotesData; citation: string };

/** Full screen over whatever the reader was looking at, so closing it puts them right back. The arrows go through the person's documents. */
function Viewer({ docs, start, personId, onClose }: { docs: Original[]; start: string; personId: string; onClose: () => void }) {
  const t = useT();
  const box = useRef<HTMLDialogElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const [id, setId] = useState(start);
  const [result, setResult] = useState<Loaded | { id: string; failed: true } | null>(null);
  const at = Math.max(0, docs.findIndex((d) => d.id === id)), doc = docs[at];
  const got = result?.id === id ? result : null;
  const go = (by: number) => { const next = docs[at + by]; if (next) { setId(next.id); page.current?.scrollTo(0, 0); } };

  useEffect(() => { const el = box.current; el?.showModal(); return () => el?.close(); }, []);
  useEffect(() => {
    let gone = false;
    (async () => {
      const db = await browserClient();
      const { data, error } = await db.from("documents").select(`citation,iiif_url,document_files(page,bucket,object_path,mime),${DOC_NOTES}`).eq("id", id).single();
      if (error) throw error;
      await localize(db, t, data);
      const files = (data.document_files as DocFile[]).filter((f) => f.mime.startsWith("image/")).sort((a, b) => a.page - b.page);
      const urls = await Promise.all(files.map(async (f) => (await db.storage.from(f.bucket).createSignedUrl(f.object_path, 3600)).data?.signedUrl));
      const sources = [...urls.flatMap((url) => (url ? [{ url }] : [])), ...(data.iiif_url ? [{ iiif: data.iiif_url as string }] : [])];
      if (!gone) setResult({ id, sources, notes: data as unknown as DocNotesData, citation: data.citation });
    })().catch(() => { if (!gone) setResult({ id, failed: true }); });
    return () => { gone = true; };
  }, [id, t]);

  // On the window, because focus falls out of the dialog when an arrow button switches off at either end.
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      // The scan and the cards use the arrow keys themselves while they have focus.
      if ((e.target as Element).closest?.("[data-own-arrows]")) return;
      if (e.key === "ArrowLeft") go(-1);
      if (e.key === "ArrowRight") go(1);
    };
    window.addEventListener("keydown", keys, true);
    return () => window.removeEventListener("keydown", keys, true);
  });
  const arrow = "grid size-12 place-items-center rounded-full bg-paper text-2xl leading-none text-ink disabled:opacity-30";
  const scan = got && "sources" in got && got.sources.length > 0;
  return (
    <dialog ref={box} aria-labelledby="viewer-title" onClose={onClose} onKeyDown={(e) => e.stopPropagation()}
      className="m-0 h-dvh max-h-none w-screen max-w-none flex-col overflow-hidden bg-pine text-paper open:flex">
      <div ref={page} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {/* With a scan, the first screen holds the title, the scan and the cards. The rest is a scroll away. */}
        <div className={`mx-auto flex max-w-3xl flex-col gap-3 p-4 pt-[max(1rem,env(safe-area-inset-top))] ${scan || !got ? "h-full min-h-[30rem]" : ""}`}>
          <header className="flex items-start justify-between gap-3">
            <div aria-live="polite"><h2 id="viewer-title" className="text-xl font-bold leading-tight text-balance">{doc.title}</h2><p className="text-leaf">{about(t, doc)}</p></div>
            <button onClick={() => box.current?.close()} aria-label={t("Close")} className="grid size-11 shrink-0 place-items-center rounded-full bg-paper text-xl text-ink">×</button>
          </header>
          {!got && <p role="status" className="grid flex-1 place-items-center">{t("Opening…")}</p>}
          {got && "failed" in got && <p role="status">{t("This didn’t open. Check your connection, then close it and try again.")}</p>}
          {got && "sources" in got && <>
            {scan && <div className="min-h-0 flex-1"><ScanViewer key={id} sources={got.sources} label={t("Scan of {title}", { title: doc.title })} height="h-full" /></div>}
            <Learned key={`${id} cards`} doc={got.notes} onStory={() => page.current?.querySelector("[data-story]")?.scrollIntoView({ behavior: "smooth" })} />
          </>}
        </div>
        <div className="mx-auto max-w-3xl space-y-4 p-4 pb-8">
          {got && "sources" in got && <><DocNotes doc={got.notes} learned={false} /><p className="text-leaf">{got.citation}</p></>}
          {got && <Link href={`/documents/${id}?from=${personId}`} className="inline-flex min-h-12 items-center rounded-full border-2 border-leaf px-5 font-semibold">{t("Go to this document’s page")}</Link>}
        </div>
      </div>
      {docs.length > 1 && (
        <nav aria-label={t("Documents")} className="flex items-center justify-between bg-pine-deep px-4 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2">
          <button onClick={() => go(-1)} disabled={at === 0} aria-label={t("Previous document")} className={arrow}>←</button>
          <p>{t("Document {n} of {total}", { n: at + 1, total: docs.length })}</p>
          <button onClick={() => go(1)} disabled={at === docs.length - 1} aria-label={t("Next document")} className={arrow}>→</button>
        </nav>
      )}
    </dialog>
  );
}
