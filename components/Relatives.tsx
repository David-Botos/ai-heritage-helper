"use client";
import { useT } from "@/components/Lang";
import Link from "next/link";
import { useId, useState, type ReactNode } from "react";
import type { Relative } from "@/lib/family";
import { Face } from "./Face";
import { GRADE_TEXT, Reasons } from "./Grade";

/** One group of close family. Going to someone’s page is what people come here for, so a whole row does that. The evidence and `fix` are one quiet line underneath. */
export function Relatives({ title, list, from, fix }: { title: string; list: Relative[]; from: string; /** Puts right what’s wrong in this group. */ fix?: ReactNode }) {
  const t = useT(), [open, setOpen] = useState(false), box = useId();
  if (!list.length) return null;
  const faces = list.some((r) => r.portrait), known = list.flatMap((r) => (!r.note && r.claim ? [{ id: r.id, name: r.name, claim: r.claim }] : []));
  // Doubt is worth a word before anyone asks.
  const doubt = ({ note, claim }: Relative) => (note ? null : !claim ? t("No evidence recorded yet.") : claim.grade === "proven" ? null : t(GRADE_TEXT[claim.grade]));
  return (
    <div className="self-start rounded-3xl bg-paper px-5 pb-1 pt-4 text-ink">
      <h3 className="font-bold text-fern">{title}</h3>
      <ul className="divide-y divide-moss/25">{list.map((r) => (
        <li key={r.id}>
          <Link href={`/people/${r.id}`} className="-mx-2 flex min-h-16 items-center gap-3 rounded-xl px-2 py-3 active:bg-leaf/40">
            {faces && (r.portrait ? <Face src={r.portrait} size={48} /> : <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-full bg-leaf text-lg font-bold">{r.name.charAt(0)}</span>)}
            <span className="min-w-0 flex-1 break-words">
              <span className="block text-lg font-semibold leading-snug">{r.name}</span>
              {[r.years, r.note ?? [r.state, doubt(r)].filter(Boolean).join(" · ")].filter(Boolean).map((line) => <span key={line} className="block leading-snug text-fern first-letter:uppercase">{line}</span>)}
            </span>
            <svg aria-hidden viewBox="0 0 8 12" className="h-3.5 w-2.5 shrink-0 fill-none stroke-fern stroke-2"><path d="M1.5 1l5 5-5 5" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </Link>
        </li>
      ))}</ul>
      {(known.length > 0 || fix) && <div className="flex justify-between gap-3 border-t border-moss/25 text-fern">
        {known.length > 0 && <button type="button" aria-expanded={open} aria-controls={box} onClick={() => setOpen(!open)} className="flex min-h-12 items-center gap-2 text-left font-semibold">{t("How do we know?")}<span aria-hidden className={`text-2xl leading-none ${open ? "rotate-45" : ""}`}>+</span></button>}
        {fix}
      </div>}
      <div id={box} hidden={!open}>{open && <ul className="space-y-4 pb-4">{known.map((r) => (
        <li key={r.id} className="space-y-2"><p><span className="font-semibold">{r.name}</span><span className="block text-fern">{t(GRADE_TEXT[r.claim.grade])}</span></p><Reasons claim={r.claim} from={from} /></li>
      ))}</ul>}</div>
    </div>
  );
}
