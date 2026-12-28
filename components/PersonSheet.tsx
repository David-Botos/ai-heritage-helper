"use client";
import { useT } from "@/components/Lang";
import Link from "next/link";
import { Suspense, use } from "react";
import { familyOf, lifespan, type Relative } from "@/lib/family";
import { Face } from "./Face";
import { Originals, Stories } from "./Originals";
import type { Link as ParentLink, Details, Partnership, Tie, TreePerson } from "@/lib/types";

type Props = { person: TreePerson; people: TreePerson[]; links: ParentLink[]; partnerships: Partnership[]; ties: Tie[]; details: Promise<Details | null>; canEdit: boolean; isRoot: boolean; onPick: (id: string) => void; onRoot: (id: string) => void; onClose: () => void };

/** The quick look from the tree. The evidence for each fact lives on the full profile. */
export function PersonSheet({ person, people, links, partnerships, ties, details, canEdit, isRoot, onPick, onRoot, onClose }: Props) {
  const t = useT();
  const family = familyOf(person.id, people, links, partnerships, ties, t);
  const years = lifespan(person, t);
  const second = "flex min-h-12 min-w-0 flex-1 items-center justify-center rounded-full border-2 border-ink px-4 text-center font-semibold leading-tight";
  const group = (title: string, list: Relative[]) => list.length > 0 && (
    <section>
      <h3 className="font-bold">{title}</h3>
      <ul className="mt-2 flex flex-wrap gap-2">{list.map((r) => (
        <li key={r.id}><button className={`flex min-h-11 items-center gap-2 rounded-full border-2 border-moss/40 pr-4 text-left font-semibold leading-tight ${r.portrait ? "pl-1" : "pl-4"}`} onClick={() => onPick(r.id)}><Face src={r.portrait} size={36} /><span>{r.name}{r.state && <span className="block text-sm font-normal text-fern">{r.state}</span>}</span></button></li>
      ))}</ul>
    </section>
  );
  return (
    <div className="space-y-5 text-ink">
      <header data-flip-id={`person-${person.id}`} className="rounded-2xl bg-leaf p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-4"><Face src={person.portrait} size={88} /><h2 id="sheet-name" className={`${person.portrait ? "text-2xl" : "text-3xl"} font-bold leading-tight text-balance`}>{person.display_name}</h2></div>
          <button onClick={onClose} aria-label={t("Close")} className="grid size-11 shrink-0 place-items-center rounded-full bg-ink text-xl text-paper">×</button>
        </div>
        {years && <p className="mt-1">{years}</p>}
      </header>
      <Suspense fallback={<p role="status" className="grid h-64 place-items-center text-fern motion-safe:animate-pulse">{t("Opening…")}</p>}><More id={person.id} details={details} /></Suspense>
      <Link href={`/people/${person.id}`} className="flex min-h-12 w-full items-center justify-center rounded-full bg-ink px-5 font-semibold text-paper">
        {t("Full profile")}
      </Link>
      {(!isRoot || canEdit) && <div className="flex gap-2">
        {!isRoot && <button onClick={() => onRoot(person.id)} className={second}>{t("See {name}’s tree", { name: person.display_name.split(" ")[0] })}</button>}
        {canEdit && <Link href={`/people/${person.id}?edit=menu`} className={second}>{t("Add or fix")}</Link>}
      </div>}
      {group(t("Parents"), family.parents)}
      {group(t("Husband, wife or partner"), family.partners)}
      {group(t("Brothers and sisters"), family.siblings)}
      {group(t("Children"), family.children)}
      {group(t("Close to the family"), family.close)}
    </div>
  );
}

/** Life story and documents. They reach the phone just after the tree does, so an early tap may wait a moment for them. */
function More({ id, details }: { id: string; details: Promise<Details | null> }) {
  const t = useT();
  const all = use(details), more = all?.[id];
  if (!all) return <p>{t("Their story and documents didn’t load. The full profile has them.")}</p>;
  if (!more) return null;
  return (
    <>
      {more.bio_md && <p className="line-clamp-3 whitespace-pre-line font-read text-lg">{more.bio_md}</p>}
      {more.originals.length > 0 && <section><h3 className="font-bold">{t("Documents")}</h3><Originals key={id} docs={more.originals} personId={id} strip /></section>}
      {more.originals.some((d) => d.story) && <section><h3 className="font-bold">{t("Stories from the records")}</h3><Stories key={`${id} stories`} docs={more.originals} personId={id} strip /></section>}
    </>
  );
}
