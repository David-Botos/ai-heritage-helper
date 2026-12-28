import { mark, type T } from "./i18n";

/**
 * What to talk about. `ask` opens the subject and lets them tell it their way; `listen` is what helps find more relatives, because it’s what records are filed under.
 * The order is easy to hard. From “Interviewing Living Relatives” in the genealogy skill.
 */
export const TOPICS = [
  { id: "home", name: mark("Childhood home"), ask: mark("What was it like at home when you were little?"), why: mark("Shows who lived together, and where to look for them."),
    listen: [mark("Which town or village was it?"), mark("Who else lived there, and how were they related?"), mark("Roughly which years?")] },
  { id: "food", name: mark("Food and holidays"), ask: mark("What did the family do on the big holidays? Who cooked, and what?"), why: mark("The people who came every year are usually close relatives."),
    listen: [mark("Who came to the house?"), mark("Are they from the mother’s side or the father’s side?"), mark("Whose recipe was it?")] },
  { id: "grandparents", name: mark("Grandparents"), ask: mark("What do you remember about your grandparents, or what were you told about them?"), why: mark("Each full name can open a whole new branch."),
    listen: [mark("What were their full names, and any other names they used?"), mark("Where did they come from?"), mark("What did they do for a living?"), mark("Roughly when did they die, and where are they buried?")] },
  { id: "relatives", name: mark("Aunts, uncles and cousins"), ask: mark("Which aunt, uncle or cousin do you remember best? What were they like?"), why: mark("Puts people in the right place in the tree."),
    listen: [mark("Whose brother or sister were they?"), mark("Were they older or younger?"), mark("Who did they marry, and what were their children called?")] },
  { id: "weddings", name: mark("Weddings and funerals"), ask: mark("Tell me about a family wedding you remember. Who was there?"), why: mark("Everyone comes together, so many relatives turn up at once."),
    listen: [mark("Who got married, and roughly when?"), mark("Where was it?"), mark("Who came from far away?")] },
  { id: "moves", name: mark("Moving to another place"), ask: mark("Was there a time when the family moved to another town or country? What happened?"), why: mark("Tells us which town’s records to look in, and for which years."),
    listen: [mark("From where, and to where?"), mark("Who went, and who stayed behind?"), mark("What happened just before or after?")] },
  { id: "work", name: mark("Work, shop and school"), ask: mark("What work did the family do? Was there a shop or a business?"), why: mark("Schools, shops and employers keep lists of names."),
    listen: [mark("What was it called, and in which town?"), mark("Who started it, and who helped?"), mark("Who took over afterwards?")] },
  { id: "names", name: mark("Names"), ask: mark("Is there a story behind the names in our family?"), why: mark("Old records use the old names."),
    listen: [mark("Did anyone use another name before, such as a Chinese name?"), mark("How is it written? A photo of the characters is best."), mark("Were nicknames used? What was the full name?")] },
  { id: "graves", name: mark("Family graves"), ask: mark("Where does the family go to visit the graves? What do you do there?"), why: mark("A gravestone can give names, dates and parents."),
    listen: [mark("Which cemetery, and in which town?"), mark("Whose graves are they?"), mark("Does anyone have a photo of the stones?")] },
  { id: "photos", name: mark("Old photos and papers"), ask: mark("Pick up an old photo. Who’s in it, and what was happening that day?"), why: mark("Puts names to faces while someone still knows them."),
    listen: [mark("Who’s in it, from left to right?"), mark("Is anything written on the back?"), mark("Who keeps the family’s old letters, certificates and albums?")] },
] as const;

/** What a recording made in the app is called, unless it answers one of the questions above. */
export const RECORDING = mark("Recording");
/** A file’s name for showing: in the reader’s language if the app named it. */
export function fileName(t: T, name: string) {
  const bare = name.replace(/\.\w{1,5}$/, "");
  return bare === RECORDING ? t(RECORDING) : TOPICS.some((x) => x.ask === bare) ? t(bare) : name;
}

type Light = { id: string; name: string; parents: string[]; born: boolean };
/** The nearest things we don’t know about someone’s own line, furthest back first: those are the ones that get lost. */
export function unknownAbout(t: T, id: string, people: Light[], most = 5): string[] {
  const by = new Map(people.map((p) => [p.id, p])), seen = new Set<string>(), found: string[] = [];
  let line = [id];
  for (let back = 0; back < 4 && line.length; back++) {
    const next: string[] = [], here: string[] = [];
    for (const p of line.flatMap((x) => by.get(x) ?? [])) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      if (!p.parents.length) here.push(t("Who were {name}’s parents?", { name: p.name }));
      else if (p.parents.length === 1) here.push(t("Who was {name}’s other parent?", { name: p.name }));
      if (!p.born) here.push(t("When and where was {name} born?", { name: p.name }));
      next.push(...p.parents);
    }
    found.unshift(...here);
    line = next;
  }
  return found.slice(0, most);
}
