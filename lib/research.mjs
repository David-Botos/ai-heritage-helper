// Reads the tree for research. Used by tools/family.mjs with a key, and by a member's own Claude in lib/connector.ts.
import { looksIndonesian, makeT } from "./i18n.ts";
import { homeOf } from "./family.ts";
import { INDONESIAN } from "./indonesian.ts";
import { findJourneys, stepsOf } from "./journeys.ts";

const ids = (list, key) => [...new Set(list.map((x) => x[key]).filter(Boolean))];
const by = (list) => new Map(list.map((x) => [x.id, x]));
const UUID = /^[0-9a-f-]{36}$/;

/** A long list of ids is asked for in parts: it travels in the address, and an answer holds 1000 rows at most. */
export const inParts = (fetchRows) => async (table, where = {}, more = {}) => {
  const [key, all] = Object.entries(where).find(([, v]) => Array.isArray(v) && v.length > 100) ?? [];
  if (!key) return fetchRows(table, where, more);
  const parts = [];
  for (let i = 0; i < all.length; i += 100) parts.push(fetchRows(table, { ...where, [key]: all.slice(i, i + 100) }, more));
  return (await Promise.all(parts)).flat();
};

/** Do the dates to sort by agree with the date in words? */
function wrongDate({ date_text: words, date_from: from, date_to: to }) {
  if (from && to && from > to) return `date_from ${from} is after date_to ${to}.`;
  if (!words || !from || /\b(before|after|until|since)\b/i.test(words)) return null;
  // “1711/12” is either year.
  const years = [...words.matchAll(/\b(1\d{3}|20\d\d)(?:[/–-](\d\d)\b)?/g)].flatMap(([, y, z]) => (z ? [+y, +(y.slice(0, 2) + z)] : [+y])), first = +from.slice(0, 4), last = +(to ?? from).slice(0, 4);
  return years.length && !years.some((y) => y >= first && y <= last) ? `it says “${words}”, but is dated ${first === last ? first : `${first} to ${last}`}.` : null;
}

/**
 * What to look for in the record again, before it's put away.
 * @param {{ changes?: any[] }} body
 */
export function missing({ changes = [] }) {
  return changes.flatMap((c, i) => {
    const row = c.row ?? {}, say = (text) => `Change ${i + 1} (${c.add} ${row.name ?? row.kind ?? row.title ?? ""}): ${text}`, wrong = wrongDate(row);
    if (c.add === "places") return row.lat == null || row.lng == null || !row.precision ? [say("add lat, lng and precision, or it can't be on the map.")] : [];
    if (c.add === "events") return [
      ...(row.place_id ? [] : [say("no place. Does the record name one, even just a county or country?")]),
      ...(row.date_from ? [] : [say("no date_from. Does the record give a year, or an age to work one out from?")]),
      ...(wrong ? [say(wrong)] : []),
    ];
    if (c.add === "documents") return row.date_from ? (wrong ? [say(wrong)] : []) : [say("no date_from, so it can't be put in order.")];
    return [];
  });
}

/**
 * What doesn't fit with what's saved: a second birth or death, a death before the birth, a corrected date that no longer matches its words.
 * Editing by hand refuses these. Research may have a reason, so here they're only pointed out.
 * @param {{ changes?: any[] }} body
 * @param {(table: string, where: any, more?: any) => any} fetchRows
 */
async function doubts({ changes = [] }, fetchRows) {
  const get = inParts(fetchRows), rows = async (table, where, more) => (Object.values(where)[0].length ? get(table, where, more) : []);
  const edits = (table) => { const all = new Map(); for (const c of changes) if (c.edit === table && c.key?.id) all.set(c.key.id, { ...all.get(c.key.id), ...c.set }); return all; };
  const added = (table) => new Map(changes.flatMap((c, i) => (c.add === table ? [[c.as ? `$${c.as}` : `#${i}`, c.row ?? {}]] : [])));
  const out = [], changed = edits("events"), fresh = added("events"), grades = new Map([...added("claims"), ...edits("claims")]);
  for (const table of ["events", "documents"]) {
    const dated = new Map([...edits(table)].filter(([, set]) => ["date_text", "date_from", "date_to"].some((k) => k in set)));
    for (const was of await rows(table, { id: [...dated.keys()] }, { columns: ["id", table === "events" ? "kind" : "title", "date_text", "date_from", "date_to"] })) { const wrong = wrongDate({ ...was, ...dated.get(was.id) }); if (wrong) out.push(`${was.kind ?? was.title}: ${wrong}`); }
  }
  // Everyone whose birth or death this touches, and all the births and deaths they would then have.
  const subject = { role: "subject" }, joined = changes.flatMap((c) => (c.add === "event_people" && c.row?.role === "subject" ? [c.row] : []));
  const who = [...new Set([...joined, ...(await rows("event_people", { event_id: [...changed.keys()], ...subject }))].map((r) => r.person_id))], known = who.filter((id) => UUID.test(id));
  const links = [...(await rows("event_people", { person_id: known, ...subject })), ...joined];
  const events = new Map((await rows("events", { id: ids(links, "event_id").filter((id) => UUID.test(id)) })).map((e) => [e.id, { ...e, ...changed.get(e.id) }]));
  for (const [id, row] of fresh) events.set(id, { ...row, id });
  const claims = by(await rows("claims", { id: ids([...events.values()], "claim_id").filter((id) => UUID.test(id)) }, { columns: ["id", "grade"] })), people = by(await rows("people", { id: known }, { columns: ["id", "display_name"] }));
  for (const id of who) {
    const name = people.get(id)?.display_name ?? added("people").get(id)?.display_name ?? "Someone";
    const life = (kind) => [...new Set(links.filter((l) => l.person_id === id).map((l) => l.event_id))].flatMap((e) => events.get(e) ?? []).filter((e) => e.kind === kind && (grades.get(e.claim_id)?.grade ?? claims.get(e.claim_id)?.grade) !== "disproven");
    const isNew = (e) => joined.some((l) => l.person_id === id && l.event_id === e.id), births = life("birth"), deaths = life("death");
    for (const [kind, all] of [["birth", births], ["death", deaths]]) if (all.length > 1 && all.some(isNew)) out.push(`${name} would have ${all.length} ${kind}s: ${all.map((e) => e.date_text ?? "no date").join(", ")}. Correct the one that's saved, or add this as evidence for it, instead of adding another.`);
    if (births.some((b) => b.date_from && deaths.some((d) => d.date_from && (d.date_to ?? d.date_from) < b.date_from))) out.push(`${name} would have died before being born. Check the years, and that this is one person.`);
  }
  return out;
}

/** Everything worth another look before saving. The changes may still be right, so trouble with comparing them mustn't stop anyone. */
export async function lookAgain(body, fetchRows) {
  let more;
  try { more = await doubts(body, fetchRows); } catch { more = ["These couldn't be compared with what's saved. Read the person yourself before saving."]; }
  return [...missing(body), ...more];
}

/**
 * `rows(table, where, { columns, like, order })` fetches records, and `untranslated()` what has no Indonesian.
 * Each caller brings its own way of reaching the database.
 */
export function research({ rows: fetchRows, untranslated }) {
  const get = inParts(fetchRows), rows = async (table, where = {}, more = {}) => (Object.values(where).some((v) => Array.isArray(v) && !v.length) ? [] : get(table, where, more));
  async function claimsFor(claimIds) {
    const evidence = await rows("claim_evidence", { claim_id: claimIds });
    const docs = by(await rows("documents", { id: ids(evidence, "document_id") }, { columns: ["id", "title"] }));
    return new Map((await rows("claims", { id: claimIds })).map((c) => [c.id, { ...c, evidence: evidence.filter((e) => e.claim_id === c.id).map((e) => ({ document: docs.get(e.document_id)?.title, document_id: e.document_id, stance: e.stance, directness: e.directness, quote: e.quote })) }]));
  }
  async function onePerson(who) {
    const found = UUID.test(who) ? await rows("people", { id: who }) : await rows("people", {}, { like: { display_name: `%${who}%` } });
    if (found.length !== 1) throw new Error(found.length ? `Which one?\n${found.map((p) => `${p.id}  ${p.display_name}`).join("\n")}` : "Nobody by that name.");
    return found[0];
  }

  /** What the app shows in English that has no Indonesian yet. Sentences it can put together by itself are left out. */
  const inEnglishOnly = async () => { const t = makeT("id", INDONESIAN); return (await untranslated()).filter((x) => t.phrase(x.text) === x.text); };
  /** What family wrote in Indonesian that nobody has put into English yet. */
  const inIndonesianOnly = async (english) => (await rows("documents", {}, { columns: ["id", "title", "kind", "transcript", "translation", "told_in_app", "memory_by", "to_read"], order: "date_from" }))
    .flatMap((d) => [
      ...(looksIndonesian(d.transcript) && !d.translation ? [{ document_id: d.id, title: d.title, ...(d.memory_by ? { memory_by: d.memory_by } : d.told_in_app ? { told_in_app: true } : {}), save_as: "translation", text: d.transcript }] : []),
      // A name such as a restaurant’s can look Indonesian. Once its translation is saved, the title counts as English.
      ...(looksIndonesian(d.title) && english.some((x) => x.text === d.title) ? [{ document_id: d.id, save_as: "title", text: d.title }] : []),
    ]);

  return {
    pulls: async () => (await rows("research_log", {}, { order: "searched_at" })).filter((r) => /^GO AND GET/.test(r.next_step ?? "")).map(({ question, next_step }) => ({ question, get: next_step })),
    todo: async () => (await rows("research_log", {}, { order: "searched_at" })).filter((r) => r.next_step).map(({ question, outcome, next_step }) => ({ question, outcome, next_step })),
    async queue() {
      const docs = await rows("documents", { to_read: true }, { order: "date_from" }), asked = await rows("helper_questions", {}, { order: "created_at" });
      const waiting = ids(docs, "id"), links = await rows("document_people", { document_id: waiting }), files = await rows("document_files", { document_id: waiting }, { order: "page" });
      const people = by(await rows("people", { id: ids([...links, ...asked], "person_id") }, { columns: ["id", "display_name"] })), name = (id) => people.get(id)?.display_name;
      const said = (q) => ({ id: q.id, question: q.question, ...(q.state === "answered" ? { answer: q.answer } : { state: q.state ?? "not answered yet" }) });
      return {
        to_read: docs.map((d) => ({ id: d.id, kind: d.kind, title: d.title, date: d.date_text, review_status: d.review_status, ...(d.memory_by && { told_by: d.memory_by, memory: d.transcript }), people: links.filter((l) => l.document_id === d.id).map((l) => ({ id: l.person_id, name: name(l.person_id), at: l.region })), pages: files.filter((f) => f.document_id === d.id && f.mime.startsWith("image/")).length, files: files.filter((f) => f.document_id === d.id && !f.mime.startsWith("image/")).map((f) => ({ page: f.page, name: f.name, mime: f.mime })), family_said: asked.filter((q) => q.document_id === d.id).map(said) })),
        told_in_indonesian: await inIndonesianOnly(await inEnglishOnly()),
        new_answers: asked.filter((q) => q.state === "answered" && !q.used && !waiting.includes(q.document_id)).map((q) => ({ ...said(q), document_id: q.document_id, about: name(q.person_id) })),
      };
    },
    find: async (name = "") => await rows("people", {}, { like: { display_name: `%${name}%` }, columns: ["id", "display_name", "living_status"], order: "display_name" }),
    async person(who) {
      const p = await onePerson(who), id = p.id;
      const facts = await rows("person_facts", { person_id: id }), names = await rows("person_names", { person_id: id }), roles = await rows("event_people", { person_id: id });
      const up = await rows("parent_child", { child_id: id }), down = await rows("parent_child", { parent_id: id });
      const couples = [...await rows("partnerships", { person_a: id }), ...await rows("partnerships", { person_b: id })];
      const ties = [...await rows("close_ties", { person_id: id }), ...await rows("close_ties", { close_to_id: id })];
      const events = await rows("events", { id: ids(roles, "event_id") }), links = await rows("document_people", { person_id: id });
      const claims = await claimsFor([...new Set([facts, names, up, down, couples, ties, events].flatMap((l) => ids(l, "claim_id")))]);
      const others = by(await rows("people", { id: [...new Set([...ids(up, "parent_id"), ...ids(down, "child_id"), ...ids(couples, "person_a"), ...ids(couples, "person_b"), ...ids(ties, "person_id"), ...ids(ties, "close_to_id")])] }, { columns: ["id", "display_name"] }));
      const places = by(await rows("places", { id: ids(events, "place_id") })), docs = by(await rows("documents", { id: ids(links, "document_id") }, { columns: ["id", "title", "date_text", "review_status", "story_title"] }));
      const why = (x) => claims.get(x.claim_id) ?? null, name = (x) => ({ id: x, name: others.get(x)?.display_name });
      return {
        ...p,
        names: names.map((n) => ({ ...n, claim: why(n) })),
        parents: up.map((x) => ({ ...name(x.parent_id), kind: x.kind, claim: why(x) })),
        partners: couples.map((x) => ({ ...name(x.person_a === id ? x.person_b : x.person_a), kind: x.kind, claim: why(x) })),
        children: down.map((x) => ({ ...name(x.child_id), kind: x.kind, claim: why(x) })),
        close_to: ties.map((x) => ({ ...name(x.person_id === id ? x.close_to_id : x.person_id), kind: x.kind, claim: why(x) })),
        events: events.map((e) => ({ ...e, place: places.get(e.place_id)?.name, claim: why(e) })),
        facts: facts.map((f) => ({ basis: f.basis, claim: why(f) })),
        documents: links.map((l) => ({ ...docs.get(l.document_id), role: l.role })),
        research: await rows("research_log", { person_id: id }),
      };
    },
    async gaps(who) {
      const only = who && (await onePerson(who)).id;
      // There are more of these links than one answer holds, so they're asked for by event, in parts.
      const everyone = await rows("people", {}, { order: "created_at" }), allEvents = await rows("events"), allRoles = await rows("event_people", { event_id: ids(allEvents, "id") }), places = await rows("places"), facts = await rows("person_facts", only ? { person_id: only } : {});
      const links = await rows("parent_child"), couples = await rows("partnerships"), names = await rows("person_names", {}, { columns: ["person_id", "kind", "surname"] });
      const claims = by(await rows("claims", { id: [...new Set([allEvents, facts, links].flatMap((l) => ids(l, "claim_id")))] }));
      const people = everyone.filter((p) => !only || p.id === only).sort((a, b) => a.display_name.localeCompare(b.display_name)), roles = allRoles.filter((r) => !only || r.person_id === only);
      const own = new Set(ids(roles, "event_id")), events = allEvents.filter((e) => !only || own.has(e.id));
      const name = by(everyone), told = new Set(events.map((e) => e.claim_id)), all = by(allEvents), where = by(places);
      const live = events.filter((e) => claims.get(e.claim_id)?.grade !== "disproven");
      const line = (e) => ({ event_id: e.id, who: roles.filter((r) => r.event_id === e.id).map((r) => name.get(r.person_id)?.display_name).filter(Boolean).join(", "), kind: e.kind, date: e.date_text, statement: claims.get(e.claim_id)?.statement });
      const placed = new Set(live.filter((e) => e.place_id).flatMap((e) => roles.filter((r) => r.event_id === e.id).map((r) => r.person_id)));
      // The map's own pages, so a story is asked for exactly where the map has none to tell. As in loadPlaces, a place without coordinates doesn't count.
      const shown = new Map(allEvents.map((e) => { const p = where.get(e.place_id); return [e.id, { ...e, place: p && p.lat !== null ? p : null, claim: claims.get(e.claim_id) ?? null }]; }));
      const onMap = everyone.map((p) => ({ ...p, person_names: names.filter((n) => n.person_id === p.id), event_people: allRoles.filter((r) => r.person_id === p.id).map((r) => ({ event: shown.get(r.event_id) ?? null })) }));
      const graded = links.map((l) => ({ ...l, claim: claims.get(l.claim_id) ?? null }));
      const untold = !everyone.length ? [] : stepsOf(findJourneys(onMap, graded, couples, homeOf(everyone, graded, null), new Date().getFullYear()).moves).filter((s) => !s.why && (!only || s.people.some((p) => p.id === only)));
      return {
        life_stories_to_rewrite: people.filter((p) => p.bio_stale).map((p) => ({ id: p.id, name: p.display_name })),
        moves_without_a_story: untold.map((s) => ({ ...line(all.get(s.event)), who: s.people.map((p) => p.name).join(", "), from: [...new Set(s.moves.map((m) => m.from.name))].join(", "), to: s.to.name })),
        places_not_on_the_map: places.filter((p) => p.lat === null && (!only || events.some((e) => e.place_id === p.id))).map((p) => ({ id: p.id, name: p.name })),
        events_without_a_place: live.filter((e) => !e.place_id).map(line),
        events_without_a_date: live.filter((e) => !e.date_from).map(line),
        facts_with_a_year_but_no_event: facts.filter((f) => !told.has(f.claim_id) && claims.get(f.claim_id)?.grade !== "disproven" && /\b1[5-9]\d\d\b|\b20\d\d\b/.test(claims.get(f.claim_id)?.statement ?? "")).map((f) => ({ who: name.get(f.person_id)?.display_name, claim_id: f.claim_id, statement: claims.get(f.claim_id).statement })),
        people_with_no_place_at_all: people.filter((p) => p.living_status === "deceased" && !placed.has(p.id)).map((p) => ({ id: p.id, name: p.display_name })),
      };
    },
    async document(id) {
      const [d] = await rows("documents", { id });
      if (!d) throw new Error("No such document.");
      delete d.search;
      const links = await rows("document_people", { document_id: id }), evidence = await rows("claim_evidence", { document_id: id });
      const people = by(await rows("people", { id: ids(links, "person_id") }, { columns: ["id", "display_name"] })), claims = by(await rows("claims", { id: ids(evidence, "claim_id") }));
      return { ...d, people: links.map((l) => ({ id: l.person_id, name: people.get(l.person_id)?.display_name, role: l.role })), facts: evidence.map((e) => ({ ...e, statement: claims.get(e.claim_id)?.statement, grade: claims.get(e.claim_id)?.grade })), pictures: await rows("document_files", { document_id: id }, { columns: ["page", "object_path", "width", "height"], order: "page" }) };
    },
    /** One page, and what someone looking at it should know. */
    async page(id, page) {
      const [d] = await rows("documents", { id });
      if (!d) throw new Error("No such document.");
      const files = await rows("document_files", { document_id: id }, { order: "page" }), file = files.find((f) => f.page === page);
      if (!file) throw new Error(files.length ? `“${d.title}” has no page ${page}. Its pages: ${files.map((f) => f.page).join(", ")}.` : `“${d.title}” has no pages.`);
      const links = await rows("document_people", { document_id: id }), answers = (await rows("helper_questions", { document_id: id }, { order: "created_at" })).filter((q) => q.state === "answered");
      const people = by(await rows("people", { id: ids(links, "person_id") }, { columns: ["id", "display_name"] })), told = by(await rows("documents", { id: ids(answers, "answer_document_id") }, { columns: ["id", "title"] }));
      const where = (l) => { const on = files.find((f) => f.id === l.file_id); return !on ? { place: files.length > 1 ? "not marked on any page" : "not marked on the picture" } : on === file ? { at: l.region } : { place: `marked on page ${on.page}` }; };
      return { file, about: {
        title: d.title, kind: d.kind, date: d.date_text, page: `${files.indexOf(file) + 1} of ${files.length}`, ...(file.name && { file: file.name }), ...(d.review_status !== "accepted" && { review_status: d.review_status, review_note: d.review_note }),
        people: links.map((l) => ({ id: l.person_id, name: people.get(l.person_id)?.display_name, role: l.role, ...where(l) })),
        ...(d.memory_by && { told_by: d.memory_by }), ...(d.transcript && { already_written_out: "Yes. Use document to read it." }),
        ...(answers.length && { family_said: answers.map((q) => ({ question: q.question, answer: q.answer, saved_as: told.get(q.answer_document_id)?.title })), ...(files.length > 1 && { careful: "Family answered about the whole document, so an answer may be about another page." }) }),
      } };
    },
    inEnglishOnly,
    async untranslated() { const english = await inEnglishOnly(); return { to_english: await inIndonesianOnly(english), to_indonesian: english }; },
  };
}
