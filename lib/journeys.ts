import { bornSurname } from "./family.ts"; // with its ending, because lib/research.mjs also runs this outside the app
import type { Grade, Link, Partnership, Person } from "./types";

export type Place = { id: string; name: string; country: string | null; lat: number; lng: number; precision: "town" | "county" | "region" | "country" };
type MapEvent = { id: string; kind: string; date_text: string | null; date_from: string | null; place: Place | null; claim: { grade: Grade } | null; why_moved: string | null; world_then: string | null };
export type MapPerson = Pick<Person, "id" | "display_name" | "living_status" | "person_names"> & { event_people: { event: MapEvent | null }[] };
type MapLink = Pick<Link, "parent_id" | "child_id"> & { claim: { grade: Grade } | null };
type Couple = Pick<Partnership, "person_a" | "person_b">;

/** One person known to be somewhere. `when` is a year for ordering; `date` is what the record says. */
export type Stay = { person: string; name: string; family: string; place: Place; what: string; when: number; date: string | null; unsure: boolean; burial: boolean; why: string | null; world: string | null; /** The event that says so. */ event: string };
/** `foundLater`: the crossing is dated, but `to` is only where they next turn up. `handedDown`: the step is from one generation's last known home to the next one's first. */
export type Move = { key: string; people: { id: string; name: string }[]; families: string[]; from: Place; to: Place; when: number; date: string | null; what: string; foundLater: string | null; unsure: boolean; handedDown: boolean; why: string | null; world: string | null; /** Where its story goes. */ event: string };
/** One page of the story: everyone who went to the same place at about the same time. */
export type Step = Omit<Move, "handedDown"> & { moves: Move[] };
/** `joined`: a husband's or wife's family, and the family at home that takes it in. It keeps its own name too. */
export type Journeys = { stays: Stay[]; moves: Move[]; families: string[]; joined: Record<string, string>; ends: Record<string, number>; homes: Place[]; first: number; today: number };

const UNSURE = new Set<Grade>(["possible", "unresolved"]);
/** Being somewhere for a visit doesn't mean living there. */
const VISIT = /\b(vacation|visit|visiting|visited|holiday|trip)\b/i;
const ORIGIN = /^from\b/i;
const CROSSING = /^came to\b/i;
const SLACK = { town: 40, county: 40, region: 150, country: 300 };
const EXACT = { town: 0, county: 1, region: 2, country: 3 };

export function kmBetween(a: Place, b: Place) {
  const r = Math.PI / 180, h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
const inside = (a: Place, b: Place) => a.name.endsWith(`, ${b.name}`) || (b.precision === "country" && (a.country === b.name || a.country === b.country && b.name === b.country));
/** Near enough, or one within the other, so that going between them isn't a move. */
const same = (a: Place, b: Place) => a.id === b.id || inside(a, b) || inside(b, a) || kmBetween(a, b) < Math.max(SLACK[a.precision], SLACK[b.precision]);

/**
 * Works out who was where, and the moves between, from dated events and from where people's children were born.
 * `today` comes after every dated year: it holds what we know happened, but not when.
 */
export function findJourneys(people: MapPerson[], allLinks: MapLink[], couples: Couple[], rootId: string, thisYear: number): Journeys {
  const today = thisYear + 1;
  const byId = new Map(people.map((p) => [p.id, p]));
  const links = allLinks.filter((l) => l.claim?.grade !== "disproven" && byId.has(l.parent_id) && byId.has(l.child_id));
  const parents = (id: string) => links.filter((l) => l.child_id === id).map((l) => l.parent_id);
  const children = (id: string) => links.filter((l) => l.parent_id === id).map((l) => l.child_id);

  // A family is a surname shared by two or more people in the direct line. Everyone else joins their closest relative's.
  // A husband's or wife's forebears are a line of their own. Choosing the family at home shows them as well, through `joined`.
  const pair = [rootId, ...couples.flatMap((c) => (c.person_a === rootId ? [c.person_b] : c.person_b === rootId ? [c.person_a] : [])).filter((id) => byId.has(id))];
  const line = new Set(pair);
  for (const id of line) parents(id).forEach((p) => line.add(p));
  const count = new Map<string, number>();
  for (const id of line) { const p = byId.get(id); if (p) count.set(bornSurname(p), (count.get(bornSurname(p)) ?? 0) + 1); }
  const names = new Set([...count].filter(([, n]) => n > 1).map(([name]) => name));
  const own = (p: MapPerson) => (names.has(bornSurname(p)) ? bornSurname(p) : p.person_names.some((n) => n.kind === "birth") ? undefined : p.display_name.split(" ").find((w) => names.has(w)));
  const familyOf = (id: string) => {
    const queue = new Set([id]);
    for (const who of queue) {
      const found = own(byId.get(who)!);
      if (found) return found;
      const partners = couples.flatMap((c) => (c.person_a === who ? [c.person_b] : c.person_b === who ? [c.person_a] : []));
      [...children(who), ...partners.filter((p) => byId.has(p)), ...parents(who)].forEach((x) => queue.add(x));
    }
    return "Others"; // not words: never shown
  };

  const home = familyOf(rootId), joined = Object.fromEntries(pair.slice(1).map(familyOf).filter((f) => f !== home).map((f) => [f, home]));

  const year = (e: MapEvent) => (e.date_from ? Number(e.date_from.slice(0, 4)) + (Number(e.date_from.slice(5, 7)) - 1) / 12 : null);
  const eventsOf = (id: string) => byId.get(id)!.event_people.flatMap(({ event: e }) => (e && e.claim?.grade !== "disproven" ? [e] : []));
  const ends: Record<string, number> = {};
  const chains = new Map<string, Stay[]>();
  const stays: Stay[] = [];
  for (const p of people) {
    const died = eventsOf(p.id).find((e) => e.kind === "death"), end = died ? year(died) : null;
    if (end) ends[p.id] = end;
    const base = { person: p.id, name: p.display_name, family: familyOf(p.id) };
    const list = [
      ...eventsOf(p.id).map((e) => ({ e, what: e.kind })),
      ...children(p.id).flatMap((c) => eventsOf(c).filter((e) => e.kind === "birth").map((e) => ({ e, what: `${byId.get(c)!.display_name} was born` }))),
    ].flatMap(({ e, what }) => (e.place && !VISIT.test(e.kind) ? [{ ...base, place: e.place, what, year: year(e), born: what === "birth" || ORIGIN.test(e.kind), date: e.date_text, unsure: UNSURE.has(e.claim?.grade ?? "unresolved"), burial: e.kind === "burial", why: e.why_moved, world: e.world_then, event: e.id, canChain: e.kind !== "burial" && (e.date_from !== null || e.kind === "birth") }] : []));
    const earliest = Math.min(...list.flatMap((s) => s.year ?? []));
    // With no date, a birth still comes before everything else in that life. Anything else could be any time.
    const placed = list.map(({ year: y, born, canChain, ...s }) => ({ canChain, stay: { ...s, when: y ?? (born && Number.isFinite(earliest) ? earliest - 1 : today) } as Stay })).sort((a, b) => a.stay.when - b.stay.when);
    stays.push(...placed.map((s) => s.stay));
    // With no dates at all, "from here" and then one other place is still a move. More places than that could be in any order.
    const from = placed.filter((s) => ORIGIN.test(s.stay.what)), later = placed.filter((s) => !ORIGIN.test(s.stay.what) && !s.stay.burial);
    const undated = from.length === 1 && !placed.some((s) => s.canChain) && later.every((s) => same(s.stay.place, later[0].stay.place));
    chains.set(p.id, (undated ? [...from, ...later] : placed.filter((s) => s.canChain || ORIGIN.test(s.stay.what))).map((s) => s.stay));
  }

  const moves = new Map<string, Move>();
  const add = (from: Stay, to: Stay, handedDown: boolean) => {
    // "Came to America in 1883" says when an ocean was crossed, even if we don't know where they landed.
    const crossing = from.place.country !== to.place.country && !handedDown ? eventsOf(to.person).find((e) => { const y = year(e); return !e.place && CROSSING.test(e.kind) && (y === null ? to.when === today : y >= Math.floor(from.when) && y <= to.when); }) : undefined;
    const when = (crossing && year(crossing)) ?? to.when;
    const key = `${from.place.id}>${to.place.id}@${Math.floor(when)}`;
    const m = moves.get(key) ?? { key, people: [], families: [], from: from.place, to: to.place, when, date: crossing ? crossing.date_text : to.when < today ? `by ${Math.floor(to.when)}` : null, what: to.what, foundLater: crossing && to.when - when >= 1 ? to.date : null, unsure: true, handedDown, why: null, world: null, event: crossing?.id ?? to.event };
    if (!m.people.some((p) => p.id === to.person)) m.people.push({ id: to.person, name: to.name });
    if (!m.families.includes(from.family)) m.families.push(from.family);
    m.why ??= crossing?.why_moved ?? to.why;
    m.world ??= crossing?.world_then ?? to.world;
    m.unsure &&= to.unsure || from.unsure;
    moves.set(key, m);
  };
  /** Where the nearest forebears with a known place last were, looking further back only where a parent has none. */
  const before = (id: string, when: number, seen: Set<string>): Stay[] => parents(id).filter((p) => !seen.has(p)).flatMap((p) => {
    const last = chains.get(p)!.filter((s) => s.when <= when && s.what !== "death").at(-1);
    return last ? [last] : before(p, when, new Set(seen).add(p));
  });
  for (const [id, chain] of chains) {
    let at = chain[0];
    if (!at) continue;
    for (const s of before(id, at.when, new Set([id]))) if (!same(s.place, at.place)) add(s, at, true);
    for (const next of chain.slice(1)) {
      if (!same(at.place, next.place)) { add(at, next, false); at = next; }
      else if (EXACT[next.place.precision] <= EXACT[at.place.precision]) at = next;
    }
  }
  const sorted = [...moves.values()].sort((a, b) => a.when - b.when);
  const dated = stays.map((s) => s.when).filter((w) => w < today);
  return {
    stays, moves: sorted, families: [...names].filter((n) => stays.some((s) => s.family === n)).sort(), joined, ends,
    homes: pair.flatMap((id) => chains.get(id)?.[0]?.place ?? []), first: dated.length ? Math.floor(Math.min(...dated)) : thisYear, today,
  };
}

/** Gathers moves into the pages of a story. A household often shows up in several moves, a year or two apart. */
export function stepsOf(moves: Move[]): Step[] {
  const steps: Step[] = [];
  for (const m of moves) {
    const s = steps.find((x) => same(x.to, m.to) && (m.when === x.when || (m.when - x.when <= 3 && x.from.country === m.from.country && m.families.some((f) => x.families.includes(f)))));
    if (!s) { steps.push({ ...m, people: [...m.people], families: [...m.families], moves: [m] }); continue; }
    s.moves.push(m);
    s.people.push(...m.people.filter((p) => !s.people.some((q) => q.id === p.id)));
    s.families.push(...m.families.filter((f) => !s.families.includes(f)));
    s.why ??= m.why; s.world ??= m.world; s.unsure &&= m.unsure; s.foundLater ??= m.foundLater;
  }
  return steps;
}
