"use client";
import { useT } from "@/components/Lang";
import { mark } from "@/lib/i18n";
import Link from "next/link";
import { createContext, use, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { saveEdit, type Edited, type EditInput } from "@/app/people/actions";
import { saveFamily } from "@/app/add/actions";
import { partsOf } from "@/lib/dates";
import { forget, hold, kept, useKept } from "@/lib/kept";
import type { Couple } from "@/lib/family";
import { whyNot } from "@/lib/stale";
import type { Editing, Piece } from "@/lib/types";
import { Chips, DateFields, numberOf, People, SAVE, Title } from "./Fields";
import { KinQuestions, NOBODY, useKin, WhichParent } from "./Kin";
import { Problem } from "./Problem";
import { FIELD, Suggest } from "./Suggest";
import { Undo } from "./Undo";

type Relation = "parent" | "sibling" | "partner" | "child";
export type View = Relation | "menu" | "birth" | "death" | "name" | "relative" | "wrong" | "memory" | "unparent" | "couple" | "split" | "same";
type Who = { id: string; name: string };
type Props = { id: string; name: string; living: boolean; editing: Editing; parents: Who[]; partners: (Who & { couple: Couple })[]; pieces: Piece[]; isOwner: boolean };
type Told = { people: string[]; text: string; teller: string };
/** One save, as plain data, so it can be sent again after loading the page. */
type Sending = { said: string } & ({ edit: EditInput } | { memory: Told });
type FormProps = Props & { busy: boolean; send: (input: EditInput, said: string) => void; tell: (memory: Told) => void; go: (view: View) => void };

/** An unfinished memory stays on this phone until it’s saved. */
const DRAFT = "memory:", WRONG = "wrong:";
const Open = createContext<((view: View) => void) | null>(null);

/** Opens one question about this person. Only shown to people who can edit. */
export function EditButton({ view, className, label, children }: { view: View; className: string; /** Read aloud, when what’s shown is too short to stand alone. */ label?: string; children: ReactNode }) {
  const open = use(Open);
  return open && <button type="button" aria-label={label} onClick={() => open(view)} className={className}>{children}</button>;
}

/** Everything editable about one person: a single question at a time, saved on its own, with Undo straight after. */
export function EditPerson({ start, children, ...props }: Props & { start: View | null; children: ReactNode }) {
  const t = useT();
  const [view, setView] = useState<View | null>(start);
  const [saved, setSaved] = useState<(Edited & { said: string }) | null>(null);
  const [error, setError] = useState("");
  const [last, setLast] = useState<Sending | null>(null);
  const [busy, begin] = useTransition();
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (view) { if (!box.current!.open) box.current!.showModal(); box.current!.scrollTop = 0; } }, [view]);

  const open = (next: View) => { setError(""); setSaved(null); setView(next); };
  const closed = () => {
    setView(null); setError("");
    // Opened from the tree with ?edit=…: a reload shouldn’t open it again.
    if (location.search) history.replaceState(null, "", location.pathname);
  };
  const again = `send:${props.id}`;
  const keep = (it: Sending) => begin(async () => {
    const { said } = it;
    setError(""); setLast(it);
    const result: Edited = await ("edit" in it ? saveEdit(it.edit) : saveFamily({ do: "memory", ...it.memory })).catch((e): Edited => ({ save: null, error: whyNot(e, t, t("That wasn’t saved. Check your connection and try again. What you typed is still here.")) }));
    if (result.error) return setError(result.error);
    setSaved({ ...result, said: result.asked ? (props.isOwner ? t("A record says something different, so both answers are kept. You can settle it under What changed.") : t("A record says something different, so both answers are kept. It’s been passed on to be settled.")) : result.save === null ? t("The tree says that already.") : said });
    setLast(null);
    if ("memory" in it) localStorage.removeItem(DRAFT + props.id); else if (it.edit.do === "wrong") forget(WRONG + props.id);
    box.current?.close();
  });
  const send = (input: EditInput, said: string) => keep({ edit: input, said });
  const tell: FormProps["tell"] = (memory) => keep({ memory, said: t("Memory saved. Thank you.") });
  // Loading the page again after an update sends what was waiting, so nobody has to fill it in twice.
  const reload = () => { if (last) hold(again, JSON.stringify(last)); history.replaceState(null, "", location.pathname); location.reload(); };
  useEffect(() => { const waiting = kept(again); forget(again); if (waiting) keep(JSON.parse(waiting) as Sending); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const form: FormProps = { ...props, busy, send, tell, go: open };
  const problem = <Problem error={error} className="mt-3 text-[#9c2f12]" again={t("Load it again and save")} onAgain={reload} />;
  return (
    <Open value={open}>
      {children}
      {!view && !saved && (error || (busy && last)) && ( /* sent again after loading the page, so no form is open */
        <div className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-20 mx-auto max-w-md rounded-2xl bg-paper p-4 text-ink shadow-xl">
          {busy ? <p role="status" className="font-semibold">{t("Saving…")}</p> : <>{problem}{last && <button type="button" onClick={() => keep(last)} className="mt-2 min-h-11 font-semibold underline underline-offset-4">{t("Try again")}</button>}<button type="button" onClick={() => { setError(""); setLast(null); }} className="ml-4 min-h-11 font-semibold underline underline-offset-4">{t("Close")}</button></>}
        </div>
      )}
      {saved && <div aria-hidden className="h-40" /> /* room to scroll past the note below */}
      {saved && (
        <div className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-20 mx-auto max-w-md rounded-2xl bg-paper p-4 text-ink shadow-xl">
          <div className="flex items-start justify-between gap-3">
            <p role="status" className="pt-2 font-semibold">{saved.said}</p>
            <button type="button" onClick={() => setSaved(null)} aria-label={t("Dismiss")} className="grid size-11 shrink-0 place-items-center rounded-full bg-ink text-xl text-paper">×</button>
          </div>
          {saved.person && <Link href={`/people/${saved.person}`} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{t("Open their page")}</Link>}
          {saved.save !== null && <Undo key={saved.save} save={saved.save} onUndone={() => setSaved((s) => s && { ...s, said: "", person: undefined })} />}
        </div>
      )}
      <dialog ref={box} aria-label={t("Add or fix something about {name}", { name: props.name })} onClose={closed}
        className="mx-auto mb-0 mt-auto max-h-[92dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-3xl bg-paper p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-ink backdrop:bg-pine-deep/80">
        <button type="button" onClick={() => box.current?.close()} aria-label={t("Close")} className="float-right ml-3 grid size-11 place-items-center rounded-full bg-ink text-xl text-paper">×</button>
        {view === "menu" && <Menu {...form} />}
        {(view === "birth" || view === "death") && <Life key={view} {...form} kind={view} />}
        {view === "name" && <Names {...form} />}
        {(view === "relative" || view === "parent" || view === "sibling" || view === "partner" || view === "child") && <Relative key={view} {...form} first={view === "relative" ? null : view} />}
        {view === "memory" && <Tell {...form} />}
        {view === "wrong" && <Wrong {...form} />}
        {view === "unparent" && <Unparent {...form} />}
        {view === "couple" && <Marriage {...form} />}
        {view === "split" && <Split {...form} />}
        {view === "same" && <Same {...form} />}
        {problem}
      </dialog>
    </Open>
  );
}

/** What family do most comes first. What’s only needed now and then is under “More”. */
function Menu({ id, editing, living, parents, partners, pieces, go }: FormProps) {
  const t = useT(), [more, setMore] = useState(false);
  const rows: [View, string][] = [["memory", t("Write down a memory")], ["relative", t("Add a relative")], ["birth", editing.birth ? t("Fix when or where they were born") : t("Add a birthday or birthplace")], ["death", living ? t("They have died") : editing.death ? t("Fix when or where they died") : t("Add when or where they died")], ["name", t("Add or fix a name")], ["wrong", t("Something’s not right")]];
  const rare: [View, string][] = [...(partners.length ? [["couple", t("What happened to this marriage?")] as [View, string]] : []), ...(parents.length ? [["unparent", t("Fix a parent")] as [View, string]] : []), ["same", t("This is the same person as…")], ...(pieces.length ? [["split", t("This is really two people")] as [View, string]] : [])];
  const list = (of: [View, string][]) => of.map(([view, text]) => <li key={view}><button type="button" onClick={() => go(view)} className="min-h-14 w-full text-left text-lg font-semibold">{text}</button></li>);
  return (
    <>
      <Title>{t("Add or fix")}</Title>
      <ul className="mt-3 divide-y divide-moss/25">
        <li><Link href={`/add?person=${id}`} className="flex min-h-14 items-center text-lg font-semibold">{t("Add a photo or document")}</Link></li>
        {list(rows)}
        <li><button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="flex min-h-14 w-full items-center justify-between text-left text-lg font-semibold text-fern">{t("More")}<span aria-hidden className={`grid size-11 place-items-center text-2xl leading-none ${more ? "rotate-45" : ""}`}>+</span></button></li>
        {more && list(rare)}
      </ul>
    </>
  );
}

function How({ value, set }: { value: string; set: (v: string) => void }) {
  const t = useT();
  return <label className="block font-semibold">{t("How do you know?")} <span className="font-normal text-fern">{t("(optional)")}</span><input value={value} maxLength={500} placeholder={t("Mum told me")} autoComplete="off" onChange={(e) => set(e.target.value)} className={`${FIELD} font-normal`} /></label>;
}
function Life({ id, name, kind, living, editing, busy, send }: FormProps & { kind: "birth" | "death" }) {
  const t = useT();
  const now = editing[kind], parts = partsOf(now?.date_text ?? null), first = name.split(" ")[0], birth = kind === "birth";
  const [date, setDate] = useState(parts ?? { day: "", month: "", year: "", about: false });
  const [place, setPlace] = useState<{ id: string | null; name: string }>({ id: now?.place_id ?? null, name: now?.place ?? "" });
  const [how, setHow] = useState("");
  const typed = place.name.trim();
  return (
    <form className="space-y-4" onSubmit={(e) => {
      e.preventDefault();
      send({ do: "life", person: id, kind, year: numberOf(date.year), month: numberOf(date.month), day: numberOf(date.day), about: date.about, place: place.id ?? editing.places.find((p) => p.name.toLowerCase() === typed.toLowerCase())?.id ?? null, placeName: typed, how, seen: now && { id: now.id, date_text: now.date_text, place_id: now.place_id } }, birth ? t("Saved. Thank you.") : t("Saved."));
    }}>
      <Title>{birth ? t("When was {name} born?", { name: first }) : t("When did {name} die?", { name: first })}</Title>
      <p>{birth ? t("Fill in what you know. Only a year, or only a place, is fine.") : living ? t("Leave anything you don’t know empty. You can add it later.") : t("Fill in what you know.")}</p>
      {!parts && <p className="rounded-xl bg-leaf/50 p-3">{t("The tree says: {date}", { date: t.date(now!.date_text!) })}</p>}
      <DateFields date={date} set={setDate} />
      <Suggest label={t("Where?")} hint={t("A town and its country or state, or just the country")} title={t("Already in the tree. Is it one of these?")} value={place.name} picked={place.id} options={editing.places} onType={(name) => setPlace({ id: null, name })} onPick={setPlace} />
      <How value={how} set={setHow} />
      <button disabled={busy} className={SAVE}>{busy ? t("Saving…") : t("Save")}</button>
    </form>
  );
}

const NAME_KINDS = [["show", mark("The name shown")], ["known as", mark("Nickname")], ["birth", mark("Name at birth")], ["variant", mark("Other spelling")], ["also known as", mark("Another name")]] as const;
function Names({ id, name, busy, send }: FormProps) {
  const t = useT();
  const [kind, setKind] = useState<(typeof NAME_KINDS)[number][0]>("show");
  const [text, setText] = useState(name), [surname, setSurname] = useState(""), [how, setHow] = useState("");
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); send(kind === "show" ? { do: "rename", person: id, name: text, seen: name } : { do: "name", person: id, kind, name: text, surname, how }, t("Name saved.")); }}>
      <Title>{t("What should change?")}</Title>
      <Chips label={t("Which name?")} options={NAME_KINDS} value={kind} set={(k) => { setKind(k); setText(k === "show" ? name : ""); }} />
      <label className="block font-semibold">{kind === "show" ? t("How it should read") : t("The name")}<input value={text} maxLength={120} autoComplete="off" autoCapitalize="words" onChange={(e) => setText(e.target.value)} className={`${FIELD} font-normal`} /></label>
      {kind === "show" ? <p className="text-fern">{t("The old name is kept too, so nothing is lost.")}</p> : <How value={how} set={setHow} />}
      {kind === "birth" && <label className="block font-semibold">{t("Which part is the family name?")} <span className="font-normal text-fern">{t("(leave empty if none)")}</span><input value={surname} maxLength={60} autoComplete="off" onChange={(e) => setSurname(e.target.value)} className={`${FIELD} font-normal`} /></label>}
      <button disabled={busy || !text.trim()} className={SAVE}>{busy ? t("Saving…") : t("Save")}</button>
    </form>
  );
}

const RELATIONS = [["parent", mark("Parent")], ["sibling", mark("Brother or sister")], ["partner", mark("Husband, wife or partner")], ["child", mark("Child")]] as const;
function Relative({ id, name, editing, parents, partners, first: start, busy, send, go }: FormProps & { first: Relation | null }) {
  const t = useT();
  const first = name.split(" ")[0];
  const [relation, setRelation] = useState<Relation | null>(start);
  const [who, setWho] = useState<{ id: string | null; name: string }>({ id: null, name: "" });
  const [living, setLiving] = useState<"living" | "deceased" | "unknown">("unknown");
  const kin = useKin(parents, partners), [other, setOther] = useState(NOBODY);
  const [how, setHow] = useState("");
  const typed = who.name.trim(), stuck = relation === "sibling" && !parents.length;
  return (
    <form className="space-y-4" onSubmit={(e) => {
      e.preventDefault();
      const them = { person: id, existing: who.id, name: typed, living, how };
      if (relation) send(relation === "sibling" && kin.half && other.which ? { do: "half", ...them, shared: kin.half, other: other.id, otherName: other.name.trim(), which: other.which } : { do: "relative", relation, ...them, ...kin.links(relation) }, who.id ? t("{name} is linked to {other}.", { name: typed, other: first }) : t("{name} is in the tree.", { name: typed }));
    }}>
      <Title>{t("Who are you adding?")}</Title>
      <Chips label={t("They are {name}’s…", { name: first })} options={RELATIONS} value={relation} set={setRelation} />
      {stuck && <div className="space-y-3 rounded-xl bg-leaf/50 p-3"><p>{t("Brothers and sisters are joined through a parent, and {name} has none here yet. Add one first.", { name: first })}</p><button type="button" onClick={() => go("parent")} className="min-h-11 font-semibold underline underline-offset-4">{t("Add a parent")}</button></div>}
      {relation && !stuck && <>
        <Suggest label={t("Their name")} hint={t("If you don’t know it, a few words will do, such as “Rosa’s sister”")} title={t("Already in the tree. Is it one of them?")} value={who.name} picked={who.id} options={editing.people.filter((p) => p.id !== id)} onType={(name) => setWho({ id: null, name })} onPick={(p) => setWho({ id: p.id, name: p.name })} />
        {who.id ? <p className="rounded-xl bg-leaf/50 p-3">{t("{name} is already here, so this only links them.", { name: who.name })}</p>
          : <Chips label={t("Are they living?")} options={[["living", t("Yes")], ["deceased", t("No")], ["unknown", t("Not sure")]] as const} value={living} set={setLiving} />}
        <KinQuestions relation={relation} kin={kin} />
        {relation === "sibling" && kin.half && <WhichParent label={t("Who’s different? Leave this if you’re not sure.")} value={other} set={setOther} people={editing.people.filter((p) => p.id !== id && p.id !== who.id && !parents.some((x) => x.id === p.id))} />}
        <How value={how} set={setHow} />
        <button disabled={busy || !typed || (relation === "sibling" && !kin.shared.length)} className={SAVE}>{busy ? t("Saving…") : who.id ? t("Link {name}", { name: who.name }) : typed ? t("Add {name} as someone new", { name: typed }) : t("Add")}</button>
      </>}
    </form>
  );
}

/** Someone is shown as a parent and isn’t. The right one can take their place, with or without a name. */
function Unparent({ id, name, editing, parents, busy, send }: FormProps) {
  const t = useT(), first = name.split(" ")[0];
  const [parent, setParent] = useState(parents.length === 1 ? parents[0].id : null);
  const [instead, setInstead] = useState<"yes" | "no" | null>(null), [other, setOther] = useState(NOBODY), [how, setHow] = useState("");
  const wrong = parents.find((p) => p.id === parent);
  return (
    <form className="space-y-4" onSubmit={(e) => {
      e.preventDefault();
      const right = instead === "yes" ? other : NOBODY;
      if (parent) send({ do: "parent", person: id, parent, instead: instead === "yes", other: right.id, otherName: right.name.trim(), which: right.which, how }, instead === "yes" ? t("Saved. Thank you.") : t("{name} isn’t shown as a parent any more.", { name: wrong!.name }));
    }}>
      <Title>{t("Who isn’t {name}’s parent?", { name: first })}</Title>
      <Chips label={t("Tap the one that’s wrong")} options={parents.map((p) => [p.id, p.name] as const)} value={parent} set={setParent} />
      {wrong && <>
        <Chips label={t("Do you know who it should be?")} options={[["yes", t("Yes, someone else")], ["no", t("No, just take {name} off", { name: wrong.name })]] as const} value={instead} set={setInstead} />
        {instead === "yes" && <WhichParent label={t("Who should it be?")} value={other} set={setOther} people={editing.people.filter((p) => p.id !== id && !parents.some((x) => x.id === p.id))} />}
        <How value={how} set={setHow} />
        <p className="text-fern">{t("Nothing else about {name} changes, and you can undo it.", { name: wrong.name })}</p>
      </>}
      <button disabled={busy || !parent || !instead || (instead === "yes" && !other.which)} className={SAVE}>{busy ? t("Saving…") : t("Save")}</button>
    </form>
  );
}

const FATE = [["marriage", mark("Married, and stayed together")], ["divorced", mark("They divorced")], ["partner", mark("They never married")]] as const;
/** Still together, divorced, never married, or one of them died. Only the facts: no reasons are asked for. */
function Marriage({ id, name, editing, partners, busy, send }: FormProps) {
  const t = useT();
  const [other, setOther] = useState(partners.length === 1 ? partners[0].id : null), [fate, setFate] = useState<string | null>(null);
  const [date, setDate] = useState({ day: "", month: "", year: "", about: false }), [how, setHow] = useState("");
  const them = partners.find((p) => p.id === other), died = fate === id ? { id, name } : fate === other ? them : undefined;
  // Someone already known to have died isn't offered: their own page has the date.
  const lost = them ? [{ id, name }, them].filter((p) => !them.couple.gone.includes(p.id) && !(p.id === id && editing.death)) : [];
  const when = { year: numberOf(date.year), month: numberOf(date.month), day: numberOf(date.day), about: date.about };
  return (
    <form className="space-y-4" onSubmit={(e) => {
      e.preventDefault();
      if (!them) return;
      if (died) send({ do: "life", person: died.id, kind: "death", ...when, place: null, placeName: "", how, seen: null }, t("Saved."));
      else send({ do: "couple", person: id, other: them.id, kind: fate as "marriage" | "divorced" | "partner", ...(fate === "divorced" ? when : { year: null, month: null, day: null, about: false }), how, seen: them.couple.kind }, t("Saved."));
    }}>
      <Title>{t("What happened to this marriage?")}</Title>
      {partners.length > 1 ? <Chips label={t("With whom?")} options={partners.map((p) => [p.id, p.name] as const)} value={other} set={(v) => { setOther(v); setFate(null); }} /> : <p>{t("{one} and {two}", { one: name, two: partners[0].name })}</p>}
      {them && <Chips label={t("What do you know?")} options={[...FATE.map(([v, text]) => [v as string, text] as const), ...lost.map((p) => [p.id, t("{name} died", { name: p.name })] as const)]} value={fate} set={setFate} />}
      {(fate === "divorced" || died) && <div className="space-y-2"><p className="font-semibold">{t("Roughly when?")} <span className="font-normal text-fern">{t("(optional)")}</span></p>{fate === "divorced" && them!.couple.split && <p>{t("The tree says: {date}", { date: t.date(them!.couple.split) })}</p>}<DateFields date={date} set={setDate} /></div>}
      {fate && <How value={how} set={setHow} />}
      {fate && !died && <p className="text-fern">{t("The children stay linked to both, and you can undo this.")}</p>}
      <button disabled={busy || !them || !fate} className={SAVE}>{busy ? t("Saving…") : t("Save")}</button>
    </form>
  );
}

const GROUPS = [[["name"], mark("Names")], [["parent", "partner", "child", "close"], mark("Family")], [["event", "fact"], mark("Life")], [["document"], mark("Photos, papers and memories")]] as const;
/** Two people were saved as one. What belongs to the other one is ticked, and goes to a page of their own. */
function Split({ name, id, pieces, busy, send }: FormProps) {
  const t = useT(), first = name.split(" ")[0];
  const [text, setText] = useState(""), [living, setLiving] = useState<"living" | "deceased" | "unknown">("unknown"), [how, setHow] = useState("");
  const [picked, setPicked] = useState<string[]>([]), key = (p: Pick<Piece, "t" | "id">) => `${p.t} ${p.id}`;
  // Children usually go with the parent they share. They can be ticked back.
  const pick = (p: Piece, on: boolean) => setPicked((now) => { const these = [key(p), ...(on ? p.along ?? [] : []).map((c) => key({ t: "child", id: c }))]; return on ? [...new Set([...now, ...these])] : now.filter((k) => !these.includes(k)); });
  const moving = pieces.filter((p) => picked.includes(key(p))), typed = text.trim();
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); send({ do: "split", person: id, name: typed, living, items: moving.map((p) => ({ t: p.t, id: p.id })), how }, t("{name} has a page of their own now.", { name: typed })); }}>
      <Title>{t("Two people on one page")}</Title>
      <p>{t("Tick what belongs to the other person. It moves to a new page, and everything else stays with {name}.", { name: first })}</p>
      <label className="block font-semibold">{t("The other person’s name")} <span className="font-normal text-fern">{t("(it can be the same)")}</span><input value={text} maxLength={120} autoComplete="off" autoCapitalize="words" onChange={(e) => setText(e.target.value)} className={`${FIELD} font-normal`} /></label>
      {GROUPS.map(([kinds, title]) => { const these = pieces.filter((p) => (kinds as readonly string[]).includes(p.t)); return these.length > 0 && (
        <fieldset key={title}><legend className="font-semibold">{t(title)}</legend>
          <div className="mt-1 divide-y divide-moss/25">{these.map((p) => (
            <label key={key(p)} className="flex min-h-12 items-start gap-3 py-2.5"><input type="checkbox" checked={picked.includes(key(p))} onChange={(e) => pick(p, e.target.checked)} className="mt-0.5 size-6 shrink-0 accent-moss" /><span className="min-w-0 break-words"><span className="first-letter:uppercase line-clamp-3">{p.text}</span>{p.note && <span className="block text-fern">{p.note}</span>}</span></label>
          ))}</div>
        </fieldset>
      ); })}
      <Chips label={t("Is the other person living?")} options={[["living", t("Yes")], ["deceased", t("No")], ["unknown", t("Not sure")]] as const} value={living} set={setLiving} />
      <How value={how} set={setHow} />
      <p className="text-fern">{t("Papers behind what you move will show on both pages. You can undo all of this.")}</p>
      <button disabled={busy || !typed || !moving.length} className={SAVE}>{busy ? t("Saving…") : t("Make them two people")}</button>
    </form>
  );
}

/** The same person twice. Family can only suggest it; the owner compares the two and joins them. */
function Same({ id, name, editing, isOwner, busy, send }: FormProps) {
  const t = useT(), [who, setWho] = useState<{ id: string | null; name: string }>({ id: null, name: "" }), [how, setHow] = useState("");
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (who.id) send({ do: "same", person: id, other: who.id, how }, t("Passed on. Nothing changes until it’s been looked at.")); }}>
      <Title>{t("Who is the same person as {name}?", { name: name.split(" ")[0] })}</Title>
      <Suggest label={t("Their other page")} hint={t("Start typing the name on it")} title={t("Tap to choose")} value={who.name} picked={who.id} options={editing.people.filter((p) => p.id !== id)} onType={(text) => setWho({ id: null, name: text })} onPick={(p) => setWho({ id: p.id, name: p.name })} />
      {isOwner ? (who.id && <Link href={`/people/${id}/same/${who.id}`} className={`${SAVE} flex items-center justify-center`}>{t("Look at them side by side")}</Link>) : <>
        <How value={how} set={setHow} />
        <button disabled={busy || !who.id} className={SAVE}>{busy ? t("Sending…") : t("Send")}</button>
      </>}
    </form>
  );
}

function Wrong({ id, name, busy, send }: FormProps) {
  const t = useT();
  const [text, setText] = useKept(WRONG + id);
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); send({ do: "wrong", person: id, text }, t("Sent. Thank you for spotting it.")); }}>
      <Title>{t("What’s not right about {name}?", { name: name.split(" ")[0] })}</Title>
      <label className="block">{t("You don’t need to know the right answer.")}<textarea value={text} rows={4} maxLength={1000} onChange={(e) => setText(e.target.value)} className={`${FIELD} py-2`} /></label>
      <button disabled={busy || !text.trim()} className={SAVE}>{busy ? t("Sending…") : t("Send")}</button>
    </form>
  );
}

function Tell({ id, name, editing, busy, tell }: FormProps) {
  const t = useT();
  const [text, setText] = useState(""), [teller, setTeller] = useState("");
  const [about, setAbout] = useState<Who[]>([{ id, name }]);
  // The page can open straight onto this form, and the server has no drafts.
  useEffect(() => setText((now) => now || (localStorage.getItem(DRAFT + id) ?? "")), [id]);
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); tell({ people: about.map((p) => p.id), text, teller }); }}>
      <Title>{t("A memory of {name}", { name: name.split(" ")[0] })}</Title>
      <label className="block font-semibold">{t("In your own words")}<textarea value={text} rows={6} maxLength={10000} placeholder={t("One summer…")} onChange={(e) => { setText(e.target.value); localStorage.setItem(DRAFT + id, e.target.value); }} className={`${FIELD} py-2 font-read text-lg font-normal`} /></label>
      <p className="text-sm text-fern">{t("You can also talk: tap the microphone on your keyboard. Leave out addresses, phone numbers and email addresses.")}</p>
      <label className="block font-semibold">{t("Who told it?")} <span className="font-normal text-fern">{t("(leave empty if it’s yours)")}</span><input value={teller} maxLength={120} autoComplete="off" autoCapitalize="words" onChange={(e) => setTeller(e.target.value)} className={`${FIELD} font-normal`} /></label>
      <People label={t("Is anyone else in it?")} people={editing.people} chosen={about} set={setAbout} />
      <button disabled={busy || !text.trim() || !about.length} className={SAVE}>{busy ? t("Saving…") : t("Save")}</button>
    </form>
  );
}
