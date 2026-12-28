"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { saveFamily } from "@/app/add/actions";
import { chooseFaces, photosOf, rememberFace, type FacePhoto } from "@/app/add/faces";
import { useT } from "@/components/Lang";
import { findFaces, isFace, printFaces, type Spot } from "@/lib/faces";
import { whyNot } from "@/lib/stale";
import { FaceCrop } from "./FaceCrop";
import { SAVE } from "./Fields";
import { Problem } from "./Problem";

/** What `face_choice` says about someone. `may` is who could say yes: themselves, or the owner for someone who doesn't use the app. */
export type FaceChoice = { yes: boolean; photos: number; may: "self" | "for them" | null; stop: boolean };
type Props = { person: string; name: string; choice: FaceChoice; me: boolean; canEdit: boolean };
const PLAIN = "min-h-12 w-full rounded-full border-2 border-moss px-5 font-semibold disabled:opacity-60";

/** Saying yes to being recognised in photos, showing the app your face, and taking it back. */
export function FaceOk({ person, name, choice, me, canEdit }: Props) {
  const t = useT(), router = useRouter(), [yes, setYes] = useState(choice.yes), [teaching, setTeaching] = useState(false), [learned, setLearned] = useState(choice.photos), [gone, setGone] = useState(false);
  const [error, setError] = useState(""), [busy, begin] = useTransition();
  const choose = (to: boolean) => begin(async () => {
    const r = await chooseFaces(person, to).catch((e) => ({ error: whyNot(e, t, t("That wasn’t saved. Check your connection and try again.")) }));
    setError(r.error ?? "");
    if (r.error) return;
    setYes(to); setGone(!to); setTeaching(to && canEdit);
    if (!to) setLearned(0);
  });
  if (!yes && !choice.may && !gone) return null;
  return (
    <div className="space-y-4 rounded-3xl bg-paper p-5 text-ink">
      <h2 className="text-2xl font-bold text-balance">{me ? t("Finding you in photos") : t("Finding {name} in photos", { name })}</h2>
      {gone ? <p role="status">{me ? t("Deleted. The app no longer knows your face.") : t("Deleted. The app no longer knows {name}’s face.", { name })}</p>
        : !yes ? <>
          <p>{me ? t("When someone adds a photo, the app can put your name forward by itself. A person still has to say it’s right.") : t("When someone adds a photo, the app can put {name}’s name forward by itself. A person still has to say it’s right.", { name })}</p>
          <p className="text-fern">{me ? t("Your face is turned into numbers and kept privately in this app, only for this. You can delete them at any time.") : t("Their face is turned into numbers and kept privately in this app, only for this. They can be deleted at any time.")}</p>
          <button type="button" disabled={busy} onClick={() => choose(true)} className={SAVE}>{busy ? t("Saving…") : me ? t("Yes, and I’m 18 or over") : t("{name} said yes, and is 18 or over", { name })}</button>
          {!me && <p className="text-sm text-fern">{t("Ask them first. This is only for people who don’t use the app themselves.")}</p>}
        </>
        : teaching ? <Teach person={person} me={me} name={name} done={(n) => { setTeaching(false); setLearned((was) => Math.max(was, n)); router.refresh(); }} />
        : <>
          <p role="status">{learned === 0 ? (me ? t("You’ve said yes. The app still needs to see your face.") : t("The app may recognise {name}, but still needs to see their face.", { name })) : learned === 1 ? (me ? t("The app knows your face from 1 photo.") : t("The app knows {name}’s face from 1 photo.", { name })) : me ? t("The app knows your face from {n} photos.", { n: learned }) : t("The app knows {name}’s face from {n} photos.", { name, n: learned })}</p>
          {canEdit && <button type="button" onClick={() => setTeaching(true)} className={learned ? PLAIN : SAVE}>{me ? t("Show it my face") : t("Show it their face")}</button>}
          {choice.stop || choice.may ? <button type="button" disabled={busy} onClick={() => choose(false)} className="min-h-11 font-semibold underline underline-offset-4">{me ? t("Stop, and delete my face") : t("Stop, and delete their face")}</button> : null}
        </>}
      <Problem error={error} className="text-[#9c2f12]" />
    </div>
  );
}

type Shown = { photo: FacePhoto; spot: Spot };
const same = (a: Shown, b: Shown) => a.photo === b.photo && a.spot === b.spot;
function Teach({ person, me, name, done }: { person: string; me: boolean; name: string; done: (n: number) => void }) {
  const t = useT(), [faces, setFaces] = useState<Shown[] | null>(null), [chosen, setChosen] = useState<Shown[]>([]), [at, setAt] = useState<number | null>(null), [error, setError] = useState("");
  useEffect(() => {
    let on = true;
    void (async () => {
      const photos = await photosOf(person).catch(() => []), all: Shown[] = [], sure: Shown[] = [];
      for (const photo of photos) {
        const found = ((await findFaces(photo.path)) ?? []).map((spot) => ({ photo, spot }));
        all.push(...found);
        const mine = photo.mark ? found.find((f) => isFace(photo.mark!, f.spot)) : photo.alone && found.length === 1 ? found[0] : undefined;
        if (mine && !sure.some((s) => s.photo.document === photo.document)) sure.push(mine);
      }
      if (on) { setFaces(all); setChosen(sure); }
    })();
    return () => { on = false; };
  }, [person]);
  const tap = (f: Shown) => setChosen((was) => (was.some((c) => same(c, f)) ? was.filter((c) => !same(c, f)) : [...was.filter((c) => c.photo.document !== f.photo.document), f]));
  const learn = async () => {
    let kept = 0;
    setError("");
    for (const [i, { photo, spot }] of chosen.entries()) {
      setAt(i);
      try {
        const [numbers] = (await printFaces(photo.path, [spot])) ?? [null];
        if (!numbers) continue;
        if (!(photo.mark && isFace(photo.mark, spot))) { const r = await saveFamily({ do: "tag", document: photo.document, person, page: photo.page, x: spot.x, y: spot.y }); if (r.error) throw new Error(r.error); }
        if (await rememberFace(photo.document, person, numbers, true)) kept++;
      } catch { break; }
    }
    setAt(null);
    if (kept) done(kept); else setError(t("Nothing was kept. The photo may be too small or from childhood. Try another one."));
  };
  if (!faces) return <p role="status">{t("Looking for faces…")}</p>;
  if (!faces.length) return <><p>{me ? t("There’s no photo of you here yet. Add one, and the app learns from it when you say it’s you.") : t("There’s no photo of {name} here yet. Add one, and the app learns from it when you say who it is.", { name })}</p><button type="button" onClick={() => done(0)} className={PLAIN}>{t("OK")}</button></>;
  return (
    <>
      <p>{me ? t("Tap your own face. Only photos from when you were grown up. A few from different years work best.") : t("Tap {name}’s face. Only photos from when they were grown up. A few from different years work best.", { name })}</p>
      <ul className="grid grid-cols-4 gap-3">{faces.map((f, i) => { const on = chosen.some((c) => same(c, f)); return (
        <li key={i}><button type="button" disabled={at !== null} aria-pressed={on} aria-label={t("Face {n}, in {photo}", { n: i + 1, photo: f.photo.title })} onClick={() => tap(f)} className={`relative block w-full rounded-full border-4 ${on ? "border-coral" : "border-transparent opacity-60"}`}><FaceCrop src={`/picture?page=${encodeURIComponent(f.photo.path)}`} spot={f.spot} className="aspect-square w-full" />{on && <span aria-hidden className="absolute -right-1 -top-1 grid size-7 place-items-center rounded-full bg-coral font-bold text-ink">✓</span>}</button></li>
      ); })}</ul>
      <button type="button" disabled={at !== null || !chosen.length} onClick={learn} className={SAVE}>{at !== null ? t("Learning {n} of {total}…", { n: at + 1, total: chosen.length }) : chosen.length === 1 ? t("Learn from 1 photo") : t("Learn from {n} photos", { n: chosen.length })}</button>
      {at !== null && <p role="status" className="text-sm text-fern">{t("The first time takes a little longer. Keep this page open.")}</p>}
      {at === null && <button type="button" onClick={() => done(0)} className="min-h-11 font-semibold underline underline-offset-4">{t("Not now")}</button>}
      <p role="alert" className="font-semibold text-[#9c2f12] empty:hidden">{error}</p>
    </>
  );
}
