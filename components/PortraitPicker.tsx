"use client";
import { useT } from "@/components/Lang";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { faceAt, findFaces, type Spot } from "@/lib/faces";
import { browserClient } from "@/lib/supabase-browser";
import { aim, FaceCrop, held as hold, MOST, placed, shape, type View } from "./FaceCrop";
import { Undo } from "./Undo";

type Page = { url: string; bucket: string; path: string };
/** Who it’s for, and where their face is if it’s been marked. */
export type FaceStart = { who: string; page: number; x?: number; y?: number };
const OUT = 320;

/**
 * Lines a photo up in the circle someone has on the tree. It starts on their face if the phone finds one. Drag it, pinch it, save.
 * Only that small square is kept, so the tree never downloads full scans.
 */
export function LineUp({ documentId, pages, people, start, open, onClose, onSaved }: { documentId: string; pages: Page[]; people: { id: string; name: string }[]; start?: FaceStart | null; open: boolean; onClose: () => void; onSaved: (x: { save: number; name: string; from: string }) => void }) {
  const t = useT();
  const router = useRouter();
  const box = useRef<HTMLDialogElement>(null), stage = useRef<HTMLDivElement>(null), fingers = useRef(new Map<number, { x: number; y: number }>());
  const [page, setPage] = useState(start?.page ?? 0);
  const [who, setWho] = useState(start?.who ?? (people.length === 1 ? people[0].id : ""));
  /** Null until someone moves it, so it can still go to the face. */
  const [moved, setView] = useState<View | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [found, setFound] = useState<{ path: string; faces: Spot[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const name = people.find((p) => p.id === who)?.name ?? "", path = pages[page].path;
  useEffect(() => { if (open && !box.current!.open) box.current!.showModal(); if (!open) box.current!.close(); }, [open]);
  useEffect(() => {
    if (!open) return;
    let on = true;
    void findFaces(path).then((faces) => { if (on && faces) setFound({ path, faces }); });
    return () => { on = false; };
  }, [open, path]);
  // A picture that was replaced starts again.
  const [seen, setSeen] = useState(path);
  if (seen !== path) { setSeen(path); setSize(null); setView(null); }

  const faces = found?.path === path ? found.faces : [], marked = start?.x !== undefined && start.page === page && start.who === who ? { x: start.x, y: start.y ?? 0.5 } : null;
  const theirs = marked ? faceAt(faces, marked.x, marked.y) : faces.length === 1 ? faces[0] : undefined;
  const view = moved ?? (theirs && size ? aim(theirs, size) : marked ? { ...marked, zoom: 2.5 } : { x: 0.5, y: 0.4, zoom: 1 });
  const { across, down } = shape(size), held = (v: View) => hold(v, size), at = held(view);
  /** Moves by parts of the circle's width, then zooms. */
  const nudge = (dx: number, dy: number, by = 1) => setView((was) => { const v = held(was ?? view); return held({ x: v.x - dx / (across * v.zoom), y: v.y - dy / (down * v.zoom), zoom: v.zoom * by }); });
  const spread = () => { const [a, b] = [...fingers.current.values()]; return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0; };
  const middle = () => { const all = [...fingers.current.values()]; return { x: all.reduce((n, f) => n + f.x, 0) / all.length, y: all.reduce((n, f) => n + f.y, 0) / all.length }; };
  const drag = (e: PointerEvent) => {
    if (!fingers.current.has(e.pointerId)) return;
    const was = middle(), apart = spread(), wide = stage.current!.clientWidth;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const now = middle();
    nudge((now.x - was.x) / wide, (now.y - was.y) / wide, apart ? spread() / apart : 1);
  };
  const lift = (e: PointerEvent) => { fingers.current.delete(e.pointerId); };

  async function save() {
    setBusy(true); setError("");
    try {
      const db = await browserClient();
      const original = await db.storage.from(pages[page].bucket).download(pages[page].path);
      if (original.error) throw new Error();
      const bitmap = await createImageBitmap(original.data);
      const side = Math.min(bitmap.width, bitmap.height) / at.zoom;
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = OUT;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#2c6650";
      ctx.fillRect(0, 0, OUT, OUT);
      const k = OUT / side;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bitmap, OUT / 2 - at.x * bitmap.width * k, OUT / 2 - at.y * bitmap.height * k, bitmap.width * k, bitmap.height * k);
      bitmap.close();
      const face = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.88));
      if (!face) throw new Error();
      const path = `portraits/${who}/${crypto.randomUUID()}.jpg`;
      const up = await db.storage.from("derivatives").upload(path, face, { contentType: "image/jpeg" });
      if (up.error) throw new Error();
      const { data, error } = await db.rpc("choose_portrait", { p_person: who, p_document: documentId, p_path: path });
      if (error) throw new Error();
      onSaved({ save: data as number, name, from: path });
      router.refresh();
    } catch {
      setError(t("The picture wasn’t saved. Check your connection and try again."));
    } finally {
      setBusy(false);
    }
  }

  const chip = (on: boolean) => `min-h-11 rounded-full border-2 border-ink px-4 font-semibold ${on ? "bg-ink text-paper" : ""}`;
  return (
      <dialog ref={box} onClose={onClose} aria-label={t("Photo for the tree")} className="m-auto max-h-[96dvh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto overscroll-contain rounded-3xl bg-paper p-5 text-ink backdrop:bg-pine-deep/80">
        <h2 className="text-xl font-bold leading-tight">{t("Line up the face in the circle")}</h2>
        <p className="text-fern">{t("Drag to move the photo. Pinch to make it bigger or smaller.")}</p>
        {pages.length > 1 && <div className="mt-3 flex flex-wrap gap-2">{pages.map((_, i) => <button key={i} type="button" aria-pressed={i === page} onClick={() => setPage(i)} className={chip(i === page)}>{t("Page {n}", { n: i + 1 })}</button>)}</div>}
        <div ref={stage} role="group" tabIndex={0} aria-label={t("The photo in the circle. Use the arrow keys to move it, and plus or minus to change its size.")}
          className="relative mx-auto mt-3 aspect-square w-full max-w-[min(18rem,42dvh)] cursor-grab touch-none select-none overflow-hidden rounded-full bg-moss"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); if (fingers.current.size < 2) fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); }}
          onPointerMove={drag} onPointerUp={lift} onPointerCancel={lift}
          onKeyDown={(e) => { const move = ({ ArrowLeft: [-0.04, 0], ArrowRight: [0.04, 0], ArrowUp: [0, -0.04], ArrowDown: [0, 0.04], "+": [0, 0, 1.1], "=": [0, 0, 1.1], "-": [0, 0, 1 / 1.1] } as Record<string, [number, number, number?]>)[e.key]; if (move) { e.preventDefault(); nudge(...move); } }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img ref={(el) => { if (el?.complete && el.naturalWidth && !size) setSize({ w: el.naturalWidth, h: el.naturalHeight }); }} key={pages[page].url} src={pages[page].url} alt="" draggable={false} onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            className="pointer-events-none absolute max-w-none" style={size ? placed(at, size) : { opacity: 0 }} />
        </div>
        {faces.length > 1 && !theirs && <div className="mt-3"><p className="font-semibold">{people.length === 1 ? t("Tap {name}’s face", { name: name.split(" ")[0] }) : t("Tap a face")}</p>
          <div className="-mx-5 mt-1 flex gap-2 overflow-x-auto px-5 py-1">{faces.map((f, i) => <button key={i} type="button" aria-label={t("Face {n}", { n: i + 1 })} onClick={() => size && setView(aim(f, size))} className="rounded-full"><FaceCrop src={pages[page].url} spot={f} className="size-14" /></button>)}</div></div>}
        <label className="mt-3 block font-semibold">{t("Size")}
          <input type="range" min={0} max={Math.log(MOST)} step={0.01} value={Math.log(at.zoom)} onChange={(e) => setView({ ...at, zoom: Math.exp(Number(e.target.value)) })} className="block h-11 w-full accent-ink" />
        </label>
        {people.length > 1 ? (
          <label className="block font-semibold">{t("Who is it?")}
            <select value={who} onChange={(e) => setWho(e.target.value)} className="mt-1 block min-h-12 w-full rounded-xl border-2 border-moss bg-white px-3 font-normal">
              <option value="" disabled>{t("Choose a person")}</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        ) : <p className="text-center text-lg font-bold leading-tight">{name}</p>}
        <p role="alert" className="mt-2 font-semibold text-[#9c2f12] empty:hidden">{error}</p>
        <div className="mt-4 flex gap-2">
          <button type="button" disabled={busy || !who || !size || (faces.length > 1 && !theirs && !moved)} onClick={() => void save()} className="min-h-12 flex-1 rounded-full bg-ink px-5 font-semibold text-paper disabled:opacity-60">{busy ? t("Saving…") : t("Put it on the tree")}</button>
          <button type="button" disabled={busy} onClick={onClose} className="min-h-12 rounded-full border-2 border-ink px-5 font-semibold">{t("Not now")}</button>
        </div>
      </dialog>
  );
}

/** The button that opens it, on a photo's or document's page. */
export function PortraitPicker({ start, first, ...photo }: { documentId: string; pages: Page[]; people: { id: string; name: string }[]; /** Opens by itself for this person. */ start?: FaceStart | null; /** Nobody here has a picture yet, so it stands out. */ first?: boolean }) {
  const t = useT(), { pages, people } = photo;
  const [open, setOpen] = useState(!!start);
  const [done, setSaved] = useState<{ save: number; name: string; from: string } | null>(null);
  // Once the picture has been replaced, the button comes back.
  const saved = done && pages.some((p) => p.path === done.from) ? done : null;
  return (
    <div>
      {saved && <OnTheTree saved={saved} tree onUndone={() => setSaved(null)} />}
      {!saved && <button type="button" onClick={() => setOpen(true)} className={`flex min-h-12 w-full items-center justify-center rounded-full px-5 py-2 font-semibold leading-tight ${first ? "bg-ink text-paper" : "border-2 border-current"}`}>{people.length === 1 ? t("Use as {name}’s photo on the tree", { name: people[0].name.split(" ")[0] }) : t("Use a face as someone’s photo on the tree")}</button>}
      <LineUp {...photo} start={start} open={open} onClose={() => setOpen(false)} onSaved={(x) => { setSaved(x); setOpen(false); }} />
    </div>
  );
}

export function OnTheTree({ saved, tree, onUndone }: { saved: { save: number; name: string }; /** Offer the way there. */ tree?: boolean; onUndone: () => void }) {
  const t = useT();
  const undo = <Undo key={saved.save} quiet="dark" save={saved.save} onUndone={onUndone} />, said = <p role="status" className="font-semibold leading-snug">{t("Saved. This is now {name}’s photo on the tree.", { name: saved.name })}</p>;
  if (!tree) return <div className="flex items-center justify-between gap-3 rounded-xl bg-leaf px-3 pb-2 text-ink"><div className="pt-2">{said}</div>{undo}</div>;
  return <div className="rounded-xl bg-leaf p-3 text-ink">{said}<div className="flex flex-wrap items-baseline gap-x-4"><Link href="/" className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{t("See the tree")}</Link>{undo}</div></div>;
}
