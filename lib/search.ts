/** Letters that don't come apart into a plain letter and an accent, so typing “soren” finds Søren. */
const LETTERS: Record<string, string> = { ø: "o", æ: "ae", œ: "oe", ß: "ss", đ: "d", ð: "d", þ: "th", ł: "l", ı: "i" };
export const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[øæœßđðþłı]/g, (c) => LETTERS[c]);
const wordsOf = (s: string) => plain(s).replace(/['’]/g, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** How many letters to change, add or drop to get from `a` to the start of `b`, so half a word counts too. */
function slips(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + Number(a[i - 1] !== b[j - 1]));
    row = next;
  }
  return Math.min(...row);
}
const allowed = (word: string) => (word.length < 4 || /\d/.test(word) ? 0 : word.length < 7 ? 1 : 2);

/** Whether every typed word fits this name: 3 when each starts a word in it, 2 when each is somewhere in it, 1 when only the spelling is off, 0 for no. */
function fits(typed: string[], name: string) {
  const words = wordsOf(name), whole = words.join(" ");
  if (typed.every((w) => words.some((x) => x.startsWith(w)))) return 3;
  if (typed.every((w) => whole.includes(w))) return 2;
  return typed.every((w) => words.some((x) => x[0] === w[0] && slips(w, x) <= allowed(w))) ? 1 : 0;
}

export type Found<P> = { person: P; /** The other name that matched, when the one shown doesn't. */ as: string | null };
/** Finds people by any part of any of their names. Near spellings only show when nothing matches as typed. With nothing typed, it's everyone, A to Z. */
export function findPeople<P extends { display_name: string; person_names: { as_written: string | null }[] }>(people: P[], text: string): Found<P>[] {
  const typed = wordsOf(text), byName = (a: { person: P }, b: { person: P }) => a.person.display_name.localeCompare(b.person.display_name);
  if (!typed.length) return people.map((person) => ({ person, as: null })).sort(byName);
  const all = people.flatMap((person) => {
    const own = fits(typed, person.display_name);
    let best = { score: own, as: null as string | null };
    for (const { as_written: name } of person.person_names) { const score = name ? fits(typed, name) : 0; if (score > best.score) best = { score, as: name }; }
    return best.score ? [{ person, ...best }] : [];
  });
  const exact = all.filter((f) => f.score > 1);
  return (exact.length ? exact : all).sort((a, b) => b.score - a.score || Number(!!a.as) - Number(!!b.as) || byName(a, b)).map(({ person, as }) => ({ person, as }));
}

/** The items whose words fit what was typed, in the order given. Only the closest kind of match shows, so a slip of the finger finds something but an exact word isn't lost among near ones. */
export function search<D>(items: D[], text: string, wordsIn: (item: D) => (string | null | undefined)[]): D[] {
  const typed = wordsOf(text);
  if (!typed.length) return items;
  const all = items.map((item) => ({ item, score: fits(typed, wordsIn(item).filter(Boolean).join(" ")) })), best = Math.max(0, ...all.map((x) => x.score));
  return best ? all.filter((x) => x.score === best).map((x) => x.item) : [];
}
