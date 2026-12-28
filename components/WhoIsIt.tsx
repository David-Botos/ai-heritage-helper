"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { saveFamily, type FamilyInput } from "@/app/add/actions";
import { rememberFace, whoLooksLike } from "@/app/add/faces";
import { useT } from "@/components/Lang";
import { MONTHS, type DateParts } from "@/lib/dates";
import { findFaces, isFace, printFaces, type Spot } from "@/lib/faces";
import { mark } from "@/lib/i18n";
import type { Editing } from "@/lib/types";
import type { WhoData } from "@/lib/who";
import { Problem } from "./Problem";
import { whyNot } from "@/lib/stale";
import { FaceCrop } from "./FaceCrop";
import { FaceOk, type FaceChoice } from "./FaceOk";
import { Chips, DateFields, numberOf, People, SAVE, Title } from "./Fields";
import { KinQuestions, useKin, type KinRelation } from "./Kin";
import type { Tagged } from "./PhotoPeople";
import { LineUp, OnTheTree } from "./PortraitPicker";
import { FIELD, Suggest } from "./Suggest";
import { Undo } from "./Undo";

type Who = { id: string; name: string };
type Page = { url: string; bucket: string; path: string; page: number };
type Face = { page: number; path: string; spot: Spot };
/** Someone the app thinks it knows (0022_recognise.sql). When it isn’t sure, the name is only offered first. */
type Guess = { face: Face; who: Who; sure: boolean };
type Step = { is: "names" | "people" | "when" | "done" } | { is: "face"; face: Face };
type FaceInput = Extract<FamilyInput, { do: "face" }>;
type Named = Who & { portrait: boolean; /** Their face is in it, not only their name. */ seen: boolean; face?: Face };
type Props = WhoData & {
  documentId: string; pages: Page[]; tagged: Tagged[]; people: Editing["people"]; /** Who’s signed in, in the tree. */ me: string | null;
  /** The save this carries on with, so one undo takes back everything. */ set: number | null;
  /** The day the camera wrote down. */ taken: { year: number; month: number; day: number } | null;
  /** The question that was tapped. */ first: string | null; /** Who has said yes to being recognised, and from how many photos they’re known. */ known: { person_id: string; photos: number }[]; /** Whether whoever’s holding the phone has. */ mine: FaceChoice | null; only: "when" | null; dated: boolean; canDate: boolean; /** Who has a photo on the tree already. */ portraits: string[];
};

const RELATIONS = [["parent", mark("Parent")], ["sibling", mark("Brother or sister")], ["partner", mark("Husband, wife or partner")], ["child", mark("Child")], ["family", mark("Family, not sure how")]] as const;
const CLOSE = [["friend", mark("Friend")], ["honorary aunt or uncle", mark("Like an aunt or uncle")], ["godparent", mark("Godparent")], ["neighbour", mark("Neighbour")]] as const;
type Relation = (typeof RELATIONS)[number][0] | (typeof CLOSE)[number][0];
const isKin = (r: Relation): r is KinRelation => r === "parent" || r === "sibling" || r === "partner" || r === "child";
const PLAIN = "min-h-12 w-full rounded-full border-2 border-moss px-5 font-semibold disabled:opacity-60", PICK = "min-h-11 rounded-full bg-leaf px-4 font-semibold disabled:opacity-60";
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** The same person again: only their own list order matters. */
const unique = (list: (Who | undefined)[]) => list.filter((p, i): p is Who => !!p && list.findIndex((x) => x?.id === p.id) === i);

export function WhoIsIt(props: Props) {
  const { documentId, pages, tagged, people, kin, years, asked, me, taken, first, only, dated, canDate, known } = props;
  const t = useT(), router = useRouter(), top = useRef<HTMLDivElement>(null);
  const [faces, setFaces] = useState<Face[] | null>(null), [at, setAt] = useState(0), [set, setSet] = useState(props.set);
  const [named, setNamed] = useState<Named[]>(() => tagged.map((p) => ({ id: p.id, name: p.name, portrait: p.portrait, seen: p.page !== null, face: undefined })));
  const [placed, setPlaced] = useState<ReadonlySet<string>>(() => new Set(tagged.filter((p) => p.page !== null).map((p) => p.id)));
  const [guesses, setGuesses] = useState<Guess[]>([]), [wrong, setWrong] = useState<ReadonlySet<Face>>(new Set()), [agreed, setAgreed] = useState<ReadonlySet<Face>>(new Set());
  const [nobody, setNobody] = useState(false), [changed, setChanged] = useState(false), [error, setError] = useState(""), [busy, begin] = useTransition();
  // Kept from the start: once a date is saved the page knows it, and the steps would shift.
  const [askWhen] = useState(canDate && (!dated || only === "when"));

  // Decided once, when the phone has looked: answers change what’s saved, not what’s next.
  useEffect(() => {
    if (only) { setFaces([]); return; }
    let on = true;
    void Promise.all(pages.map(async (p) => ((await findFaces(p.path)) ?? []).map((spot) => ({ page: p.page, path: p.path, spot })))).then((found) => {
      if (!on) return;
      const all = found.flat(), start = asked.find((a) => a.id === first && pages.some((p) => p.path === a.path));
      // A face somebody couldn’t name is asked about, even if this phone doesn’t find it.
      const open = asked.filter((a) => !a.done && !all.some((f) => f.path === a.path && isFace(a.spot, f.spot)));
      const left = [...all, ...open].filter((f) => !tagged.some((p) => p.page === f.page && isFace(p, f.spot)) && !asked.some((a) => a.done && a.path === f.path && isFace(a.spot, f.spot)));
      const begins = start && left.findIndex((f) => f.path === start.path && isFace(start.spot, f.spot));
      if (begins && begins > 0) left.unshift(...left.splice(begins, 1));
      const list: Face[] = left.map(({ page, path, spot }) => ({ page, path, spot }));
      const show = (found: Guess[]) => { if (!on) return; setGuesses(found); setNobody(!all.length && !open.length); setFaces(list); };
      if (!list.length || !known.some((k) => k.photos)) { show([]); return; }
      void recognise(list).then(show, () => show([]));
    });
    // The phone turns each face into numbers, and the database says who they’re like.
    const recognise = async (list: Face[]): Promise<Guess[]> => {
      const asking = list.slice(0, 40), by = new Map<Face, number[] | null>();
      for (const p of pages) {
        const here = asking.filter((f) => f.path === p.path), got = here.length ? await printFaces(p.path, here.map((f) => f.spot)) : null;
        here.forEach((f, i) => by.set(f, got?.[i] ?? null));
      }
      const all = asking.map((f) => by.get(f) ?? null);
      if (!all.some(Boolean)) return [];
      return (await whoLooksLike(documentId, all, taken?.year ?? null)).flatMap((g) => { const p = people.find((x) => x.id === g.person_id); return p && asking[g.face] ? [{ face: asking[g.face], who: { id: p.id, name: p.name }, sure: g.sure }] : []; });
    };
    return () => { on = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { top.current?.scrollIntoView({ block: "start" }); }, [at]);

  const sure = guesses.filter((g) => g.sure), asks = (faces ?? []).filter((f) => !agreed.has(f));
  const steps: Step[] = [...(sure.length ? [{ is: "names" } as const] : []), ...asks.map((face) => ({ is: "face", face }) as const), ...(nobody ? [{ is: "people" } as const] : []), ...(askWhen ? [{ is: "when" } as const] : []), { is: "done" }];
  const now = steps[at], step = now.is, face = now.is === "face" ? now.face : null;
  const run = (work: () => Promise<{ save: number | null; person?: string; error?: string } | null>, then?: (person: string | null) => void) => begin(async () => {
    const r = await work().catch((e) => ({ save: null, person: undefined, error: whyNot(e, t, t("That wasn’t saved. Check your connection and try again. What you typed is still here.")) }));
    setError(r?.error ?? "");
    if (r?.error) return;
    if (r?.save != null) { setSet(r.save); setChanged(true); }
    then?.(r?.person ?? null);
    setAt(at + 1);
  });
  /** One yes for every name that’s right. The others are asked about, one at a time. */
  const agree = () => {
    const right = sure.filter((g) => !wrong.has(g.face)), hadThem = (p: Named) => sure.some((g) => g.face === p.face);
    run(async () => {
      let last: { save: number | null; error?: string } | null = null, save = set;
      for (const g of right) {
        last = await saveFamily({ do: "face", document: documentId, page: g.face.page, spot: g.face.spot, who: "person", person: g.who.id, name: null, near: null, relation: null, others: [], kind: null, living: "unknown", set: save });
        if (last.error) return last;
        save = last.save ?? save;
      }
      return last;
    }, () => {
      setAgreed(new Set(right.map((g) => g.face)));
      // Someone named here before, and now said to be wrong, stays until that face gets its new answer.
      setNamed((was) => [...was.filter((p) => !right.some((g) => g.who.id === p.id || g.face === p.face)), ...right.map((g) => ({ ...g.who, portrait: was.find((p) => p.id === g.who.id)?.portrait ?? props.portraits.includes(g.who.id), seen: true, face: g.face }))]);
      setPlaced((was) => new Set([...[...was].filter((id) => !named.some((p) => p.id === id && hadThem(p) && right.some((g) => g.face === p.face))), ...right.map((g) => g.who.id)]));
    });
  };
  const nameFace = (who: FaceInput["who"], more: Partial<FaceInput> = {}, name?: string) => face && run(
    () => saveFamily({ do: "face", document: documentId, page: face.page, spot: face.spot, who, person: null, name: null, near: null, relation: null, others: [], kind: null, living: "unknown", set, ...more }),
    (person) => {
      // Going back and answering again takes away whoever was here.
      const others = named.filter((p) => p.face !== face && p.id !== person), before = named.find((p) => p.id === person);
      setNamed(person ? [...others, { id: person, name: before?.name ?? name ?? "", portrait: before?.portrait ?? props.portraits.includes(person), seen: true, face: before?.face && before.face !== face ? before.face : face }] : others);
      setPlaced((was) => { const now = new Set(was); for (const p of named) if (p.face === face) now.delete(p.id); if (person) now.add(person); return now; });
    });

  const link = (id: string | null) => { const p = id && (named.find((x) => x.id === id) ?? people.find((x) => x.id === id)); return p ? { id: p.id, name: p.name } : undefined; };
  const page = face && pages.find((p) => p.page === face.page)!, free = (p: Who) => !placed.has(p.id) || named.some((n) => n.id === p.id && n.face === face);
  // Likely people first: said to be in it, then whoever’s holding the phone, then the close family of who’s been named.
  const near = named.filter((p) => p.face).flatMap((p) => { const k = kin[p.id]; return k ? [...k.partners, ...k.children, ...k.parents] : []; });
  const likely = unique([...named.filter((p) => p.face === face), ...guesses.filter((g) => g.face === face && !g.sure).map((g) => g.who), ...named.filter((p) => !p.face), link(me), ...near.map(link)]).filter(free).slice(0, 5);

  return (
    <div ref={top} className="scroll-mt-4">
      <div className="flex min-h-11 items-center justify-between font-semibold text-leaf">
        {at > 0 && step !== "done" ? <button type="button" disabled={busy} onClick={() => { setError(""); setAt(at - 1); }} className="min-h-11">← {t("Back")}</button> : <span />}
        {step !== "done" && <Link href={`/documents/${documentId}`} className="inline-flex min-h-11 items-center underline underline-offset-4">{t("Finish later")}</Link>}
      </div>
      <section className="mt-1 rounded-3xl bg-paper p-5 text-ink">
        {!faces ? <div className="space-y-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={pages[0].url} alt="" className="mx-auto max-h-[50dvh] w-auto rounded-xl bg-leaf" /><p role="status" className="text-center text-lg font-semibold">{t("Saved. Looking for faces…")}</p>{known.some((k) => k.photos) && <p className="text-center text-sm text-fern">{t("The first time takes a little longer. Keep this page open.")}</p>}
        </div>
          : face ? <WhoStep key={at} face={face} url={page!.url} alone={faces.length === 1} count={asks.length > 1 ? t("Face {n} of {total}", { n: asks.indexOf(face) + 1, total: asks.length }) : null} likely={likely} people={people.filter(free)} everyone={people}
              around={unique([...named.filter((p) => p.face !== face), link(me)])} kin={kin} link={link} busy={busy} save={nameFace} />
          : step === "names" ? <Names guesses={sure} wrong={wrong} busy={busy} yes={agree} url={(f) => pages.find((p) => p.page === f.page)!.url} whole={faces.length > 1}
              flip={(f) => setWrong((was) => { const next = new Set(was); if (!next.delete(f)) next.add(f); return next; })} no={() => { setWrong(new Set(sure.map((g) => g.face))); setAgreed(new Set()); setAt(at + 1); }} />
          : step === "people" ? <Nobody people={people} start={named} photo={pages[0].url} busy={busy} next={(list) => {
              const added = list.filter((p) => !tagged.some((x) => x.id === p.id));
              run(async () => {
                let last: { save: number | null; error?: string } | null = null, now = set;
                for (const p of added) { last = await saveFamily({ do: "face", document: documentId, page: null, spot: null, who: "person", person: p.id, name: null, near: null, relation: null, others: [], kind: null, living: "unknown", set: now }); if (last.error) return last; now = last.save; }
                return last;
              }, () => setNamed(list.map((p) => named.find((x) => x.id === p.id) ?? { ...p, portrait: true, seen: false })));
            }} />
          : step === "when" ? <When key={at} photo={pages[0].url} named={named} years={years} taken={taken} busy={busy}
              save={(w) => run(() => saveFamily({ do: "taken", document: documentId, year: null, month: null, day: null, about: false, person: null, age: null, unknown: false, set, ...w }))} />
          : <Done documentId={documentId} pages={pages} named={named} set={changed || props.set ? set : null} fresh={!!props.set} known={known} me={me} mine={props.mine} onUndone={() => router.replace(props.set ? "/documents" : `/documents/${documentId}`)} />}
        <Problem error={error} className="mt-3 text-[#9c2f12]" />
      </section>
    </div>
  );
}

/** Where this face is in the whole photo. */
function Whole({ url, spot }: { url: string; spot: Spot }) {
  return (
    <span className="relative block overflow-hidden rounded-xl">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="" className="block max-h-40 w-auto max-w-full" />
      <span aria-hidden className="absolute rounded-full border-[3px] border-coral" style={{ left: `${(spot.x - spot.w * 0.8) * 100}%`, top: `${(spot.y - spot.h * 0.8) * 100}%`, width: `${spot.w * 160}%`, height: `${spot.h * 160}%` }} />
    </span>
  );
}

/** The names the app puts forward, for a person to say yes to. */
function Names({ guesses, wrong, whole, url, busy, yes, no, flip }: { guesses: Guess[]; wrong: ReadonlySet<Face>; /** There are more faces in it. */ whole: boolean; url: (f: Face) => string; busy: boolean; yes: () => void; no: () => void; flip: (f: Face) => void }) {
  const t = useT(), [first] = guesses;
  if (guesses.length === 1) return (
    <div className="space-y-5">
      <div className="flex items-center justify-center gap-4"><FaceCrop src={url(first.face)} spot={first.face.spot} className={whole ? "size-36" : "size-52"} />{whole && <Whole url={url(first.face)} spot={first.face.spot} />}</div>
      <Title>{t("Is this {name}?", { name: first.who.name })}</Title>
      <div className="grid gap-2"><button type="button" disabled={busy} onClick={yes} className={SAVE}>{busy ? t("Saving…") : t("Yes")}</button><button type="button" disabled={busy} onClick={no} className={PLAIN}>{t("No, someone else")}</button></div>
    </div>
  );
  const left = guesses.filter((g) => !wrong.has(g.face)).length;
  return (
    <div className="space-y-5">
      <div><Title>{t("Are these names right?")}</Title><p className="mt-1">{t("The app thinks it knows them. Tap a name that’s wrong.")}</p></div>
      <ul className="grid grid-cols-2 gap-x-3 gap-y-5">{guesses.map((g) => { const off = wrong.has(g.face); return (
        <li key={g.who.id}><button type="button" disabled={busy} aria-pressed={!off} onClick={() => flip(g.face)} className="flex w-full flex-col items-center gap-2 text-center font-semibold leading-tight">
          <FaceCrop src={url(g.face)} spot={g.face.spot} className={`size-28 ${off ? "opacity-50" : ""}`} /><span className={off ? "line-through" : "underline underline-offset-4"}>{g.who.name}</span>{off && <span className="text-sm text-[#9c2f12]">{t("Not them")}</span>}</button></li>
      ); })}</ul>
      <button type="button" disabled={busy} onClick={left ? yes : no} className={SAVE}>{busy ? t("Saving…") : left === guesses.length ? t("Yes, all right") : left ? t("The others are right") : t("Next")}</button>
    </div>
  );
}

function WhoStep({ face, url, alone, count, likely, people, everyone, around, kin, link, busy, save }: {
  face: Face; url: string; alone: boolean; count: string | null; likely: Who[]; people: Editing["people"]; everyone: Editing["people"]; around: Who[]; kin: WhoData["kin"]; link: (id: string) => Who | undefined; busy: boolean;
  save: (who: FaceInput["who"], more?: Partial<FaceInput>, name?: string) => void;
}) {
  const t = useT(), [text, setText] = useState(""), [fresh, setFresh] = useState(false), typed = text.trim(), known = everyone.filter((p) => [p.name, ...p.also].some((n) => n.toLowerCase().includes(typed.toLowerCase())));
  const pick = (p: Who) => save("person", { person: p.id }, p.name);
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-center gap-4"><FaceCrop src={url} spot={face.spot} className={alone ? "size-52" : "size-36"} />{!alone && <Whole url={url} spot={face.spot} />}</div>
      {fresh ? <NewPerson name={typed} everyone={everyone} around={around} kin={kin} link={link} busy={busy} save={save} back={() => setFresh(false)} /> : <>
        <div>{count && <p className="font-semibold text-fern">{count}</p>}<Title>{t("Who is this?")}</Title></div>
        {likely.length > 0 && <div className="flex flex-wrap gap-2">{likely.map((p) => <button key={p.id} type="button" disabled={busy} onClick={() => pick(p)} className={PICK}>{p.name}</button>)}</div>}
        <Suggest label={likely.length ? t("Or type a name") : t("Type a name")} title={t("Already here. Is it one of them?")} value={text} picked={null} options={people} onType={setText} onPick={pick} />
        {typed.length > 1 && <button type="button" disabled={busy} onClick={() => setFresh(true)} className={/* Someone who’s here already comes first, so nobody is added twice. */ known.length ? PLAIN : SAVE}>{known.some((p) => [p.name, ...p.also].some((n) => same(n, typed))) ? t("Someone else called {name}", { name: typed }) : t("{name} is new here", { name: typed })}</button>}
        <div className="grid gap-2 border-t-2 border-moss/20 pt-4">
          <button type="button" disabled={busy} onClick={() => save("unknown")} className={PLAIN}>{t("I don’t know")}</button>
          <button type="button" disabled={busy} onClick={() => save("other")} className={PLAIN}>{t("Skip, not family or a friend")}</button>
        </div>
      </>}
    </div>
  );
}

function NewPerson({ name, everyone, around, link, kin, busy, save, back }: { name: string; everyone: Editing["people"]; around: Who[]; link: (id: string) => Who | undefined; kin: WhoData["kin"]; busy: boolean; save: (who: FaceInput["who"], more?: Partial<FaceInput>, name?: string) => void; back: () => void }) {
  const t = useT(), [near, setNear] = useState<Who | null>(null), [text, setText] = useState("");
  return (
    <div className="space-y-4">
      <Title>{t("How do we know {name}?", { name })}</Title>
      {!near ? <>
        <p>{t("Choose someone here they’re related or close to.")}</p>
        {around.length > 0 && <div className="flex flex-wrap gap-2">{around.map((p) => <button key={p.id} type="button" onClick={() => setNear(p)} className={PICK}>{p.name}</button>)}</div>}
        <Suggest label={around.length ? t("Or someone else") : t("Type a name")} title={t("Tap to choose")} value={text} picked={null} options={everyone} onType={setText} onPick={(p) => setNear({ id: p.id, name: p.name })} />
        <button type="button" onClick={back} className="min-h-11 font-semibold underline underline-offset-4">{t("Never mind")}</button>
      </> : <Tie key={near.id} name={name} near={near} parents={(kin[near.id]?.parents ?? []).flatMap((x) => link(x) ?? [])} partners={(kin[near.id]?.partners ?? []).flatMap((x) => link(x) ?? [])} busy={busy} save={save} back={() => setNear(null)} />}
    </div>
  );
}

function Tie({ name, near, parents, partners, busy, save, back }: { name: string; near: Who; parents: Who[]; partners: Who[]; busy: boolean; save: (who: FaceInput["who"], more?: Partial<FaceInput>, name?: string) => void; back: () => void }) {
  const t = useT(), kin = useKin(parents, partners), [relation, setRelation] = useState<Relation | null>(null), [living, setLiving] = useState<"living" | "deceased" | "unknown">("unknown");
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (relation) save("new", { name, near: near.id, relation, living, ...(isKin(relation) ? kin.links(relation) : {}) }, name); }}>
      <Chips label={t("Family. They are {name}’s…", { name: near.name })} options={RELATIONS} value={relation as (typeof RELATIONS)[number][0]} set={setRelation} />
      <Chips label={t("Or close to the family")} options={CLOSE} value={relation as (typeof CLOSE)[number][0]} set={setRelation} />
      {relation && isKin(relation) && <KinQuestions relation={relation} kin={kin} />}
      {relation && <Chips label={t("Are they living?")} options={[["living", t("Yes")], ["deceased", t("No")], ["unknown", t("Not sure")]] as const} value={living} set={setLiving} />}
      {relation && !isKin(relation) && <p className="text-sm text-fern">{relation === "family" ? t("They get their own page now. When someone knows how they’re related, they can be put in their place on the tree.") : t("They get their own page, under “Close to the family”. If they turn out to be related, they can be put on the tree later.")}</p>}
      <button disabled={busy || !relation || (relation === "sibling" && parents.length > 0 && !kin.shared.length)} className={SAVE}>{busy ? t("Saving…") : t("Add {name}", { name })}</button>
      <button type="button" onClick={back} className="min-h-11 font-semibold underline underline-offset-4">{t("Not {name}, someone else", { name: near.name })}</button>
    </form>
  );
}

/** No face was found, as on a gravestone or in a blurred picture. */
function Nobody({ people, start, photo, busy, next }: { people: Editing["people"]; start: Who[]; photo: string; busy: boolean; next: (list: Who[]) => void }) {
  const t = useT(), [who, setWho] = useState<Who[]>(start.map(({ id, name }) => ({ id, name })));
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); next(who); }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={photo} alt="" className="mx-auto max-h-[34dvh] w-auto rounded-xl" />
      <Title>{t("Who is this photo about?")}</Title>
      <p>{t("No faces were found. Leave it empty if it’s about nobody in particular.")}</p>
      <People label={t("Type a name")} people={people} chosen={who} set={setWho} />
      <button disabled={busy} className={SAVE}>{busy ? t("Saving…") : t("Next")}</button>
    </form>
  );
}

type Answer = Partial<Extract<FamilyInput, { do: "taken" }>>;
function When({ photo, named, years, taken, busy, save }: { photo: string; named: Named[]; years: WhoData["years"]; taken: Props["taken"]; busy: boolean; save: (w: Answer) => void }) {
  const t = useT();
  const [way, setWay] = useState<"copy" | "choose" | "year" | "age">(taken ? "copy" : "choose");
  const [date, setDate] = useState<DateParts>({ day: "", month: "", year: "", about: false }), [who, setWho] = useState<string | null>(named.length === 1 ? named[0].id : null), [age, setAge] = useState("");
  const [doubt, setDoubt] = useState<{ text: string; answer: Answer } | null>(null);
  const person = named.find((p) => p.id === who), born = person && years[person.id]?.born;
  /** A year someone in the photo can’t have lived in means the year is wrong, or the name. */
  const check = (year: number | null, answer: Answer) => {
    const odd = year ? named.filter((p) => p.seen).map((p) => ({ p, y: years[p.id] ?? {} })).find(({ y }) => (y.born && year < y.born) || (y.died && year > y.died)) : undefined;
    if (!odd) return save(answer);
    setDoubt({ answer, text: odd.y.born && year! < odd.y.born ? t("{name} was born in {born}, after {year}.", { name: odd.p.name, born: odd.y.born, year: year! }) : t("{name} died in {died}, before {year}.", { name: odd.p.name, died: odd.y.died!, year: year! }) });
  };
  let body: ReactNode;
  if (doubt) body = <>
    <Title>{t("Is that right?")}</Title><p className="text-lg">{doubt.text}</p><p>{t("The date may be off, or a face may have the wrong name. To change a name, go back.")}</p>
    <button type="button" onClick={() => setDoubt(null)} className={SAVE}>{t("Change the date")}</button><button type="button" disabled={busy} onClick={() => save(doubt.answer)} className={PLAIN}>{t("It’s right, keep it")}</button>
  </>;
  else if (way === "copy" && taken) body = <>
    <Title>{t("Was this taken on {date}?", { date: t.date(`${taken.day} ${MONTHS[taken.month - 1]} ${taken.year}`) })}</Title>
    <p>{t("That’s the date the camera saved. If you took a picture of an old photo, it’s only the day you did that.")}</p>
    <button type="button" disabled={busy} onClick={() => check(taken.year, taken)} className={SAVE}>{busy ? t("Saving…") : t("Yes")}</button>
    <button type="button" disabled={busy} onClick={() => setWay("choose")} className={PLAIN}>{t("No, the photo is older")}</button>
  </>;
  else if (way === "year") body = <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); check(numberOf(date.year), { year: numberOf(date.year), month: numberOf(date.month), day: numberOf(date.day), about: date.about }); }}>
    <Title>{t("When was this taken?")}</Title><p>{t("Only the year is fine.")}</p><DateFields date={date} set={setDate} />
    <button disabled={busy || date.year.length !== 4} className={SAVE}>{busy ? t("Saving…") : t("Save")}</button><button type="button" onClick={() => setWay("choose")} className="min-h-11 font-semibold underline underline-offset-4">{t("Never mind")}</button>
  </form>;
  else if (way === "age") body = <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); check(born ? born + Number(age) : null, { person: who, age: Number(age) }); }}>
    <Title>{t("How old was someone?")}</Title>
    <Chips label={t("Who?")} options={named.map((p) => [p.id, p.name] as const)} value={who} set={setWho} />
    <label className="block font-semibold">{t("About how old here?")}<input inputMode="numeric" maxLength={3} value={age} autoComplete="off" onChange={(e) => setAge(e.target.value.replace(/\D/g, ""))} className={`${FIELD} block max-w-28 font-normal`} /></label>
    {person && age && <p role="status" className="rounded-xl bg-leaf/50 p-3">{born ? t("Then it was taken about {year}.", { year: born + Number(age) }) : t("Nobody has said when {name} was born yet. Once someone does, the year fills itself in.", { name: person.name })}</p>}
    <button disabled={busy || !who || !age} className={SAVE}>{busy ? t("Saving…") : t("Save")}</button><button type="button" onClick={() => setWay("choose")} className="min-h-11 font-semibold underline underline-offset-4">{t("Never mind")}</button>
  </form>;
  else body = <>
    <Title>{t("When was this taken?")}</Title>
    <div className="grid gap-2">
      <button type="button" onClick={() => setWay("year")} className={SAVE}>{t("I know the year, or roughly")}</button>
      {named.length > 0 && <button type="button" onClick={() => setWay("age")} className={SAVE}>{t("I know how old someone was")}</button>}
      <button type="button" disabled={busy} onClick={() => save({ unknown: true })} className={PLAIN}>{t("I don’t know")}</button>
    </div>
  </>;
  // eslint-disable-next-line @next/next/no-img-element
  return <div className="space-y-4"><img src={photo} alt="" className="mx-auto max-h-[34dvh] w-auto rounded-xl" />{body}</div>;
}

function Done({ documentId, pages, named, set, fresh, known, me, mine, onUndone }: { known: Props["known"]; me: string | null; mine: FaceChoice | null; documentId: string; pages: Page[]; named: Named[]; set: number | null; fresh: boolean; onUndone: () => void }) {
  const t = useT();
  // Learns from what was just confirmed, for those who’ve said yes. The date is known by now, so the database can leave out childhood photos.
  useEffect(() => {
    void (async () => {
      for (const p of named) if (p.face && known.some((k) => k.person_id === p.id)) {
        const [numbers] = (await printFaces(p.face.path, [p.face.spot])) ?? [null];
        if (numbers) await rememberFace(documentId, p.id, numbers, false).catch(() => false);
      }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Kept from the start: once they say yes the page knows it, but they still have to show their face.
  const [meHere] = useState(() => (mine?.may && !mine.yes ? named.find((p) => p.id === me && p.face) : undefined));
  const bare = named.filter((p) => p.face && !p.portrait);
  // With one new face, the circle opens by itself. With more, they choose.
  const [lining, setLining] = useState<string | null>(bare.length === 1 && named.length === 1 ? bare[0].id : null), [put, setPut] = useState<{ save: number; name: string; id: string }[]>([]);
  const who = bare.find((p) => p.id === lining), left = bare.filter((p) => !put.some((x) => x.id === p.id));
  return (
    <div className="space-y-4">
      <div><Title>{t("Done. Thank you.")}</Title>
        {named.length > 0 && <p className="mt-1">{named.length === 1 ? t("This photo is now on 1 person’s page:") : t("This photo is now on {n} people’s pages:", { n: named.length })}</p>}
        {named.length > 0 && <ul className="mt-1 flex flex-wrap gap-x-4">{named.map((p) => <li key={p.id}><Link href={`/people/${p.id}`} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{p.name}</Link></li>)}</ul>}</div>
      {put.map((x) => <OnTheTree key={x.save} saved={x} onUndone={() => setPut((was) => was.filter((y) => y !== x))} />)}
      {left.length > 0 && <div><p className="font-semibold">{t("No photo on the tree yet. Tap to add one:")}</p>
        <ul className="mt-2 flex flex-wrap gap-3">{left.map((p) => <li key={p.id}><button type="button" onClick={() => setLining(p.id)} aria-label={t("Use as {name}’s photo on the tree", { name: p.name })} className="flex w-20 flex-col items-center gap-1 text-center text-sm font-semibold leading-tight"><FaceCrop src={pages.find((x) => x.page === p.face!.page)!.url} spot={p.face!.spot} className="size-20" />{p.name}</button></li>)}</ul></div>}
      <Link href={`/documents/${documentId}`} className={`${SAVE} flex items-center justify-center`}>{t("See the photo")}</Link>
      {set !== null && <Undo save={set} quiet="dark" label={fresh ? t("Undo adding this photo") : t("Undo")} onUndone={onUndone} />}
      {meHere && mine && <div className="-mx-5 border-t-2 border-moss/20"><FaceOk person={meHere.id} name={meHere.name} choice={mine} me canEdit /></div>}
      {who && <LineUp key={who.id} documentId={documentId} pages={pages} people={[who]} start={{ who: who.id, page: pages.findIndex((x) => x.page === who.face!.page), x: who.face!.spot.x, y: who.face!.spot.y }} open onClose={() => setLining(null)} onSaved={(x) => { setPut((was) => [...was, { ...x, id: who.id }]); setLining(null); }} />}
    </div>
  );
}
