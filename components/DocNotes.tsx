"use client";
import { useT } from "@/components/Lang";
import { mark } from "@/lib/i18n";
import Link from "next/link";
import { useState } from "react";
import type { DocNotesData } from "@/lib/types";
import { GRADE_TEXT } from "./Grade";

/** Roles that say nothing more than "this person is in it". */
const PLAIN = ["named", "subject", "mentioned"];

const claimsOf = (doc: DocNotesData) => doc.claim_evidence.filter((e) => e.claim && e.claim.grade !== "disproven");
const verdict = (stance: string, grade: keyof typeof GRADE_TEXT) => (stance === "contradicts" ? mark("This record disagrees") : GRADE_TEXT[grade]);

/** What a document taught us, one card at a time, to swipe through beside the scan. */
export function Learned({ doc, onStory }: { doc: DocNotesData; onStory: () => void }) {
  const t = useT();
  const [at, setAt] = useState(0);
  const claims = claimsOf(doc), total = claims.length + (doc.story ? 1 : 0);
  if (!total) return null;
  const card = "w-[86%] shrink-0 snap-center rounded-2xl p-4 text-ink only:w-full";
  return (
    <section aria-labelledby="learned">
      <div className="flex items-baseline justify-between"><h3 id="learned" className="font-bold">{t("What we learned")}</h3>{total > 1 && <p className="text-sm text-leaf">{t("{n} of {total}", { n: at + 1, total })}</p>}</div>
      <ul data-own-arrows tabIndex={0} aria-label={t("What we learned")} onScroll={(e) => {
          const { scrollLeft, scrollWidth, clientWidth } = e.currentTarget;
          setAt(Math.round((scrollLeft / Math.max(1, scrollWidth - clientWidth)) * (total - 1)));
        }} className="-mx-4 mt-2 flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain px-4 [scrollbar-width:none]">
        {doc.story && <li className={`${card} bg-leaf`}><p className="text-lg font-bold leading-snug">{doc.story_title}</p><button onClick={onStory} className="-mb-2 min-h-11 font-semibold underline underline-offset-4">{t("Read the story")}</button></li>}
        {claims.map(({ claim, stance, quote }) => (
          <li key={claim!.id} className={`${card} bg-paper`}>
            <p className="leading-snug">{claim!.statement}</p>
            {quote && <p className="mt-1 line-clamp-2 font-read italic leading-snug">“{quote}”</p>}
            <p className="mt-1 text-sm text-fern">{t(verdict(stance, claim!.grade))}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Everything we've drawn from a document: its story, its words, what it proves and who is in it. */
export function DocNotes({ doc, learned = true, only }: { doc: DocNotesData; learned?: boolean; /** Its story and words, or what it proves. */ only?: "words" | "facts" }) {
  const t = useT();
  const card = "rounded-2xl bg-paper p-5 text-ink", body = "mt-2 whitespace-pre-line font-read text-lg";
  const claims = learned && only !== "words" ? claimsOf(doc) : [], words = only !== "facts";
  const people = only ? [] : doc.document_people.filter((d) => d.person);
  return (
    <>
      {words && doc.story && <section data-story className="scroll-mt-4 rounded-2xl bg-leaf p-5 text-ink"><h2 className="text-2xl font-bold leading-tight text-balance">{doc.story_title}</h2><p className={body}>{doc.story}</p></section>}
      {people.length > 0 && (
        <section><h2 className="text-xl font-bold">{t("People")}</h2><ul className="mt-2 flex flex-wrap gap-2">{people.map(({ role, person }) => (
          <li key={person!.id}><Link href={`/people/${person!.id}`} className="flex min-h-11 flex-col justify-center rounded-3xl border-2 border-leaf px-4 py-1.5 font-semibold leading-tight">{person!.display_name}{role && !PLAIN.includes(role) && <span className="text-sm font-normal text-leaf first-letter:uppercase">{role}</span>}</Link></li>
        ))}</ul></section>
      )}
      {words && doc.translation && <section className={card}><h2 className="font-bold">{t("In English")}</h2><p className={body}>{doc.translation}</p></section>}
      {words && doc.transcript && <section className={card}><h2 className="font-bold">{doc.translation ? t("As written") : t("Text")}</h2><p className={body}>{doc.transcript}</p></section>}
      {claims.length > 0 && (
        <section className={card}><h2 className="font-bold">{t("What it tells us")}</h2><ul className="mt-2 divide-y divide-moss/25">{claims.map(({ claim, stance, quote }) => (
          <li key={claim!.id} className="py-3 last:pb-0">
            <p className="text-lg leading-snug">{claim!.statement}</p>
            {quote && <p className="mt-1 font-read italic">“{quote}”</p>}
            <p className="mt-1 text-sm text-fern">{t(verdict(stance, claim!.grade))}</p>
          </li>
        ))}</ul></section>
      )}
    </>
  );
}
