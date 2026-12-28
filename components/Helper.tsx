"use client";
import { useT } from "@/components/Lang";
import { mark } from "@/lib/i18n";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { saveFamily } from "@/app/add/actions";
import { faceAt, findFaces, type Spot } from "@/lib/faces";
import type { FaceTurn, HelperQuestion } from "@/lib/types";
import { Problem } from "./Problem";
import { forget, useKept } from "@/lib/kept";
import { whyNot } from "@/lib/stale";
import { FaceCrop } from "./FaceCrop";
import { LineUp, OnTheTree, type FaceStart } from "./PortraitPicker";
import { FIELD } from "./Suggest";
import { Undo } from "./Undo";

const SAID = { answered: mark("Thank you. That helps."), passed: mark("No problem. We’ll ask someone else.") };
type State = keyof typeof SAID;
type Last = { id: string; save: number; said: string };

/** A skipped question rests for a week on this phone. */
const SKIPPED = "skipped-questions", WEEK = 7 * 24 * 3600 * 1000;
function resting(): Record<string, number> {
  try { return Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem(SKIPPED) ?? "{}") as Record<string, number>).filter(([, at]) => Date.now() - at < WEEK)); } catch { return {}; }
}
/** Closing the card keeps it closed until the app is opened again. */
let closed = false;

/** Whose turn it is. What was just answered is left out at once, before the page has caught up. */
function useTurn(questions: HelperQuestion[]) {
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set()), [last, setLast] = useState<Last | null>(null);
  return {
    q: questions.find((x) => !gone.has(x.id)), last,
    rest: (ids: string[]) => setGone((was) => new Set([...was, ...ids])),
    saved: (x: Last) => { setGone((was) => new Set([...was, x.id])); setLast(x); },
    undone: () => { setGone((was) => new Set([...was].filter((id) => id !== last?.id))); setLast(null); },
    clear: () => setLast(null),
  };
}

/** Some questions have their own way to answer: a birthday, a face, or when a photo was taken. */
const placeFor = (q: HelperQuestion) => (q.topic === "birth" ? `/people/${q.person_id}?edit=birth` : q.topic === "face" ? `/documents/${q.document_id}/who?ask=${q.id}` : q.topic === "taken" ? `/documents/${q.document_id}/who?only=when` : null);

/** The box, and two ways out of it. */
function Answer({ q, focus, onSaved, onSkip }: { q: HelperQuestion; focus?: boolean; onSaved: (x: Last) => void; onSkip: () => void }) {
  const t = useT();
  const [text, setText] = useKept(`answer:${q.id}`), [error, setError] = useState("");
  const [busy, begin] = useTransition();
  const send = (state: State) => begin(async () => {
    const r = await saveFamily({ do: "answer", question: q.id, state, text }).catch((e) => ({ save: null, error: whyNot(e, t, t("That wasn’t saved. Check your connection and try again. What you typed is still here.")) }));
    setError(r.error ?? "");
    if (!r.error) forget(`answer:${q.id}`);
    if (r.save !== null) onSaved({ id: q.id, save: r.save, said: t(SAID[state]) });
  });
  const quiet = "min-h-11 px-2 font-semibold underline underline-offset-4 disabled:opacity-60", go = "flex min-h-12 w-full items-center justify-center rounded-full bg-ink px-5 font-semibold text-paper disabled:opacity-60";
  return (
    <div className="mt-3">
      {placeFor(q) ? <Link href={placeFor(q)!} className={go}>{t("Answer")}</Link> : (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); send("answered"); }}>
          <textarea aria-label={t("Your answer")} placeholder={t("A few words is enough")} autoFocus={focus} value={text} rows={2} maxLength={2000} onChange={(e) => setText(e.target.value)} className={`${FIELD} py-2`} />
          <button disabled={busy || !text.trim()} className={go}>{busy ? t("Saving…") : t("Save answer")}</button>
        </form>
      )}
      <div className="mt-1 flex justify-between"><button type="button" disabled={busy} onClick={() => send("passed")} className={quiet}>{t("I don’t know")}</button><button type="button" disabled={busy} onClick={onSkip} className={quiet}>{t("Skip")}</button></div>
      <Problem error={error} className="text-[#9c2f12]" />
    </div>
  );
}

const Thanks = ({ last, onUndone }: { last: Last; onUndone: () => void }) => <div className="rounded-xl bg-leaf/50 p-3"><p role="status" className="font-semibold">{last.said}</p><Undo key={last.save} save={last.save} onUndone={onUndone} /></div>;

/** On a document’s own page: one question about it. */
export function Helper({ questions, pages }: { questions: HelperQuestion[]; pages?: { page: number; url: string }[] }) {
  const t = useT(), { q, last, rest, saved, undone } = useTurn(questions);
  if (!q && !last) return null;
  return (
    <section id="helper" className="scroll-mt-4 space-y-4 rounded-2xl bg-paper p-5 text-ink">
      {last && <Thanks last={last} onUndone={undone} />}
      {q && <div><h2 className="text-sm font-semibold text-fern">{t("A question for you")}</h2>{q.spot && pages && <FaceCrop key={q.id} src={pages.find((p) => p.page === q.page)?.url ?? ""} spot={q.spot} className="my-2 size-24" />}<p className="text-xl font-bold leading-snug">{q.question}</p><Answer key={q.id} q={q} onSaved={saved} onSkip={() => rest([q.id])} /></div>}
    </section>
  );
}

type Found = { turn: FaceTurn; photo: FaceTurn["photos"][number]; start: FaceStart; /** Their face, or null if they have to be picked out. */ face: Spot | null };
/** The best picture of someone with a face in it. Undefined if there’s none, null if the phone couldn’t look. */
async function faceFor(turn: FaceTurn): Promise<Found | null | undefined> {
  let blind = false;
  for (const photo of turn.photos) {
    const { spot } = photo;
    if (spot) {
      const f = faceAt((await findFaces(photo.pages[spot.page].path)) ?? [], spot.x, spot.y);
      return { turn, photo, start: { who: turn.who.id, ...spot }, face: f ?? { x: spot.x, y: spot.y, w: 0.2, h: 0.2 } };
    }
    let best: { page: number; faces: Spot[]; score: number } | null = null;
    for (const [page, { path }] of photo.pages.slice(0, 4).entries()) {
      const faces = await findFaces(path);
      if (!faces) blind = true;
      if (!faces?.length) continue;
      const score = photo.alone ? Math.max(...faces.map((f) => f.h)) + Number(faces.length === 1) : -page;
      if (!best || score > best.score) best = { page, faces, score };
    }
    // Among several people, one face is still only a guess.
    if (best) return { turn, photo, start: { who: turn.who.id, page: best.page }, face: photo.alone && best.faces.length === 1 ? best.faces[0] : null };
  }
  return blind ? null : undefined;
}

/** What came last, so questions and photos take turns, also the next time the app is opened. */
const LAST = "last-card";

/** On the tree: one thing at a time, a question or a photo that could go above someone’s name. Tap to do it, skip to the next, or close it. */
export function QuestionCard({ questions, faces }: { questions: HelperQuestion[]; faces: FaceTurn[] }) {
  const t = useT(), { q, last, rest, saved, undone, clear } = useTurn(questions);
  const [ready, setReady] = useState(false), box = useRef<HTMLDialogElement>(null);
  const [passed, setPassed] = useState<ReadonlySet<string>>(new Set()), [found, setFound] = useState<Found | null>(null), [looking, setLooking] = useState(true);
  const [turn, setTurn] = useState<"question" | "photo">("question"), [lining, setLining] = useState(false), [put, setPut] = useState<{ save: number; name: string; id: string } | null>(null);
  // What was skipped is only known on the phone.
  useEffect(() => {
    const ids = Object.keys(resting());
    rest(ids); setPassed(new Set(ids)); setReady(!closed);
    try { if (localStorage.getItem(LAST) === "question") setTurn("photo"); } catch {}
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const keep = (id: string) => { try { localStorage.setItem(SKIPPED, JSON.stringify({ ...resting(), [id]: Date.now() })); } catch {} };
  const pass = (id: string) => setPassed((was) => new Set([...was, id]));
  // Looks for the next photo with a face in it, once the tree has settled.
  useEffect(() => {
    if (!ready) return;
    let on = true;
    const wait = setTimeout(async () => {
      for (const f of faces) {
        if (passed.has(f.id)) continue;
        const got = await faceFor(f);
        if (!on) return;
        if (got) { setFound(got); setLooking(false); return; }
        if (got === undefined) keep(f.id);
      }
      setFound(null); setLooking(false);
    }, 1200);
    return () => { on = false; clearTimeout(wait); };
  }, [faces, passed, ready]);
  const f = found && !passed.has(found.turn.id) ? found : null;
  // It never changes under a finger: while a photo is still being looked for, there’s no card.
  const show = turn === "photo" ? (f ? "photo" : looking ? null : q ? "question" : null) : q ? "question" : f ? "photo" : null;
  if (!ready || (!show && !(last || put))) return null;
  const next = (from: "question" | "photo") => { setTurn(from === "question" ? "photo" : "question"); try { localStorage.setItem(LAST, from); } catch {} };
  const skip = () => { if (!q) return; keep(q.id); clear(); setPut(null); rest([q.id]); next("question"); };
  const skipPhoto = () => { if (!f) return; keep(f.turn.id); setPut(null); setLooking(true); pass(f.turn.id); next("photo"); };
  const answered = (x: Last) => { saved(x); setPut(null); next("question"); };
  const close = () => { closed = true; setReady(false); };
  const cross = "grid size-11 shrink-0 place-items-center rounded-full text-2xl leading-none", main = "flex min-h-11 flex-1 items-center justify-center rounded-full bg-ink px-4 font-semibold text-paper", other = "min-h-11 rounded-full border-2 border-moss px-5 font-semibold";
  const shut = <button type="button" onClick={close} aria-label={t("Not now")} className={`${cross} -mr-1 -mt-1`}>×</button>;
  return (
    <div className="pointer-events-auto w-full px-4">
      <section aria-label={show === "photo" ? t("A photo for the tree") : t("A question for you")} className="mx-auto max-w-md rounded-2xl bg-paper p-3 text-ink shadow-xl">
        {put && <div className={show ? "mb-3" : ""}><OnTheTree saved={put} onUndone={() => { setPassed((was) => new Set([...was].filter((id) => id !== put.id))); setPut(null); }} /></div>}
        {show === "photo" && f ? <>
          <div className="flex items-start gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {f.face ? <FaceCrop key={f.turn.id} src={f.photo.pages[f.start.page].url} spot={f.face} className="size-16" /> : <img src={f.photo.pages[f.start.page].url} alt="" className="size-16 shrink-0 rounded-xl bg-leaf object-cover" />}
            <div className="min-w-0 flex-1"><p className="text-sm text-fern">{t("A photo for the tree")}</p><p className="font-bold leading-snug">{f.face ? t("Use this as {name}’s photo on the tree?", { name: f.turn.who.name }) : t("Which face is {name}’s?", { name: f.turn.who.name })}</p></div>
            {shut}
          </div>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={() => setLining(true)} className={main}>{f.face ? t("Line it up") : t("Choose the face")}</button>
            <button type="button" onClick={skipPhoto} className={other}>{t("Skip")}</button>
          </div>
        </> : show === "question" && q ? <>
          <div className="flex items-start gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {q.spot && q.pictures[0] ? <FaceCrop key={q.id} src={q.pictures[0]} spot={q.spot} className="size-16" /> : q.pictures[0] && <img src={q.pictures[0]} alt="" className="size-16 shrink-0 rounded-xl bg-leaf object-cover" />}
            <div className="min-w-0 flex-1">{q.about && <p className="truncate text-sm text-fern">{q.about}</p>}<p className="line-clamp-4 font-bold leading-snug">{q.question}</p></div>
            {shut}
          </div>
          <div className="mt-2 flex gap-2">
            {placeFor(q) ? <Link href={placeFor(q)!} className={main}>{t("Answer")}</Link>
              : <button type="button" onClick={() => box.current?.showModal()} className={main}>{t("Answer")}</button>}
            <button type="button" onClick={skip} className={other}>{t("Skip")}</button>
          </div>
        </> : looking && faces.length > 0 ? null : <div className="flex items-start gap-2"><p className="flex-1 self-center font-semibold">{t("Thank you. That’s all for now.")}</p><button type="button" onClick={close} aria-label={t("Dismiss")} className={cross}>×</button></div>}
      </section>
      {f && <LineUp key={f.turn.id} documentId={f.photo.document} pages={f.photo.pages} people={[f.turn.who]} start={f.start} open={lining} onClose={() => setLining(false)}
        onSaved={(x) => { setLining(false); clear(); setPut({ ...x, id: f.turn.id }); setLooking(true); pass(f.turn.id); next("photo"); }} />}
      {/* It opens at the top, where the keyboard can’t cover it. */}
      <dialog ref={box} aria-label={t("A question for you")} className="mx-auto mb-auto mt-[max(0.75rem,env(safe-area-inset-top))] max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto overscroll-contain rounded-3xl bg-paper p-5 text-ink backdrop:bg-pine-deep/80">
        <button type="button" onClick={() => box.current?.close()} aria-label={t("Close")} className="float-right ml-3 grid size-11 place-items-center rounded-full bg-ink text-xl text-paper">×</button>
        {last && <div className="mb-4 mr-14"><Thanks last={last} onUndone={undone} /></div>}
        {q ? <div key={q.id}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {q.pictures.length > 0 && <div className="flex gap-2 overflow-x-auto">{q.pictures.map((p) => <img key={p} src={p} alt="" className="h-[26dvh] w-auto rounded-xl bg-leaf" />)}</div>}
          {q.about && <p className="mt-3 text-sm text-fern">{q.about}</p>}
          <p className="text-xl font-bold leading-snug">{q.question}</p>
          <Answer q={q} focus onSaved={answered} onSkip={skip} />
        </div> : <p className="text-xl font-bold">{t("That’s all for now.")}</p>}
      </dialog>
    </div>
  );
}
