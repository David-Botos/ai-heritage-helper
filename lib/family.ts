import type { T } from "./i18n";
import type { Claim, Link, Partnership, Person, Tie, TreePerson } from "./types";

export type Relative = { id: string; name: string; portrait: string | null; /** “1880 to 1950”. Only on a full profile. */ years?: string | null; note?: string; /** Of a husband, wife or partner: “Married 1960, divorced 1975”. */ state?: string; couple?: Couple; claim: Claim | null };

const lastWord = (s?: string | null) => s?.trim().split(/\s+/).at(-1);
/** The surname someone was born with, when we know it. */
export const bornSurname = (p: Pick<TreePerson, "person_names" | "display_name">) => lastWord(p.person_names.find((n) => n.kind === "birth" && n.surname)?.surname) ?? lastWord(p.display_name)!;

/** Where the tree and the map start: the member's own card (the owner's, if they aren't linked to one), or else a living person with parents but no children. */
export function homeOf(people: Pick<Person, "id" | "living_status">[], links: Pick<Link, "parent_id" | "child_id">[], personId: string | null) {
  if (people.some((p) => p.id === personId)) return personId!;
  return (people.find((p) => p.living_status === "living" && links.some((l) => l.child_id === p.id) && !links.some((l) => l.parent_id === p.id)) ?? people[0]).id;
}

export type Couple = { kind: string; /** One of them has died. */ ended: boolean; gone: string[]; split: string | null };
export const isDivorced = (p: Pick<Partnership, "kind" | "split">) => p.kind === "divorced" || !!p.split;
const yearOf = (text?: string | null) => text?.match(/(about )?\d{4}/)?.[0];
/** What one couple is to each other now, as seen from `id`, in a few words. */
function stateOf(p: Partnership, id: string, t: T) {
  const wed = yearOf(p.wed?.text), split = yearOf(p.split?.text), gone = p.gone ?? [], left = gone.find((g) => g.id !== id), me = gone.find((g) => g.id === id), y = (year: string) => ({ year: t.date(year) });
  if (p.kind === "partner") return t("Not married");
  if (p.kind === "parents") return t("Had children together");
  const start = wed ? t("Married {year}", y(wed)) : null;
  const end = isDivorced(p) ? (split ? t("Divorced {year}", y(split)) : t("Divorced"))
    : left && (!me || (left.from && me.from && left.from < me.from)) ? (yearOf(left.text) ? t("Widowed {year}", y(yearOf(left.text)!)) : t("Widowed")) : null;
  return [start, end && start ? end.charAt(0).toLowerCase() + end.slice(1) : end].filter(Boolean).join(", ") || t("Married");
}

/** Close family of one person. Siblings are worked out from shared parents. */
export function familyOf(id: string, people: (Pick<Person, "id" | "display_name" | "portrait"> & { life?: TreePerson["event_people"] })[], links: Link[], partnerships: Partnership[], ties: Tie[], t: T) {
  const years = (who: string) => { const life = people.find((p) => p.id === who)?.life; return life && lifespan({ event_people: life }, t); };
  const name = (who: string) => people.find((p) => p.id === who)?.display_name ?? t("Unknown");
  const face = (who: string) => people.find((p) => p.id === who)?.portrait ?? null;
  const live = links.filter((l) => l.claim?.grade !== "disproven");
  const parents: Relative[] = live.filter((l) => l.child_id === id).map((l) => ({ id: l.parent_id, name: name(l.parent_id), portrait: face(l.parent_id), years: years(l.parent_id), claim: l.claim }));
  const children: Relative[] = live.filter((l) => l.parent_id === id).map((l) => ({ id: l.child_id, name: name(l.child_id), portrait: face(l.child_id), years: years(l.child_id), claim: l.claim }));
  const partners: Relative[] = partnerships.filter((p) => (p.person_a === id || p.person_b === id) && p.claim?.grade !== "disproven")
    .map((p) => { const other = p.person_a === id ? p.person_b : p.person_a; return { id: other, name: name(other), portrait: face(other), years: years(other), state: stateOf(p, id, t), couple: { kind: p.kind, ended: !!p.gone?.length, gone: (p.gone ?? []).map((g) => g.id), split: p.split?.text ?? null }, claim: p.claim }; });
  const siblings: Relative[] = people.filter((p) => p.id !== id).flatMap((p) => {
    const via = live.filter((l) => l.child_id === p.id && parents.some((x) => x.id === l.parent_id));
    return via.length ? [{ id: p.id, name: p.display_name, portrait: p.portrait, years: years(p.id), note: via.length > 1 ? t("Shares {one} and {two}", { one: name(via[0].parent_id), two: name(via[1].parent_id) }) : t("Shares {one}", { one: name(via[0].parent_id) }), claim: via[0].claim }] : [];
  });
  const close: Relative[] = ties.filter((t) => (t.person_id === id || t.close_to_id === id) && t.claim?.grade !== "disproven")
    .map((t) => { const other = t.person_id === id ? t.close_to_id : t.person_id; return { id: other, name: name(other), portrait: face(other), years: years(other), note: t.claim?.statement, claim: t.claim }; });
  return { parents, partners, siblings, children, close };
}

export const eventsOf = <E extends { date_from: string | null }>(person: { event_people: { event: E | null }[] }) => person.event_people.flatMap((e) => (e.event ? [e.event] : [])).sort((a, b) => (a.date_from ?? "9999").localeCompare(b.date_from ?? "9999"));

export function lifespan(person: Pick<TreePerson, "event_people">, t: T) {
  const year = (kind: string) => { const e = eventsOf(person).find((x) => x.kind === kind); return e?.date_text?.match(/(about )?\d{4}/)?.[0]; };
  const born = year("birth"), died = year("death");
  if (born && died) return t.date(`${born} to ${died}`);
  return born ? t("Born {year}", { year: t.date(born) }) : died ? t("Died {year}", { year: t.date(died) }) : null;
}
