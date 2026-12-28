"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { saveEdit, type EditInput } from "@/app/people/actions";
import { useT } from "@/components/Lang";
import { whyNot } from "@/lib/stale";
import { Face } from "./Face";
import { Chips } from "./Fields";
import { Problem } from "./Problem";
import { Undo } from "./Undo";

export type Life = { id: string; date_text: string | null; place: string | null };
type Side = { id: string; name: string; portrait: string | null };
type Choice = { id: string; text: string }[];
export type Pair = {
  a: Side; b: Side; /** Why they can’t be joined yet. */ stop: string | null; /** Someone has said before that they’re two people. */ different: boolean; said: { who: string | null; text: string } | null;
  /** Both, when they can’t both be right. */ births: Choice | null; deaths: Choice | null; /** Where both are named at once. */ together: string[];
  rows: { label: string; a: string[]; b: string[]; /** Null when it says nothing either way. */ fits: boolean | null }[];
};

/** Are these one person? Side by side, then join them or say they’re two. */
export function Join({ pair }: { pair: Pair | null }) {
  const t = useT();
  const [done, setDone] = useState<{ save: number | null; person: string; joined: boolean } | null>(null), [error, setError] = useState(""), [busy, begin] = useTransition();
  const [named, setNamed] = useState<string | null>(null), [birth, setBirth] = useState<string | null>(null), [death, setDeath] = useState<string | null>(null), [sure, setSure] = useState(false);
  if (done) return (
    <section className="mt-4 rounded-2xl bg-paper p-4 text-ink">
      <p role="status" className="text-lg font-bold">{done.joined ? t("They’re one person now.") : t("Saved: they’re two different people.")}</p>
      <p className="mt-1">{done.joined ? t("Everything from both is on one page.") : t("Nobody will be asked this again.")}</p>
      {done.joined && <Link href={`/people/${done.person}`} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{t("Open their page")}</Link>}
      {done.save !== null && <Undo save={done.save} onUndone={() => { setDone(null); setSure(false); }} />}
    </section>
  );
  if (!pair) return <p className="mt-4 text-lg">{t("One of these two isn’t here any more.")}</p>;
  const { a, b } = pair, sameName = a.name === b.name, name = sameName ? a.id : named;
  const send = (input: EditInput, joined: boolean) => begin(async () => {
    const r = await saveEdit(input).catch((e) => ({ save: null, person: undefined, error: whyNot(e, t, t("That wasn’t saved. Check your connection and try again.")) }));
    setError(r.error ?? "");
    if (!r.error) setDone({ save: r.save, person: r.person ?? a.id, joined });
  });
  const cell = (list: string[]) => <ul className="min-w-0 space-y-1 break-words">{list.length ? list.slice(0, 8).map((x, i) => <li key={i} className="first-letter:uppercase">{x}</li>) : <li className="text-fern">{t("Not known")}</li>}{list.length > 8 && <li className="text-fern">{t("and {n} more", { n: list.length - 8 })}</li>}</ul>;
  const button = "min-h-12 w-full rounded-full px-4 font-semibold disabled:opacity-60";
  return (
    <>
      <h1 className="mt-2 text-3xl font-bold leading-tight text-balance">{t("Are these the same person?")}</h1>
      <div className="mt-4 rounded-3xl bg-paper p-4 text-ink">
        {pair.said && <p className="mb-4 whitespace-pre-line break-words rounded-xl bg-leaf/50 p-3"><span className="block text-sm font-semibold text-fern">{pair.said.who === null ? t("You say") : t("{name} says", { name: pair.said.who })}</span>{pair.said.text}</p>}
        {pair.different && <p className="mb-4 rounded-xl bg-coral/40 p-3 font-semibold">{t("This was looked at before, and they were two different people.")}</p>}
        <div className="grid grid-cols-2 gap-3">{[a, b].map((p) => <Link key={p.id} href={`/people/${p.id}`} className="min-w-0 break-words font-bold leading-tight underline decoration-moss/50 underline-offset-4"><Face src={p.portrait} size={72} className="mb-2" />{p.name}</Link>)}</div>
        <dl className="mt-3 divide-y divide-moss/25">{pair.rows.map((r) => (
          <div key={r.label} className="py-3"><dt className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fern">{r.label}{r.fits !== null && <span className={`rounded-full px-2.5 py-0.5 text-ink ${r.fits ? "bg-leaf" : "bg-coral"}`}>{r.fits ? t("Matches") : t("Doesn’t match")}</span>}</dt>
            <dd className="mt-1 grid grid-cols-2 gap-3">{cell(r.a)}{cell(r.b)}</dd></div>
        ))}</dl>
        {pair.together.length > 0 && <div className="mt-2 rounded-xl bg-coral/40 p-3"><p className="font-semibold">{t("Both are named here at the same time, so they may be two people:")}</p>{cell(pair.together)}</div>}
      </div>
      <div className="mt-4 space-y-5 rounded-3xl bg-paper p-4 text-ink">
        {pair.stop ? <p className="rounded-xl bg-coral/40 p-3">{pair.stop}</p> : <>
          {!sameName && <Chips label={t("Which name should show? The other is kept too.")} options={[a, b].map((p) => [p.id, p.name] as const)} value={named} set={setNamed} />}
          {pair.births && <Chips label={t("Which birth is right?")} options={pair.births.map((e) => [e.id, e.text] as const)} value={birth} set={setBirth} />}
          {pair.deaths && <Chips label={t("Which death is right?")} options={pair.deaths.map((e) => [e.id, e.text] as const)} value={death} set={setDeath} />}
          {sure ? <div className="space-y-2"><p className="font-semibold">{t("Join them into one page? You can undo it, as long as nobody has changed that page since.")}</p>
            <button type="button" disabled={busy} onClick={() => send({ do: "join", person: a.id, other: b.id, named: name!, birth, death }, true)} className={`${button} bg-ink text-paper`}>{busy ? t("Saving…") : t("Yes, join them")}</button>
            <button type="button" disabled={busy} onClick={() => setSure(false)} className={`${button} border-2 border-ink`}>{t("Leave it")}</button></div>
            : <button type="button" disabled={!name || (!!pair.births && !birth) || (!!pair.deaths && !death)} onClick={() => setSure(true)} className={`${button} bg-ink text-paper`}>{t("Same person: join them")}</button>}
        </>}
        {!sure && !(pair.different && !pair.said) && <button type="button" disabled={busy} onClick={() => send({ do: "different", person: a.id, other: b.id }, false)} className={`${button} border-2 border-ink`}>{busy ? t("Saving…") : t("Two different people")}</button>}
        <Problem error={error} />
      </div>
    </>
  );
}
