import { getT } from "@/lib/lang";
import { localize } from "@/lib/translate";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { EditButton, EditPerson } from "@/components/EditPerson";
import { Face } from "@/components/Face";
import { FaceOk } from "@/components/FaceOk";
import { WhyWeThinkSo } from "@/components/Grade";
import { Memory } from "@/components/Memory";
import { Originals, Stories } from "@/components/Originals";
import { Timeline } from "@/components/Timeline";
import { Relatives } from "@/components/Relatives";
import { Settle } from "@/components/Settle";
import { loadEditing, loadFacts, loadMemories, loadPerson } from "@/lib/data";
import { loadQuestions } from "@/lib/history";
import { namedAs } from "@/lib/kinds";
import { eventsOf, familyOf, lifespan, type Relative } from "@/lib/family";
import { TreePhoto } from "@/components/TreePhoto";
import { requireMember } from "@/lib/supabase-server";
import type { Fact, Piece } from "@/lib/types";

const VIEWS = ["menu", "birth", "death", "name", "relative", "parent", "sibling", "partner", "child", "wrong", "memory", "unparent", "couple", "split", "same"] as const;

export default async function PersonPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string | string[] }> }) {
  const t = await getT();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { db, canEdit, isOwner, userId, personId } = await requireMember();
  const [{ data: choice }, found, facts, memories, editing, questions, { edit }] = await Promise.all([db.rpc("face_choice", { p_person: id }), loadPerson(db, id), loadFacts(db, id), loadMemories(db, id), canEdit ? loadEditing(db, t, id) : null, canEdit ? loadQuestions(db, t, userId, id) : [], searchParams]);
  if (!found) notFound();
  // Its kind decides how an event is used, so only what’s shown of it is translated.
  const said = Object.fromEntries((await Promise.all([localize(db, t, found.person.event_people.flatMap(({ event: e }) => (e ? [{ id: e.id, what: e.kind }] : []))), localize(db, t, [found, facts, memories, questions])]))[0].map((e) => [e.id, e.what]));
  const { person, people, links, partnerships, ties } = found;

  const first = person.display_name.split(" ")[0];
  const family = familyOf(id, people, links, partnerships, ties, t);
  const events = eventsOf(person);
  const years = lifespan(person, t);
  const names = person.person_names.filter((n) => n.as_written && n.as_written !== person.display_name);
  const facet = (basis: Fact["basis"]) => facts.filter((f) => f.basis === basis && f.claim && f.claim.grade !== "disproven");
  const stated = facet("stated"), inferred = facet("inferred");
  const h2 = "text-2xl font-bold text-balance";

  const factList = (list: Fact[]) => (
    <ul className="mt-3 divide-y divide-moss/25">{list.map((f) => (
      <li key={f.claim!.id} className="pt-3"><p className="text-lg leading-snug">{f.claim!.statement}</p><WhyWeThinkSo from={id} claim={f.claim} /></li>
    ))}</ul>
  );
  const slot = "min-h-12 rounded-2xl border-2 border-dashed border-leaf px-4 text-left font-semibold text-leaf";
  const fix = "min-h-11 shrink-0 px-2 font-semibold text-leaf underline underline-offset-4";
  const mend = "-mr-2 min-h-12 shrink-0 px-2 font-semibold";

  const page = (
    <main className="mx-auto max-w-3xl space-y-10 p-4 pb-32 pt-[max(1rem,env(safe-area-inset-top))]">
      <div className="space-y-4">
        <Link href="/" className="inline-flex min-h-11 items-center font-semibold text-leaf">← {t("Tree")}</Link>
        <header className="rounded-3xl bg-leaf p-6 text-ink">
          <Face src={person.portrait} size={144} className="mb-2" />
          {canEdit && person.portrait && <TreePhoto change person={id} name={first} docs={person.originals} className="mb-2 min-h-11 font-semibold underline underline-offset-4" />}
          <h1 className="text-4xl font-bold leading-tight text-balance">{person.display_name}</h1>
          {years && <p className="mt-1 text-lg">{years}</p>}
          {names.map((n, i) => <p key={i}>{t(namedAs(n.kind), { name: n.as_written! })}</p>)}
          <EditButton view="menu" className="mt-4 min-h-12 rounded-full bg-ink px-5 font-semibold text-paper">{t("Add or fix")}</EditButton>
        </header>
        {editing && !(person.portrait && editing.birth && editing.birth.date_text && editing.birth.place_id && family.parents.length > 1) && (
          <div className="flex flex-wrap gap-2">
            {!person.portrait && <TreePhoto change={false} person={id} name={first} docs={person.originals} className={slot} />}
            {!editing.birth?.date_text && <EditButton view="birth" className={slot}>{t("+ When was {name} born?", { name: first })}</EditButton>}
            {editing.birth?.date_text && !editing.birth.place_id && <EditButton view="birth" className={slot}>{t("+ Where was {name} born?", { name: first })}</EditButton>}
            {family.parents.length < 2 && <EditButton view="parent" className={slot}>{family.parents.length ? t("+ Add the other parent") : t("+ Who were the parents?")}</EditButton>}
          </div>
        )}
        <Settle questions={questions} isOwner={isOwner} />
        {person.bio_md
          ? <p className="max-w-[62ch] whitespace-pre-line font-read text-xl leading-relaxed">{person.bio_md}</p>
          : <p className="text-lg">{t("We don’t know much about {name} yet.", { name: first })}</p>}
        {person.bio_md && person.bio_stale && <p className="text-leaf">{t("Something about {name} has changed since this was written, so parts of it may be out of date.", { name: first })}</p>}
      </div>

      {person.originals.some((d) => d.story) && <section><h2 className={h2}>{t("Stories from the records")}</h2><Stories docs={person.originals} personId={id} /></section>}

      {(canEdit || Object.values(family).some((l) => l.length)) && (
        <section><h2 className={h2}>{t("Family")}</h2><div className="mt-3 grid gap-4 sm:grid-cols-2">
          <Relatives title={t("Parents")} list={family.parents} from={id} fix={<EditButton view="unparent" label={t("Fix a parent")} className={mend}>{t("Fix")}</EditButton>} />
          <Relatives title={t("Husband, wife or partner")} list={family.partners} from={id} fix={<EditButton view="couple" label={t("What happened to this marriage?")} className={mend}>{t("Fix")}</EditButton>} />
          <Relatives title={t("Brothers and sisters")} list={family.siblings} from={id} />
          <Relatives title={t("Children")} list={family.children} from={id} />
          <Relatives title={t("Close to the family")} list={family.close} from={id} />
        </div><EditButton view="relative" className={`${slot} mt-4 w-full`}>{t("+ Add a relative")}</EditButton></section>
      )}

      {events.length > 0 && (
        <section>
          <h2 className={h2}>{t("Life")}</h2>
          <Timeline>{events.map((e) => (
            <li key={e.id}><div className="flex items-start justify-between gap-3"><p className="text-lg font-semibold leading-snug first-letter:uppercase">{said[e.id]}</p>{(e.id === editing?.birth?.id || e.id === editing?.death?.id) && <EditButton view={e.id === editing?.birth?.id ? "birth" : "death"} className={`${fix} -my-2`}>{t("Fix")}</EditButton>}</div><p>{[e.date_text ? t.date(e.date_text) : t("Date not known"), e.place?.name].filter(Boolean).join(", ")}</p><WhyWeThinkSo from={id} claim={e.claim} dark /></li>
          ))}</Timeline>
        </section>
      )}

      <section>
        <h2 className={h2}>{t("Documents")}</h2>
        {person.originals.length ? <Originals docs={person.originals} personId={id} canEdit={canEdit} /> : <p className="mt-1">{t("Nothing attached yet.")}</p>}
        {canEdit && <Link href={`/add?person=${id}`} className={`${slot} mt-4 flex w-full items-center`}>{t("+ Add a photo or document")}</Link>}
      </section>

      {(memories.length > 0 || canEdit) && (
        <section>
          <h2 className={h2}>{t("Memories")}</h2>
          {memories.length > 0 && <ul className="mt-3 space-y-3">{memories.map((m) => <li key={m.id}><Memory id={m.id} text={m.transcript} translation={m.translation} by={m.memory_by} canEdit={isOwner || (canEdit && m.uploaded_by === userId)} /></li>)}</ul>}
          <EditButton view="memory" className={`${slot} mt-3 w-full`}>{t("+ Write down a memory of {name}", { name: first })}</EditButton>
          {person.living_status !== "deceased" && <Link href={`/talk?person=${id}`} className={`${slot} mt-3 flex w-full items-center`}>{t("+ Record a talk with {name}", { name: first })}</Link>}
        </section>
      )}

      {stated.length > 0 && <section className="rounded-3xl bg-paper p-5 text-ink"><h2 className={h2}>{t("What the records say")}</h2>{factList(stated)}</section>}
      {inferred.length > 0 && (
        <section className="rounded-3xl border-2 border-dashed border-leaf bg-paper p-5 text-ink">
          <h2 className={h2}>{t("What we can infer")}</h2>
          <p className="mt-1 text-fern">{t("No record says these outright. Open “why?” to see the reasoning.")}</p>
          {factList(inferred)}
        </section>
      )}

      {choice && <FaceOk key={id} person={id} name={first} choice={choice} me={personId === id} canEdit={canEdit} />}
    </main>
  );
  if (!editing) return page;
  const brief = (list: Relative[]) => list.map((r) => ({ id: r.id, name: r.name }));
  // Everything that could belong to someone else, if this turns out to be two people. A wedding or divorce goes with the partner.
  const shared = partnerships.flatMap((p) => [p.wed?.id, p.split?.id]), short = (text: string) => (text.length > 160 ? `${text.slice(0, 157)}…` : text);
  const kin = (kind: Piece["t"], list: Relative[], note: string): Piece[] => list.map((r) => ({ t: kind, id: r.id, text: r.name, note }));
  const pieces: Piece[] = [
    ...person.person_names.filter((n) => n.as_written).map((n) => ({ t: "name" as const, id: n.id, text: t(namedAs(n.kind), { name: n.as_written! }) })),
    ...kin("parent", family.parents, t("Parent")),
    ...family.partners.map((r) => ({ t: "partner" as const, id: r.id, text: r.name, note: r.state ?? t("Partner"), along: family.children.filter((c) => links.some((l) => l.parent_id === r.id && l.child_id === c.id)).map((c) => c.id) })),
    ...kin("child", family.children, t("Child")), ...kin("close", family.close, t("Close to the family")),
    ...events.filter((e) => !shared.includes(e.id)).map((e) => ({ t: "event" as const, id: e.id, text: said[e.id], note: [e.date_text && t.date(e.date_text), e.place?.name].filter(Boolean).join(" · ") })),
    ...[...stated, ...inferred].map((f) => ({ t: "fact" as const, id: f.claim!.id, text: short(f.claim!.statement) })),
    ...person.originals.map((d) => ({ t: "document" as const, id: d.id, text: d.title, note: d.date_text ? t.date(d.date_text) : undefined })),
    ...memories.map((m) => ({ t: "document" as const, id: m.id, text: short((t.lang === "en" && m.translation) || m.transcript || ""), note: t("Memory") })),
  ];
  return (
    <EditPerson key={id} pieces={pieces} id={id} name={person.display_name} living={person.living_status === "living"} editing={editing} parents={brief(family.parents)} partners={family.partners.map((r) => ({ id: r.id, name: r.name, couple: r.couple! }))} isOwner={isOwner} start={VIEWS.find((v) => v === edit) ?? null}>
      {page}
    </EditPerson>
  );
}
