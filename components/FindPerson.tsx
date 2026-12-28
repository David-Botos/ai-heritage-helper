"use client";
import { useT } from "@/components/Lang";
import { useEffect, useMemo, useRef, useState } from "react";
import { isDivorced, lifespan } from "@/lib/family";
import type { T } from "@/lib/i18n";
import { namedAs } from "@/lib/kinds";
import { findPeople } from "@/lib/search";
import type { Link, Partnership, Tie, TreePerson } from "@/lib/types";
import { Face } from "./Face";

/** Whose child, husband or wife, or friend someone is. It tells two people of one name apart. */
function belongs(id: string, name: Map<string, string>, links: Link[], partnerships: Partnership[], ties: Tie[], t: T) {
  const sure = (x: { claim: { grade: string } | null }) => x.claim?.grade !== "disproven";
  const [one, two] = links.filter((l) => l.child_id === id && sure(l)).flatMap((l) => name.get(l.parent_id) ?? []);
  if (one) return two ? t("Child of {one} and {two}", { one, two }) : t("Child of {one}", { one });
  // Someone they're still with comes first. Two people only known to have had a child together aren't called partners.
  const couple = partnerships.filter((p) => (p.person_a === id || p.person_b === id) && p.kind !== "parents" && sure(p)).sort((a, b) => Number(isDivorced(a)) - Number(isDivorced(b)))[0], partner = couple && name.get(couple.person_a === id ? couple.person_b : couple.person_a);
  if (partner) return isDivorced(couple) ? t("Was married to {name}", { name: partner }) : t("Partner of {name}", { name: partner });
  const child = links.filter((l) => l.parent_id === id && sure(l)).flatMap((l) => name.get(l.child_id) ?? [])[0];
  if (child) return t("Parent of {name}", { name: child });
  const tie = ties.find((x) => x.person_id === id && sure(x)), near = tie && name.get(tie.close_to_id);
  return near ? t("Close to {name}", { name: near }) : null;
}

/** Everyone in the tree by name, also those it isn't drawing right now. */
export function FindPerson({ people, links, partnerships, ties, onPick, className }: { people: TreePerson[]; links: Link[]; partnerships: Partnership[]; ties: Tie[]; onPick: (id: string) => void; className: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>
        <svg aria-hidden viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><circle cx="8.5" cy="8.5" r="5.5" /><path d="m13 13 4.5 4.5" /></svg>{t("Find")}
      </button>
      {open && <Finder {...{ people, links, partnerships, ties, t }} onPick={onPick} onClose={() => setOpen(false)} />}
    </>
  );
}

function Finder({ people, links, partnerships, ties, t, onPick, onClose }: { people: TreePerson[]; links: Link[]; partnerships: Partnership[]; ties: Tie[]; t: T; onPick: (id: string) => void; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null), input = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null), chosen = useRef<string | null>(null);
  const [text, setText] = useState("");
  useEffect(() => { const el = box.current; el?.showModal(); input.current?.focus(); return () => el?.close(); }, []);
  const about = useMemo(() => {
    const name = new Map(people.map((p) => [p.id, p.display_name]));
    return new Map(people.map((p) => [p.id, [lifespan(p, t), belongs(p.id, name, links, partnerships, ties, t)].filter(Boolean)]));
  }, [people, links, partnerships, ties, t]);
  const found = useMemo(() => findPeople(people, text), [people, text]);
  const type = (to: string) => { setText(to); list.current?.scrollTo(0, 0); };
  const pick = (id: string) => { chosen.current = id; box.current?.close(); };
  return (
    // The person opens after this has closed, because closing hands the focus back to the Find button.
    <dialog ref={box} aria-label={t("Find someone")} onKeyDown={(e) => e.stopPropagation()} onClose={() => { onClose(); if (chosen.current) onPick(chosen.current); }}
      className="m-0 mx-auto h-dvh max-h-none w-full max-w-xl flex-col overflow-hidden bg-paper text-ink backdrop:bg-pine-deep/80 open:flex">
      <form role="search" onSubmit={(e) => { e.preventDefault(); if (text.trim() && found.length === 1) pick(found[0].person.id); else input.current?.blur(); }} className="flex items-center gap-2 p-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))]">
        <input ref={input} type="search" enterKeyHint="search" value={text} onChange={(e) => type(e.target.value)} aria-label={t("Find someone")} placeholder={t("Any part of a name")} maxLength={120} autoComplete="off" autoCorrect="off" spellCheck={false}
          className="min-h-12 min-w-0 flex-1 rounded-full border-2 border-moss bg-white px-5 text-lg placeholder:text-fern [&::-webkit-search-cancel-button]:hidden" />
        <button type="button" onClick={() => box.current?.close()} aria-label={t("Close")} className="grid size-12 shrink-0 place-items-center rounded-full bg-ink text-xl text-paper">×</button>
      </form>
      <p role="status" className="px-5 pb-2 text-fern">{!text.trim() ? t("Everyone in the tree: {n}", { n: found.length }) : found.length ? t("Found: {n}", { n: found.length }) : t("No one by that name. Try fewer letters, or another spelling.")}</p>
      {/* Scrolling puts the keyboard away, so the end of the list can be reached. */}
      <div ref={list} onTouchMove={() => input.current?.blur()} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <ul className="divide-y divide-moss/25">{found.map(({ person: p, as }) => (
          <li key={p.id}><button type="button" onClick={() => pick(p.id)} className="flex min-h-16 w-full items-center gap-3 px-1 py-2.5 text-left">
            {p.portrait ? <Face src={p.portrait} size={48} /> : <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-full bg-leaf text-lg font-bold">{[...p.display_name][0]}</span>}
            <span className="min-w-0"><span className="block text-lg font-bold leading-snug">{p.display_name}</span>
              {as && <span className="block leading-snug">{t(namedAs(p.person_names.find((n) => n.as_written === as)!.kind), { name: as })}</span>}
              {about.get(p.id)!.map((line) => <span key={line} className="block leading-snug text-fern">{line}</span>)}</span>
          </button></li>
        ))}</ul>
      </div>
    </dialog>
  );
}
