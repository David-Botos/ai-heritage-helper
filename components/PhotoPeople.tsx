"use client";
import { useT } from "@/components/Lang";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { saveFamily } from "@/app/add/actions";
import { findFaces, isFace } from "@/lib/faces";
import type { Editing } from "@/lib/types";
import type { Asked } from "@/lib/who";
import { Problem } from "./Problem";
import { whyNot } from "@/lib/stale";
import { PortraitPicker, type FaceStart } from "./PortraitPicker";
import { Suggest } from "./Suggest";
import { Undo } from "./Undo";

export type Tagged = { id: string; name: string; portrait: boolean; page: number | null; x: number; y: number };
type Page = { url: string; bucket: string; path: string; page: number };

/** Who’s in a picture: tap a face, say who it is, and use it as their picture if they don’t have one. */
export function PhotoPeople({ documentId, pages, tagged, people, first, start, asked, dated }: { documentId: string; pages: Page[]; tagged: Tagged[]; people: Editing["people"]; /** The page to open on. */ first?: number | null; /** Whose photo for the tree to line up straight away. */ start?: string | null; /** Faces that have been asked about. */ asked: Asked[]; dated: boolean }) {
  const t = useT();
  const [at, setAt] = useState(() => Math.max(0, pages.findIndex((p) => p.page === first)));
  const [spot, setSpot] = useState<{ x: number; y: number } | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<{ save: number; said: string; face?: { who: string; page: number; x: number; y: number } } | null>(null);
  const [face, setFace] = useState<FaceStart | null>(() => {
    const p = start && tagged.find((x) => x.id === start), on = p ? pages.findIndex((x) => x.page === p.page) : -1;
    return p ? (on < 0 ? { who: p.id, page: 0 } : { who: p.id, page: on, x: p.x, y: p.y }) : null;
  });
  const [busy, begin] = useTransition();
  const [left, setLeft] = useState(0);
  useEffect(() => {
    let on = true;
    void Promise.all(pages.map(async (p) => ((await findFaces(p.path)) ?? []).filter((f) => !tagged.some((x) => x.page === p.page && isFace(x, f)) && !asked.some((a) => a.done && a.path === p.path && isFace(a.spot, f))).length)).then((n) => { if (on) setLeft(n.reduce((a, b) => a + b, 0)); });
    return () => { on = false; };
  }, [pages, tagged, asked]);
  const page = pages[at] ?? pages[0], here = tagged.filter((t) => t.page === page.page), loose = tagged.filter((t) => t.page === null);

  const run = (input: Parameters<typeof saveFamily>[0], said: string, then?: { who: string; page: number; x: number; y: number }) => begin(async () => {
    const r = await saveFamily(input).catch((e) => ({ save: null, error: whyNot(e, t, t("That wasn’t saved. Check your connection and try again.")) }));
    setError(r.error ?? "");
    if (r.error) return;
    setSpot(null); setText("");
    if (r.save !== null) setSaved({ save: r.save, said, face: then });
  });
  const tag = (p: { id: string; name: string }) => {
    if (!spot) return;
    const known = tagged.find((t) => t.id === p.id);
    run({ do: "tag", document: documentId, person: p.id, page: page.page, ...spot }, t("{name} is marked.", { name: p.name }), known?.portrait ? undefined : { who: p.id, page: at, ...spot });
  };

  return (
    <section className="space-y-4">
      <div className="rounded-2xl bg-paper p-5 text-ink">
        <h2 className="text-xl font-bold">{t("Who’s in it?")}</h2>
        <p className="text-fern">{t("Tap a face to say who it is.")}</p>
        {pages.length > 1 && <div className="mt-2 flex flex-wrap gap-2">{pages.map((p, i) => <button key={p.path} type="button" aria-pressed={i === at} onClick={() => { setAt(i); setSpot(null); }} className={`min-h-11 rounded-full border-2 border-ink px-4 font-semibold ${i === at ? "bg-ink text-paper" : ""}`}>{t("Page {n}", { n: i + 1 })}</button>)}</div>}
        <button type="button" aria-label={t("The photo. Tap a face, or press Enter to mark the middle and move it with the arrow keys.")}
          className="relative mx-auto mt-3 block w-fit overflow-hidden rounded-xl"
          onClick={(e) => { setSaved(null); setError(""); if (!e.detail) return setSpot((s) => s ?? { x: 0.5, y: 0.5 }); const r = e.currentTarget.getBoundingClientRect(); setSpot({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }); }}
          onKeyDown={(e) => { const step = ({ ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] } as Record<string, number[]>)[e.key]; if (step && spot) { e.preventDefault(); setSpot({ x: Math.min(1, Math.max(0, spot.x + step[0])), y: Math.min(1, Math.max(0, spot.y + step[1])) }); } }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={page.url} alt="" draggable={false} className="block max-h-[60dvh] w-auto max-w-full" />
          {here.map((t) => <span key={t.id} className="pointer-events-none absolute max-w-28 -translate-x-1/2 truncate rounded-full bg-pine-deep/90 px-2 text-sm font-semibold text-paper" style={{ left: `clamp(2.5rem, ${t.x * 100}%, calc(100% - 2.5rem))`, top: `min(calc(${t.y * 100}% + 1.5rem), calc(100% - 1.75rem))` }}>{t.name.split(" ")[0]}</span>)}
          {spot && <span aria-hidden className="pointer-events-none absolute size-14 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-coral" style={{ left: `${spot.x * 100}%`, top: `${spot.y * 100}%` }} />}
        </button>
        {tagged.length > 0 && !spot && <ul className="mt-4 divide-y divide-moss/25">{tagged.map((p) => (
          <li key={p.id} className="flex min-h-12 items-center justify-between gap-3"><Link href={`/people/${p.id}`} className="py-2 font-semibold underline underline-offset-4">{p.name}</Link><button type="button" disabled={busy} onClick={() => run({ do: "untag", document: documentId, person: p.id }, t("{name} isn’t marked in this any more.", { name: p.name }))} className="min-h-11 shrink-0 px-2 text-fern underline underline-offset-4">{t("Not them")}</button></li>
        ))}</ul>}
        {!spot && left > 0 && <Link href={`/documents/${documentId}/who`} className="mt-4 flex min-h-12 items-center justify-center rounded-full bg-ink px-5 font-semibold text-paper">{left === 1 ? t("Name 1 more face") : t("Name {n} more faces", { n: left })}</Link>}
        {!spot && !left && !dated && <Link href={`/documents/${documentId}/who?only=when`} className="mt-4 flex min-h-12 items-center justify-center rounded-full bg-ink px-5 font-semibold text-paper">{t("Say when it was taken")}</Link>}
        {spot && (
          <div className="mt-4 space-y-3">
            {loose.length > 0 && <div><p className="font-semibold">{t("Is it…")}</p><div className="mt-2 flex flex-wrap gap-2">{loose.map((t) => <button key={t.id} type="button" disabled={busy} onClick={() => tag(t)} className="min-h-11 rounded-full bg-leaf px-4 font-semibold disabled:opacity-60">{t.name}</button>)}</div></div>}
            <Suggest label={loose.length ? t("Or someone else") : t("Who is it?")} title={t("Tap to choose")} value={text} picked={null} options={people} onType={setText} onPick={tag} />
            <button type="button" onClick={() => setSpot(null)} className="min-h-11 font-semibold underline underline-offset-4">{t("Never mind")}</button>
          </div>
        )}
        <Problem error={error} />
        {saved && (
          <div className="mt-4 rounded-xl bg-leaf/50 p-3">
            <p role="status" className="font-semibold">{saved.said}</p>
            <div className="flex flex-wrap items-start gap-2">
              <Undo key={saved.save} save={saved.save} onUndone={() => setSaved((s) => s && { ...s, said: "", face: undefined })} />
              {saved.face && <button type="button" onClick={() => { setFace(saved.face!); setSaved(null); }} className="mt-2 min-h-12 rounded-full bg-ink px-5 font-semibold text-paper">{t("Use as their photo on the tree")}</button>}
            </div>
          </div>
        )}
        {tagged.length > 0 && !spot && <div className="mt-3"><PortraitPicker key={face ? `${face.who} ${face.x} ${face.y}` : "any"} documentId={documentId} pages={pages} people={tagged} start={face} first={!tagged.some((p) => p.portrait)} /></div>}
      </div>
    </section>
  );
}
