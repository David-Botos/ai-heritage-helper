import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { faceOf } from "./data";
import { mark, type T } from "./i18n";
import type { Question } from "./types";

type Row = Record<string, unknown>;
type SetRow = { id: number; note: string; made_at: string; made_with: "app" | "claude"; made_by: string | null; undoes: number | null; undone_by: number | null };
export type Save = { id: number; note: string; who: string; when: string; undoneBy: number | null; canUndo: boolean; isUndo: boolean };
export type Line = { label: string; before: string | null; after: string | null; face?: boolean };
export type Change = { id: number; what: string; lines: Line[] };
/** One plain sentence, and how many times it happened. */
export type Said = { text: string; times: number };

const SET = "id,note,made_at,made_with,made_by,undoes,undone_by";
export const PER_PAGE = 30;

const toSave = (t: T, s: SetRow, me: string, names: Map<string, string>): Save => ({
  id: s.id, note: t.phrase(s.note), undoneBy: s.undone_by, isUndo: s.undoes !== null, canUndo: s.undone_by === null && !/^Put back: /.test(s.note),
  who: s.made_by && s.made_with === "claude" ? (s.made_by === me ? t("You, with Claude") : t("{name}, with Claude", { name: names.get(s.made_by) ?? t("Someone who has left") })) : s.made_by === me ? t("You") : s.made_by ? names.get(s.made_by) ?? t("Someone who has left") : s.made_with === "claude" ? "Claude" : t("Someone who has left"),
  when: new Date(s.made_at).toLocaleDateString(t.lang === "id" ? "id-ID" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }),
});
async function makers(db: SupabaseClient) {
  const { data, error } = await db.rpc("change_makers");
  if (error) throw new Error(error.message);
  return new Map((data as { user_id: string; name: string }[]).map((m) => [m.user_id, m.name]));
}

/** The newest saves first. The database shows the owner all of them, and an editor only their own. */
export async function loadSaves(db: SupabaseClient, t: T, me: string, before: number | null) {
  let query = db.from("change_sets").select(SET).order("id", { ascending: false }).limit(PER_PAGE + 1);
  if (before) query = query.lt("id", before);
  const [{ data, error }, names] = await Promise.all([query, makers(db)]);
  if (error) throw new Error(error.message);
  const rows = data as SetRow[];
  return { saves: rows.slice(0, PER_PAGE).map((s) => toSave(t, s, me, names)), older: rows.length > PER_PAGE ? rows[PER_PAGE - 1].id : null };
}

/** What still needs settling. The database shows the owner all of it, and an editor what they asked themselves. */
export async function loadQuestions(db: SupabaseClient, t: T, me: string, person?: string): Promise<Question[]> {
  let query = db.from("family_questions").select("id,kind,person_id,other_id,question,said,was,asked_by").is("answer", null).order("created_at", { ascending: false });
  if (person) query = query.eq("person_id", person);
  const [{ data, error }, names] = await Promise.all([query, makers(db)]);
  if (error) throw new Error(error.message);
  return (data as (Omit<Question, "who"> & { asked_by: string })[]).map(({ asked_by, ...q }) => ({ ...q, who: asked_by === me ? null : names.get(asked_by) ?? t("Someone who has left") }));
}

/** What each kind of record is called, and the column that says which one it is. */
const KINDS: Record<string, [name: string, title: string]> = {
  people: [mark("person"), "display_name"], places: [mark("place"), "name"], repositories: [mark("archive"), "name"], documents: [mark("document"), "title"], document_files: [mark("page"), "page"],
  claims: [mark("finding"), "statement"], person_names: [mark("name"), "as_written"], events: [mark("event"), "kind"], research_log: [mark("research note"), "question"], partnerships: [mark("couple"), ""],
  parent_child: [mark("parent and child"), ""], close_ties: [mark("close friend of the family"), ""], event_people: [mark("person at an event"), ""], document_people: [mark("person in a document"), ""],
  family_questions: [mark("question for the owner"), "question"], helper_questions: [mark("question for family"), "question"], person_facts: [mark("fact about a person"), ""], claim_evidence: [mark("piece of evidence"), "quote"],
};
/** The columns worth showing, in plain words. Anything else that changed is counted, not shown. */
const LABELS: Record<string, string> = {
  display_name: mark("Name"), living_status: mark("Living or not"), bio_stale: mark("Life story needs another look"), answer: mark("Answer"), state: mark("Answered or not"), to_read: mark("Waiting to be read"), used: mark("Read by Claude"), region: mark("Where in the picture"), bio_md: mark("Life story"), sex: mark("Sex"), portrait_path: mark("Picture"), name: mark("Name"), country: mark("Country"), historical_jurisdiction: mark("Name at the time"), title: mark("Title"), date_text: mark("Date"),
  place_id: mark("Place"), transcript: mark("Text"), translation: mark("Translation"), review_status: mark("Is it our family?"), review_note: mark("Note"), story_title: mark("Story title"), story: mark("Story"), citation: mark("Where it’s from"), source_url: mark("Link"),
  object_path: mark("Picture"), statement: mark("Finding"), grade: mark("How sure"), rationale: mark("Why"), quote: mark("Quote"), as_written: mark("Name"), given: mark("First name"), surname: mark("Last name"), kind: mark("Kind"), role: mark("Role"),
  why_moved: mark("Why they moved"), world_then: mark("The world then"), question: mark("Question"), outcome: mark("Outcome"), next_step: mark("Next step"), page: mark("Page"),
};
const WORDS: Record<string, string> = { accepted: mark("Ours"), rejected: mark("Not ours"), lead: mark("Not decided"), living: mark("Living"), deceased: mark("Has died"), unknown: mark("Not known"), kept: mark("Keeping what the record says"), taken: mark("Using the family’s answer"), done: mark("The owner"), same: mark("The same person"), different: mark("Two different people"), answered: mark("Answered"), true: mark("Yes"), false: mark("No") };
/** These only tie other records together, so they’re counted instead of listed when they come with others. */
const TIES = ["event_people", "document_people", "claim_evidence"];
const REFS: Record<string, string> = { person_id: "people", person_a: "people", person_b: "people", parent_id: "people", child_id: "people", close_to_id: "people", other_id: "people", document_id: "documents", place_id: "places", event_id: "events", claim_id: "claims" };
const LONG = 700;

export async function loadSave(db: SupabaseClient, t: T, me: string, id: number): Promise<{ save: Save; changes: Change[]; more: number; ties: number; said: Said[] } | null> {
  const [set, list, names] = await Promise.all([
    db.from("change_sets").select(SET).eq("id", id).maybeSingle(),
    db.from("changes").select("id,action,table_name,before,after", { count: "exact" }).eq("set_id", id).order("id").limit(60),
    makers(db),
  ]);
  if (set.error ?? list.error) throw new Error((set.error ?? list.error)!.message);
  if (!set.data) return null;
  const row = set.data as SetRow;
  const rows = list.data as { id: number; action: "add" | "edit" | "remove"; table_name: string; before: Row | null; after: Row | null }[];

  // Records point at each other by id, so look up what those are called. Something taken away again is still named in its own change.
  const wanted = new Map<string, Set<string>>(), called = new Map<string, string>();
  for (const c of rows) for (const r of [c.before, c.after]) if (r) {
    const title = r[KINDS[c.table_name]?.[1] ?? ""];
    if (typeof r.id === "string" && typeof title === "string") called.set(r.id, title);
    for (const [col, table] of Object.entries(REFS)) if (typeof r[col] === "string") wanted.set(table, (wanted.get(table) ?? new Set()).add(r[col] as string));
  }
  await Promise.all([...wanted].map(async ([table, ids]) => {
    const title = KINDS[table][1], { data } = await db.from(table).select(`id,${title}`).in("id", [...ids]);
    for (const r of (data ?? []) as unknown as Row[]) called.set(r.id as string, String(r[title]));
  }));

  const show = (col: string, v: unknown) => {
    if (v === null || v === undefined || v === "") return null;
    if (col === "region") return t("A spot on the page");
    if (col === "portrait_path") return faceOf(String(v));
    if (col === "object_path") return `/picture?page=${encodeURIComponent(String(v))}`;
    const text = REFS[col] ? called.get(String(v)) ?? t("Something since removed") : ["review_status", "living_status", "bio_stale", "answer", "state", "to_read", "used"].includes(col) ? t(WORDS[String(v)] ?? String(v)) : String(v);
    return text.length > LONG ? `${text.slice(0, LONG)}…` : text;
  };
  const name = (table: string, r: Row) => {
    const [, title] = KINDS[table] ?? [table, ""];
    if (table === "document_files") return t("page {n} of “{title}”", { n: String(r.page), title: called.get(String(r.document_id)) ?? t("a document") });
    if (table === "events") return `${r.kind}${r.date_text ? `, ${r.date_text}` : ""}${r.place_id ? `, ${called.get(String(r.place_id)) ?? t("a place since removed")}` : ""}`;
    if (title && typeof r[title] === "string") return `“${show(title, r[title])}”`;
    return Object.keys(REFS).filter((col) => typeof r[col] === "string" && col !== "claim_id").map((col) => called.get(r[col] as string) ?? t("something since removed")).join(", ");
  };
  const others = rows.filter((c) => c.action === "edit" || !TIES.includes(c.table_name)), listed = others.length ? others : rows;
  /** What was done, the way someone would say it. The words before and after are in the details. */
  const say = (c: (typeof rows)[number]): string[] => {
    const r = (c.after ?? c.before)!, kind = t(KINDS[c.table_name]?.[0] ?? mark("record")), of = name(c.table_name, r);
    if (c.action === "add" && c.table_name === "document_files") return [t("Added {name}", { name: of })];
    if (c.action !== "edit") return [t(c.action === "add" ? "Added {kind}: {name}" : "Took away {kind}: {name}", { kind, name: of })];
    const out: string[] = [], left = new Set(Object.keys(LABELS).filter((col) => JSON.stringify(c.before![col]) !== JSON.stringify(c.after![col])));
    const took = (col: string, if_: boolean, text: string) => { if (left.has(col) && if_) { left.delete(col); out.push(text); } };
    if (c.table_name === "helper_questions") {
      took("state", r.state === "unknown", t("Stopped asking {name}", { name: of }));
      took("state", r.state === "answered", t("Answered {name}", { name: of }));
      took("used", r.used === true, t("Used the answer to {name}", { name: of }));
      if (r.state === "answered") left.delete("answer");
    } else if (c.table_name === "documents") {
      took("translation", !c.before!.translation, t("Added the English of {name}", { name: of }));
      took("story", !c.before!.story, t("Wrote a story for {name}", { name: of }));
      if (!c.before!.story) left.delete("story_title");
      took("to_read", r.to_read === false, t("Read {name}", { name: of }));
      took("to_read", r.to_read === true, t("Put {name} in line to be read", { name: of }));
    } else if (c.table_name === "people") {
      took("bio_md", true, t("Updated the life story of {name}", { name: String(r.display_name) }));
      took("portrait_path", true, t("Chose a picture for {name}", { name: String(r.display_name) }));
      left.delete("bio_stale");
    }
    if (left.size) out.push(t("Changed the {parts} of {name}", { parts: [...new Set([...left].map((col) => t(LABELS[col]).toLowerCase()))].join(", "), name: of }));
    return out.length ? out : [t("Changed {kind}: {name}", { kind, name: of })];
  };
  const counted = new Map<string, number>();
  for (const text of listed.flatMap(say)) counted.set(text, (counted.get(text) ?? 0) + 1);
  return {
    said: [...counted].map(([text, times]) => ({ text, times })),
    save: toSave(t, row, me, names), ties: rows.length - listed.length, more: (list.count ?? rows.length) - rows.length,
    changes: listed.map((c) => {
      const r = (c.after ?? c.before)!, kind = KINDS[c.table_name]?.[0] ?? mark("record");
      if (c.action !== "edit") return { id: c.id, what: t(c.action === "add" ? "Added {kind}: {name}" : "Took away {kind}: {name}", { kind: t(kind), name: name(c.table_name, r) }), lines: [] };
      const changed = Object.keys(LABELS).filter((col) => JSON.stringify(c.before![col]) !== JSON.stringify(c.after![col]));
      return { id: c.id, what: t("Changed {kind}: {name}", { kind: t(kind), name: name(c.table_name, r) }), lines: changed.map((col) => ({ label: t(LABELS[col]), before: show(col, c.before![col]), after: show(col, c.after![col]), face: col === "portrait_path" || col === "object_path" })) };
    }),
  };
}
