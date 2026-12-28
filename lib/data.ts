import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { T } from "./i18n";
import type { MapPerson } from "./journeys";
import { DOC_NOTES } from "./types";
import type { Details, Editing, MemoryRow, Doc, DocFile, Fact, Link, ListedDoc, Original, Partnership, Person, Review, Tie, TreePerson } from "./types";

const CLAIM = "claim:claims(id,statement,grade,rationale,claim_evidence(stance,quote,document:documents(id,title)))";
const CLAIM_ONLY = "claim:claims(id,statement,grade)";
const FILE = "page,bucket,object_path,mime,width,height";
const DOC = `id,kind,title,date_text,citation,source_url,iiif_url,rights,review_status,review_note,told_in_app,to_read,memory_by,uploaded_by,aged,place:places(name),document_files(id,name,${FILE}),${DOC_NOTES.replace("document_people(role,", "document_people(role,file_id,region,")}`;

const PAPERS = `document_people(role,document:documents(id,title,kind,date_text,date_from,review_status,told_in_app,to_read,memory_by,iiif_url,story_title,story,document_files(${FILE})))`;

/** Each person's documents, in the order of `rows`. What someone told the app is only a source: it shows under “why?”, not here. Memories have their own place on the page. */
function papersOf(rows: Pick<PersonRow, "document_people">[]): Original[][] {
  const originals = originalsOf(rows.flatMap((p) => p.document_people.flatMap(({ document: d }) => (d && d.review_status !== "rejected" && !d.told_in_app && !d.memory_by ? [d] : []))));
  // People on the same paper share one object, so it is sent to the phone once.
  return rows.map((p) => { const mine = new Set(p.document_people.map((d) => d.document?.id)); return originals.filter((o) => mine.has(o.id)); });
}

type CoupleEvent = { id: string; kind: string; date_text: string | null; date_from: string | null; event_people: { person_id: string }[] };
/** The events that say what happened to a marriage. */
const coupleEvents = (db: SupabaseClient) => db.from("events").select("id,kind,date_text,date_from,event_people(person_id)").or("kind.like.marriage*,kind.like.divorce*,kind.eq.death");
function withDates(couples: Partnership[], people: Pick<Person, "id" | "living_status">[], events: CoupleEvent[]): Partnership[] {
  return couples.map((c) => {
    const when = (kind: string, ...who: string[]) => { const e = events.filter((x) => x.kind.startsWith(kind) && who.every((w) => x.event_people.some((p) => p.person_id === w))).sort((a, b) => (a.date_from ?? "9999").localeCompare(b.date_from ?? "9999"))[0]; return e && { id: e.id, text: e.date_text, from: e.date_from }; };
    const gone = [c.person_a, c.person_b].flatMap((id) => { const died = when("death", id); return died || people.find((p) => p.id === id)?.living_status === "deceased" ? [{ id, text: died?.text ?? null, from: died?.from ?? null }] : []; });
    return { ...c, wed: when("marriage", c.person_a, c.person_b), split: when("divorce", c.person_a, c.person_b), gone };
  });
}

/** What it takes to draw the tree: names, faces, life dates and who belongs to whom. The rest comes from loadDetails. */
export async function loadTree(db: SupabaseClient) {
  const [people, links, partnerships, ties, events] = await Promise.all([
    db.from("people").select("id,display_name,living_status,portrait_path,person_names(kind,surname,as_written),event_people(event:events(kind,date_text,date_from))").order("created_at").order("display_name"),
    db.from("parent_child").select(`parent_id,child_id,${CLAIM_ONLY}`),
    db.from("partnerships").select(`person_a,person_b,kind,${CLAIM_ONLY}`),
    db.from("close_ties").select(`person_id,close_to_id,kind,${CLAIM_ONLY}`),
    coupleEvents(db),
  ]);
  const error = people.error ?? links.error ?? partnerships.error ?? ties.error ?? events.error;
  if (error) throw new Error(error.message);
  return {
    people: (people.data as unknown as (Omit<TreePerson, "portrait"> & { portrait_path: string | null })[]).map(({ portrait_path, ...p }): TreePerson => ({
      ...p, portrait: faceOf(portrait_path), event_people: p.event_people.filter((e) => e.event?.kind === "birth" || e.event?.kind === "death"),
    })),
    links: links.data as unknown as Link[], partnerships: withDates(partnerships.data as unknown as Partnership[], people.data as unknown as TreePerson[], events.data as unknown as CoupleEvent[]), ties: ties.data as unknown as Tie[],
  };
}

/** What the tree's panel adds about each person, by id. It follows the tree to the phone, so nobody waits for it. Null if it couldn't be read. */
export async function loadDetails(db: SupabaseClient): Promise<Details | null> {
  const { data, error } = await db.from("people").select(`id,bio_md,${PAPERS}`);
  if (error) return null;
  const rows = data as unknown as Pick<PersonRow, "id" | "bio_md" | "document_people">[], papers = papersOf(rows);
  return Object.fromEntries(rows.map((p, i) => [p.id, { bio_md: p.bio_md, originals: papers[i] }]));
}

/** One person with all their evidence. Of everyone else, only the name, the face, the life dates and who their parents are. */
export async function loadPerson(db: SupabaseClient, id: string) {
  const [one, everyone, links, own, partnerships, ties, events] = await Promise.all([
    db.from("people").select(`id,display_name,living_status,bio_md,bio_stale,portrait_path,person_names(id,kind,surname,as_written,${CLAIM}),event_people(role,event:events(id,kind,date_text,date_from,place:places(name),${CLAIM})),${PAPERS}`).eq("id", id).maybeSingle(),
    db.from("people").select("id,display_name,living_status,portrait_path,event_people(event:events(kind,date_text,date_from))").order("created_at").order("display_name"),
    db.from("parent_child").select(`parent_id,child_id,${CLAIM_ONLY}`),
    db.from("parent_child").select(`parent_id,child_id,${CLAIM}`).or(`parent_id.eq.${id},child_id.eq.${id}`),
    db.from("partnerships").select(`person_a,person_b,kind,${CLAIM}`).or(`person_a.eq.${id},person_b.eq.${id}`),
    db.from("close_ties").select(`person_id,close_to_id,kind,${CLAIM}`).or(`person_id.eq.${id},close_to_id.eq.${id}`),
    coupleEvents(db),
  ]);
  const error = one.error ?? everyone.error ?? links.error ?? own.error ?? partnerships.error ?? ties.error ?? events.error;
  if (error) throw new Error(error.message);
  if (!one.data) return null;
  const { document_people, portrait_path, ...row } = one.data as unknown as PersonRow;
  const person: Person = { ...row, portrait: faceOf(portrait_path), originals: papersOf([{ document_people }])[0] };
  const others = (links.data as unknown as Link[]).filter((l) => l.parent_id !== id && l.child_id !== id);
  return {
    person,
    people: (everyone.data as unknown as (Pick<PersonRow, "id" | "display_name" | "portrait_path"> & Pick<TreePerson, "event_people">)[]).map((p) => ({ id: p.id, display_name: p.display_name, portrait: faceOf(p.portrait_path), life: p.event_people })),
    links: [...(own.data as unknown as Link[]), ...others], partnerships: withDates(partnerships.data as unknown as Partnership[], everyone.data as unknown as Pick<PersonRow, "id" | "living_status">[], events.data as unknown as CoupleEvent[]), ties: ties.data as unknown as Tie[],
  };
}

/** Only for people who can edit. */
export async function loadEditing(db: SupabaseClient, t: T, id: string | null): Promise<Editing> {
  const [people, places, ties] = await Promise.all([
    db.from("people").select("id,display_name,person_names(as_written),event_people(role,event:events(id,kind,date_text,date_from,place_id,place:places(name)))").order("display_name"),
    db.from("places").select("id,name").order("name"),
    db.from("close_ties").select("person_id,close_to_id"),
  ]);
  const error = people.error ?? places.error ?? ties.error;
  if (error) throw new Error(error.message);
  type Life = { id: string; kind: string; date_text: string | null; date_from: string | null; place_id: string | null; place: { name: string } | null };
  const rows = people.data as unknown as { id: string; display_name: string; person_names: { as_written: string | null }[]; event_people: { role: string; event: Life | null }[] }[];
  // The same choice save_life_event makes: one with a date first.
  const life = (p: (typeof rows)[number] | undefined, kind: string) => (p?.event_people ?? []).flatMap((x) => (x.role === "subject" && x.event?.kind === kind ? [x.event] : []))
    .sort((a, b) => Number(!a.date_from) - Number(!b.date_from) || a.id.localeCompare(b.id))[0];
  const own = (kind: string) => { const e = life(rows.find((p) => p.id === id), kind); return e ? { id: e.id, date_text: e.date_text, place_id: e.place_id, place: e.place?.name ?? null } : null; };
  return {
    places: places.data as { id: string; name: string }[], birth: own("birth"), death: own("death"),
    people: rows.map((p) => {
      const year = life(p, "birth")?.date_text?.match(/(about )?\d{4}/)?.[0];
      // Tells two people of one name apart, also when a friend turns out to be family.
      const tie = ties.data!.find((x) => x.person_id === p.id), near = tie && rows.find((x) => x.id === tie.close_to_id)?.display_name;
      return { id: p.id, name: p.display_name, also: [...new Set(p.person_names.flatMap((n) => (n.as_written && n.as_written !== p.display_name ? [n.as_written] : [])))], note: year ? t("born {year}", { year: t.date(year) }) : near && t("close to {name}", { name: near }) };
    }),
  };
}

/** Who was where, for the map. Places without coordinates are left out. */
export async function loadPlaces(db: SupabaseClient) {
  const [people, links, partnerships] = await Promise.all([
    db.from("people").select("id,display_name,living_status,person_names(kind,surname),event_people(event:events(id,kind,date_text,date_from,why_moved,world_then,place:places(id,name,country,lat,lng,precision),claim:claims(grade)))").order("created_at").order("display_name"),
    db.from("parent_child").select("parent_id,child_id,claim:claims(grade)"),
    db.from("partnerships").select("person_a,person_b"),
  ]);
  const error = people.error ?? links.error ?? partnerships.error;
  if (error) throw new Error(error.message);
  const rows = people.data as unknown as MapPerson[];
  for (const p of rows) for (const { event: e } of p.event_people) if (e?.place && e.place.lat === null) e.place = null;
  return { people: rows, links: links.data as unknown as Pick<Link, "parent_id" | "child_id" | "claim">[], partnerships: partnerships.data as Pick<Partnership, "person_a" | "person_b">[] };
}

type TreeDoc = { id: string; title: string; kind: string; date_text: string | null; date_from: string | null; review_status: Review; told_in_app: boolean; to_read: boolean; memory_by: string | null; iiif_url: string | null; story_title: string | null; story: string | null; document_files: DocFile[] };
type PersonRow = Omit<Person, "portrait" | "originals"> & { portrait_path: string | null; document_people: { role: string | null; document: TreeDoc | null }[] };

// These addresses stay the same from visit to visit, so the phone can keep the pictures. See app/picture/route.ts.
export const faceOf = (path: string | null) => path && `/picture?face=${encodeURIComponent(path)}`;

/** A light picture of its first page. Null when there's only text. */
function thumbOf(d: Pick<TreeDoc, "iiif_url" | "document_files">) {
  const first = d.document_files.filter((f) => f.mime.startsWith("image/")).sort((a, b) => a.page - b.page)[0];
  return first ? `/picture?page=${encodeURIComponent(first.object_path)}` : d.iiif_url && `${d.iiif_url}/full/800,/0/default.jpg`;
}

/** Documents with a picture first, then papers we only have as text, then conversations. Oldest first in each. */
function originalsOf(docs: TreeDoc[]): Original[] {
  const pages = (d: TreeDoc) => d.document_files.filter((f) => f.mime.startsWith("image/")).sort((a, b) => a.page - b.page);
  const rank = (d: TreeDoc) => (d.iiif_url || pages(d).length ? 0 : d.kind === "interview" ? 2 : 1);
  return [...new Map(docs.map((d) => [d.id, d])).values()]
    .sort((a, b) => rank(a) - rank(b) || (a.date_from ?? "9999").localeCompare(b.date_from ?? "9999"))
    .map((d) => {
      const all = pages(d), f = all[0];
      return {
        id: d.id, title: d.title, kind: d.kind, date_text: d.date_text, story_title: d.story_title, story: d.story,
        thumb: thumbOf(d),
        ratio: f?.width && f.height ? f.width / f.height : null,
        pages: all.length + (d.iiif_url ? 1 : 0),
        to_read: d.to_read,
      };
    });
}

export async function loadFacts(db: SupabaseClient, id: string) {
  const { data, error } = await db.from("person_facts").select(`basis,sort,${CLAIM}`).eq("person_id", id).order("sort");
  if (error) throw new Error(error.message);
  return data as unknown as Fact[];
}

/** What people remember about someone, newest first. */
export async function loadMemories(db: SupabaseClient, id: string) {
  const { data, error } = await db.from("documents").select("id,transcript,translation,memory_by,uploaded_by,about:document_people!inner(person_id)").eq("about.person_id", id).not("memory_by", "is", null).neq("review_status", "rejected").order("date_from", { ascending: false });
  if (error) throw new Error(error.message);
  return data as unknown as MemoryRow[];
}

type ListRow = Pick<TreeDoc, "id" | "title" | "kind" | "date_text" | "review_status" | "told_in_app" | "to_read" | "memory_by" | "iiif_url" | "story_title" | "document_files"> & { place: { name: string } | null; document_people: { person: { display_name: string; person_names: { as_written: string | null }[] } | null }[] };
/** Every document for the Documents page, oldest first: what a row shows and what can be searched. The text of each stays behind, because the list is long. */
export async function loadDocs(db: SupabaseClient): Promise<ListedDoc[]> {
  const { data, error } = await db.from("documents").select("id,title,kind,date_text,review_status,told_in_app,to_read,memory_by,iiif_url,story_title,place:places(name),document_files(page,bucket,object_path,mime),document_people(person:people(display_name,person_names(as_written)))").order("date_from", { nullsFirst: false }).order("title");
  if (error) throw new Error(error.message);
  return (data as unknown as ListRow[]).map((d) => {
    const people = d.document_people.flatMap((x) => x.person ?? []), names = people.map((p) => p.display_name);
    return {
      id: d.id, title: d.title, kind: d.kind, date_text: d.date_text, story_title: d.story_title, to_read: d.to_read, place: d.place?.name ?? null, thumb: thumbOf(d),
      people: names, also: people.flatMap((p) => p.person_names.flatMap((n) => (n.as_written && !names.includes(n.as_written) ? [n.as_written] : []))),
      shelf: d.told_in_app ? "told" : d.review_status === "accepted" || d.memory_by ? "archive" : d.review_status, group: d.memory_by ? "memory" : d.kind,
    };
  });
}

export async function loadDoc(db: SupabaseClient, id: string) {
  const { data, error } = await db.from("documents").select(DOC).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data as unknown as Doc | null;
}
