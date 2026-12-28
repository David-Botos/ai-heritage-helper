import { hierarchy, tree } from "d3-hierarchy";
import { bornSurname, isDivorced } from "./family";
import type { Grade, Link, Partnership, TreePerson } from "./types";

export const CARD = { w: 138, h: 104, gapX: 14, gapY: 88, gapPair: 28 };
type Side = "left" | "right";
type Slot = { key: string; person: TreePerson | null; ask?: string; grade?: Grade; parents: Slot[]; siblingOf?: string; marriedTo?: string; divorced?: boolean; siblings: number; side: Side };
export type Node = { key: string; person: TreePerson | null; ask?: string; x: number; y: number; gen: number; siblings: number; side: Side; inLaw?: boolean };
export type Branch = { key: string; d: string; grade: Grade | "unknown"; gen: number; sibling?: boolean };
export type Layout = ReturnType<typeof layoutTree>;

/**
 * Root at the bottom beside the person they married, with both families' ancestors rising above.
 * Missing parents become open slots. Anyone's siblings show when that person's key is in `open`,
 * each with the person they married.
 */
export function layoutTree(people: TreePerson[], links: Link[], partnerships: Partnership[], rootId: string, open: ReadonlySet<string> = new Set()) {
  const byId = new Map(people.map((p) => [p.id, p]));
  const parentsOf = (id: string) => links.filter((l) => l.child_id === id && l.claim?.grade !== "disproven");
  const childrenOf = (a: string, b: string) => links.filter((l) => l.parent_id === a && l.claim?.grade !== "disproven" && links.some((o) => o.parent_id === b && o.child_id === l.child_id && o.claim?.grade !== "disproven")).map((l) => l.child_id);
  const siblingsOf = (id: string) => {
    const mine = new Set(parentsOf(id).map((l) => l.parent_id));
    return people.flatMap((p) => { const via = p.id === id ? undefined : parentsOf(p.id).find((l) => mine.has(l.parent_id)); return via ? [{ person: p, grade: via.claim?.grade }] : []; });
  };
  const bornOn = (id: string) => byId.get(id)?.event_people.find((e) => e.event?.kind === "birth")?.event?.date_from ?? "";
  /** Only one person can stand beside someone: whoever they're with now, or were with last. Anyone earlier is on the person's sheet. */
  const marriageOf = (id: string) => {
    const all = partnerships.filter((p) => (p.person_a === id || p.person_b === id) && p.kind !== "parents" && p.claim?.grade !== "disproven").flatMap((p) => {
      const spouse = byId.get(p.person_a === id ? p.person_b : p.person_a);
      if (!spouse) return [];
      // How late it was: the wedding, or else the last child they had together.
      const last = [p.wed?.from ?? "", ...childrenOf(id, spouse.id).map(bornOn)].sort().at(-1)!;
      return [{ spouse, grade: p.claim?.grade, divorced: isDivorced(p), over: Number(isDivorced(p)) * 2 + Number(!!p.gone?.some((g) => g.id === spouse.id)), last }];
    });
    return all.sort((a, b) => a.over - b.over || b.last.localeCompare(a.last))[0];
  };
  /** Someone's siblings in order, nearest first, each followed by their husband or wife. */
  const siblingSlots = (id: string, key: string, side: Side) => siblingsOf(id).flatMap((s): Slot[] => {
    const own = `${key}~${s.person.id}`, m = marriageOf(s.person.id), rest = { parents: [], siblings: 0, side };
    return [{ ...rest, key: own, person: s.person, grade: s.grade, siblingOf: key }, ...(m ? [{ ...rest, key: `${own}~${m.spouse.id}`, person: m.spouse, grade: m.grade, marriedTo: own, divorced: m.divorced }] : [])];
  });
  const build = (id: string, seen: Set<string>, key: string, side: Side, grade?: Grade): Slot => {
    const person = byId.get(id)!;
    const path = new Set(seen).add(id);
    const known = parentsOf(id).filter((l) => byId.has(l.parent_id) && !path.has(l.parent_id));
    const parents = known.map((l, i) => build(l.parent_id, path, `${key}/${l.parent_id}`, i ? "right" : "left", l.claim?.grade));
    if (parents.length < 2) {
      const first = person.display_name.split(" ")[0];
      parents.push({ key: `${key}/?`, person: null, ask: parents.length ? `${first}’s other parent` : `${first}’s parents`, parents: [], siblings: 0, side: "right" }); // not words: shown with t.phrase()
    }
    // Open siblings sit in the same row on the outer side, so the layout makes room for them.
    const row = parents.flatMap((p) => {
      if (!p.person || !open.has(p.key)) return [p];
      const sibs = siblingSlots(p.person.id, p.key, p.side);
      return p.side === "left" ? [...sibs.reverse(), p] : [p, ...sibs];
    });
    return { key, person, grade, parents: row, siblings: siblingsOf(id).length, side };
  };
  const marriage = marriageOf(rootId);
  const pair = [rootId, ...(marriage ? [marriage.spouse.id] : [])];
  const roots = pair.map((id, i) => build(id, new Set(), id, pair.length > 1 && !i ? "left" : "right"));
  // An unseen node below both of them lets one layout keep the two families apart.
  const base: Slot = { key: "", person: null, parents: roots, siblings: 0, side: "right" };
  const familyOfKey = (key: string) => key.slice(0, 36);
  const all = tree<Slot>().nodeSize([CARD.w + CARD.gapX, CARD.h + CARD.gapY]).separation((a, b) => (familyOfKey(a.data.key) === familyOfKey(b.data.key) ? 1 : 1.3))(hierarchy(base, (s) => s.parents));
  // However wide the families are, the couple stands together between them.
  const rootX = all.x;
  if (pair.length > 1) all.children!.forEach((n, i) => { n.x = rootX + ((i ? 1 : -1) * (CARD.w + CARD.gapPair)) / 2; });
  // Their parents stand close together above them, so both fit on a phone. Everyone older fans out from there, in the same order, so no lines cross.
  const row = all.descendants().filter((n) => n.depth === 2).sort((a, b) => a.x - b.x);
  row.forEach((n, i) => { n.x = i ? row[i - 1].x + (CARD.w + CARD.gapX) * (familyOfKey(row[i - 1].data.key) === familyOfKey(n.data.key) ? 1 : 1.1) : 0; });
  const line = row.filter((n) => !n.data.siblingOf && !n.data.marriedTo), off = rootX - (line[0]?.x + line[line.length - 1]?.x) / 2;
  row.forEach((n) => { n.x += off; });
  const at = new Map(all.descendants().map((n) => [n.data.key, n]));
  const nodes: Node[] = [];
  const branches: Branch[] = [];
  /** An arch to a brother or sister, meeting where their shared parents' branches join. */
  const arch = (key: string, gen: number, x: number, toX: number, y: number, grade?: Grade) => {
    const top = y - CARD.h / 2, lift = top - CARD.gapY * 0.7;
    branches.push({ key, gen, sibling: true, grade: grade ?? "unresolved", d: `M${x},${top} C${x},${lift} ${toX},${lift} ${toX},${top}` });
  };
  /** A short line between two people standing side by side. After a divorce it's broken in the middle. */
  const across = (from: number, to: number, y: number, divorced?: boolean) => {
    const third = (to - from) * 0.28;
    return divorced ? `M${from},${y} L${from + third},${y} M${to - third},${y} L${to},${y}` : `M${from},${y} L${to},${y}`;
  };
  const join = (key: string, gen: number, x: number, toX: number, y: number, grade?: Grade, divorced?: boolean) => {
    const half = (Math.sign(toX - x) * CARD.w) / 2;
    branches.push({ key, gen, sibling: true, grade: grade ?? "unresolved", d: across(x + half, toX - half, y, divorced) });
  };
  const up = (depth: number) => -(depth - 1) * (CARD.h + CARD.gapY);
  all.each((n) => {
    if (!n.parent) return;
    const { key, person, ask, siblings, side, siblingOf, marriedTo, divorced, grade } = n.data, gen = n.depth - 1, y = up(n.depth);
    nodes.push({ key, person, ask, x: n.x, y, gen, siblings, side, inLaw: !!marriedTo });
    if (marriedTo) join(key, gen, n.x, at.get(marriedTo)!.x, y, grade, divorced);
    else if (siblingOf) arch(key, gen, n.x, at.get(siblingOf)!.x, y, grade);
    else if (gen) {
      const y1 = up(n.parent.depth) - CARD.h / 2, y2 = y + CARD.h / 2, mid = (y1 + y2) / 2;
      branches.push({ key, gen, grade: person ? grade ?? "unresolved" : "unknown", d: `M${n.parent.x},${y1} C${n.parent.x},${mid} ${n.x},${mid} ${n.x},${y2}` });
    } else if (open.has(key)) {
      const step = (side === "left" ? -1 : 1) * (CARD.w + CARD.gapX);
      siblingSlots(person!.id, key, side).forEach((s, i) => {
        const x = n.x + (i + 1) * step;
        nodes.push({ key: s.key, person: s.person, x, y, gen, siblings: 0, side, inLaw: !!s.marriedTo });
        if (s.marriedTo) join(s.key, gen, x, x - step, y, s.grade, s.divorced);
        else arch(s.key, gen, x, n.x, y, s.grade);
      });
    }
  });
  if (pair.length > 1) branches.push({ key: "pair", gen: 0, sibling: marriage?.divorced, grade: marriage?.grade ?? "unresolved", d: across(rootX - CARD.gapPair / 2, rootX + CARD.gapPair / 2, 0, marriage?.divorced) });
  const xs = nodes.map((n) => n.x), ys = nodes.map((n) => n.y);
  const pad = 28;
  const minX = Math.min(...xs) - CARD.w / 2 - pad, minY = Math.min(...ys) - CARD.h / 2 - pad;
  return { nodes, branches, minX, minY, width: Math.max(...xs) + CARD.w / 2 + pad - minX, height: CARD.h / 2 + pad - minY, rootX, pair };
}

export type Family = { name: string; top: Node; box: { minX: number; maxX: number; minY: number; maxY: number } };
/** Two short words that still read when the tree is small: the everyday first name and the birth surname. */
export const shortName = (p: TreePerson) => [p.display_name.match(/“(.+?)”/)?.[1] ?? p.display_name.split(" ")[0], bornSurname(p)];

export function boxOf(nodes: Node[]): Family["box"] {
  const xs = nodes.map((n) => n.x), ys = nodes.map((n) => n.y);
  return { minX: Math.min(...xs) - CARD.w / 2, maxX: Math.max(...xs) + CARD.w / 2, minY: Math.min(...ys) - CARD.h / 2, maxY: Math.max(...ys) + CARD.h / 2 };
}
/** Surnames shared by two or more people in the direct line, left to right. Each box takes in their parents too. */
export function familiesIn({ nodes }: Layout): Family[] {
  const line = nodes.filter((n) => !n.key.includes("~"));
  const groups = new Map<string, Node[]>();
  for (const n of line) if (n.person) groups.set(bornSurname(n.person), [...(groups.get(bornSurname(n.person)) ?? []), n]);
  return [...groups].filter(([, own]) => own.length > 1).map(([name, own]) => ({
    name, top: own.reduce((a, b) => (b.gen > a.gen ? b : a)),
    box: boxOf(line.filter((n) => own.some((o) => n === o || (n.gen === o.gen + 1 && n.key.startsWith(`${o.key}/`))))),
  })).sort((a, b) => a.top.x - b.top.x);
}
