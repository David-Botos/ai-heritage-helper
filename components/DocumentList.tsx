"use client";
import { useT } from "@/components/Lang";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { KINDS, kindName } from "@/lib/kinds";
import { search } from "@/lib/search";
import type { ListedDoc } from "@/lib/types";

/** How many show before “Show more”. */
const FIRST = 20, REVIEW = 3;
/** What was looked for, so opening a document and coming back carries on from there. A reload starts afresh. */
let left: { text: string; kind: string | null; shown: number; scroll: number } | null = null;

export function DocumentList({ docs, isOwner }: { docs: ListedDoc[]; isOwner: boolean }) {
  const t = useT();
  const [text, setText] = useState(() => left?.text ?? ""), [kind, setKind] = useState<string | null>(() => left?.kind ?? null), [shown, setShown] = useState(() => left?.shown ?? FIRST), [allReview, setAllReview] = useState(false);
  useEffect(() => {
    const at = left?.scroll;
    if (left) left.scroll = 0;
    // After the router has gone to the top.
    if (at) { const id = requestAnimationFrame(() => scrollTo(0, at)); return () => cancelAnimationFrame(id); }
  }, []);
  const look = (next: { text?: string; kind?: string | null }) => { if (next.text !== undefined) setText(next.text); if (next.kind !== undefined) setKind(next.kind); setShown(FIRST); };

  const matching = useMemo(() => search(docs, text, (d) => [d.title, d.story_title, d.date_text && t.date(d.date_text), d.place, t(kindName(d.kind)), ...d.people, ...d.also]), [docs, text, t]);
  // Only kinds there are, and never one that would come up empty: what's being looked at stays, even at none.
  const kinds = KINDS.map(([id, name]) => ({ id, name, n: matching.filter((d) => d.group === id).length })).filter((k) => k.n || k.id === kind);
  const list = kind ? matching.filter((d) => d.group === kind) : matching;
  const review = list.filter((d) => d.shelf === "lead"), archive = list.filter((d) => d.shelf === "archive"), not = list.filter((d) => d.shelf === "rejected"), told = list.filter((d) => d.shelf === "told");
  const looking = !!text.trim() || !!kind, few = !looking && !allReview && review.length > REVIEW + 1;

  const row = (d: ListedDoc) => (
    <li key={d.id}><Link href={`/documents/${d.id}`} onClick={() => { left = { text, kind, shown, scroll: window.scrollY }; }} className="flex gap-3 rounded-2xl bg-paper p-3 text-ink">
      <Thumb src={d.thumb} sound={d.kind === "interview"} />
      <span className="min-w-0 flex-1 self-center">
        <span className="line-clamp-3 break-words font-bold leading-snug">{d.title}</span>
        <span className="block text-sm text-fern">{t(kindName(d.kind))}{d.date_text && `, ${t.date(d.date_text)}`}</span>
        {d.story_title && <span className="mt-0.5 block font-read leading-snug">{d.story_title}</span>}
        {looking && d.people.length > 0 && <span className="line-clamp-2 text-sm leading-snug text-fern">{d.people.join(", ")}</span>}
        {isOwner && d.to_read && <span className="block text-sm font-semibold text-fern">{t("Waiting to be read")}</span>}
      </span>
    </Link></li>
  );
  const h2 = "text-2xl font-bold", rows = "mt-3 space-y-2", more = "mt-3 min-h-12 w-full rounded-full border-2 border-leaf px-5 font-semibold";
  // Folded, unless it's the only place anything was found.
  const folded = (title: string, hint: string, some: ListedDoc[], only: boolean) => some.length > 0 && (
    <details key={`${title}${looking && only}`} open={looking && only} className="mt-6">
      <summary className="flex min-h-11 cursor-pointer items-center text-xl font-bold underline decoration-leaf/50 underline-offset-4">{title}</summary>
      {hint && <p className="text-leaf">{hint}</p>}<ul className={rows}>{some.map(row)}</ul>
    </details>
  );
  const chip = (on: boolean) => `flex min-h-11 shrink-0 items-center gap-2 rounded-full px-4 font-semibold ${on ? "bg-leaf text-ink" : "bg-pine-deep"}`;
  return (
    <>
      <form role="search" onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); }} className="relative mt-4">
        <input type="search" enterKeyHint="search" value={text} onChange={(e) => look({ text: e.target.value })} aria-label={t("Search documents")} placeholder={t("Name, place, year or title")} maxLength={120} autoComplete="off" autoCorrect="off" spellCheck={false}
          className="min-h-12 w-full rounded-full border-2 border-moss bg-white pl-5 pr-14 text-lg text-ink placeholder:text-fern [&::-webkit-search-cancel-button]:hidden" />
        {text && <button type="button" onClick={(e) => { look({ text: "" }); e.currentTarget.form?.querySelector("input")?.focus(); }} aria-label={t("Clear")} className="absolute right-0 top-0 grid size-12 place-items-center text-2xl text-ink">×</button>}
      </form>
      <div role="group" aria-label={t("Show only")} className="-mx-4 mt-3 flex gap-2 overflow-x-auto overscroll-x-contain px-4 [scrollbar-width:none]">
        <button type="button" aria-pressed={!kind} onClick={() => look({ kind: null })} className={chip(!kind)}>{t("All")}<span className="text-sm font-normal">{matching.length}</span></button>
        {kinds.map((k) => <button key={k.id} type="button" aria-pressed={kind === k.id} onClick={() => look({ kind: kind === k.id ? null : k.id })} className={chip(kind === k.id)}>{t(k.name)}<span className="text-sm font-normal">{k.n}</span></button>)}
      </div>
      <p role="status" className={looking ? "mt-3 text-leaf" : "sr-only"}>{!looking ? "" : list.length ? t("Found: {n}", { n: list.length }) : t("Nothing found. Try fewer words, or another spelling.")}</p>

      {review.length > 0 && <section className="mt-6"><h2 className={h2}>{t("To review")}</h2><p className="text-leaf">{t("Possible finds. Is this our family?")}</p><ul className={rows}>{(few ? review.slice(0, REVIEW) : review).map(row)}</ul>
        {few && <button type="button" onClick={() => setAllReview(true)} className={more}>{t("Show all {n} to review", { n: review.length })}</button>}</section>}
      {archive.length > 0 && <section className="mt-6"><h2 className={h2}>{t("In the archive")}</h2><ul className={rows}>{archive.slice(0, shown).map(row)}</ul>
        {archive.length > shown && <button type="button" onClick={() => setShown(shown + 40)} className={more}>{t("Show more ({n} left)", { n: archive.length - shown })}</button>}</section>}
      {folded(t("What family told the app ({n})", { n: told.length }), "", told, !review.length && !archive.length)}
      {folded(t("Not ours ({n})", { n: not.length }), t("Kept so nobody researches them twice."), not, !review.length && !archive.length && !told.length)}
    </>
  );
}

/** Decorative: the title is always beside it. */
function Thumb({ src, sound }: { src: string | null; sound: boolean }) {
  const [broken, setBroken] = useState(false);
  // Private pictures skip the image optimizer.
  // eslint-disable-next-line @next/next/no-img-element
  if (src && !broken) return <img src={src} alt="" loading="lazy" width={72} height={88} onError={() => setBroken(true)} className="h-22 w-18 shrink-0 rounded-lg bg-moss object-cover object-top" />;
  return (
    <span aria-hidden className="grid h-22 w-18 shrink-0 place-items-center rounded-lg bg-leaf/50 text-moss">
      <svg viewBox="0 0 24 24" className="size-8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{sound ? <path d="M4 5h16v11h-9l-4 4v-4H4z" /> : <path d="M6 3h12v18H6zM9 8h6M9 12h6M9 16h3" />}</svg>
    </span>
  );
}
