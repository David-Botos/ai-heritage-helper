// Says in plain words what a list of changes would do, so someone can agree to it before it's saved. Used by lib/connector.ts.
const KIND = { people: "person", places: "place", repositories: "archive or website", documents: "document", claims: "finding", claim_evidence: "evidence for a finding", person_names: "name", person_facts: "fact about a person", parent_child: "parent and child", partnerships: "couple", close_ties: "close to the family", events: "event", event_people: "person in an event", document_people: "person in a document", research_log: "research note", helper_questions: "question for the family" };
const POINTS = { person_id: "people", parent_id: "people", child_id: "people", person_a: "people", person_b: "people", close_to_id: "people", place_id: "places", document_id: "documents", answer_document_id: "documents", claim_id: "claims", event_id: "events", repository_id: "repositories" };
const WORDS = { display_name: "name", bio_md: "life story", bio_stale: "life story needs rewriting", to_read: "still to be read", date_text: "date", date_from: "earliest date", date_to: "latest date", lat: "latitude", lng: "longitude", claim_id: "finding", person_a: "one partner", person_b: "other partner", close_to_id: "close to", why_moved: "why they moved", world_then: "the world then", used: "answer taken into account", memory_by: "told by" };
const NAMED = { people: ["display_name"], places: ["name"], repositories: ["name"], documents: ["title"], claims: ["statement"], events: ["kind", "date_text"], person_names: ["given", "surname"], research_log: ["question"], helper_questions: ["question"] };
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const word = (column) => WORDS[column] ?? column.replace(/_id$/, "").replaceAll("_", " ");
const short = (text, most) => (text.length > most ? `${text.slice(0, most)}… (${text.length} characters in all)` : text);
const plain = (v) => (v === null || v === undefined || v === "" ? "nothing" : v === true ? "yes" : v === false ? "no" : typeof v === "object" ? JSON.stringify(v) : String(v));

/** Only the part of a long text that differs, with a few words either side. */
export function difference(old, now, around = 60, most = 1500) {
  let a = 0, z = 0;
  if (Math.max(old.length, now.length) > 300) {
    while (a < Math.min(old.length, now.length) && old[a] === now[a]) a++;
    while (z < Math.min(old.length, now.length) - a && old.at(-1 - z) === now.at(-1 - z)) z++;
    // Back to a space, so no word is cut in half.
    a = a > around ? old.lastIndexOf(" ", a - around) + 1 : 0;
    const end = z > around ? old.indexOf(" ", old.length - z + around) : -1;
    z = end < 0 ? 0 : old.length - end;
  }
  const part = (t) => short(`${a ? "… " : ""}${t.slice(a, t.length - z)}${z ? " …" : ""}`, most);
  return { old: part(old), new: part(now) };
}

/**
 * One line for each addition, and the old and new wording for each correction.
 * @param {{ changes: any[] }} body
 * @param {(table: string, where: Record<string, unknown>, more: { columns?: string[] }) => Promise<any[]>} rows
 */
export async function preview({ changes }, rows) {
  const same = (table, key) => table + JSON.stringify(Object.entries(key).sort());
  const before = new Map(), names = new Map(), wanted = {};
  const point = (row) => { for (const [k, v] of Object.entries(row ?? {})) if (POINTS[k] && UUID.test(v)) (wanted[POINTS[k]] ??= new Set()).add(v.toLowerCase()); };
  await Promise.all(changes.filter((c) => c.edit).map(async (c) => { const [row] = await rows(c.edit, c.key, {}); before.set(same(c.edit, c.key), row ?? {}); }));
  for (const c of changes) { point(c.row); point(c.set); point(c.key); if (c.edit) for (const k of Object.keys(c.set)) point({ [k]: before.get(same(c.edit, c.key))[k] }); }
  const called = (table, row) => short((NAMED[table] ?? []).map((k) => row[k]).filter(Boolean).join(", ") || row.as_written || "", 160);
  await Promise.all(Object.entries(wanted).map(async ([table, ids]) => { for (const r of await rows(table, { id: [...ids] }, { columns: ["id", ...NAMED[table]] })) names.set(r.id, called(table, r)); }));
  for (const c of changes) if (c.add && c.as) names.set(`$${c.as}`, called(c.add, c.row));
  const say = (k, v) => (POINTS[k] && typeof v === "string" ? names.get(v.toLowerCase()) || v : plain(v));

  return changes.map((c) => {
    if (c.add) return `New ${KIND[c.add]}: ${Object.entries(c.row).filter(([, v]) => v !== null && v !== "").map(([k, v]) => `${word(k)}: ${short(say(k, v), 300)}`).join("; ")}`;
    const key = same(c.edit, c.key), was = before.get(key);
    const which = called(c.edit, was) || Object.entries(c.key).map(([k, v]) => say(k, v)).join(", ");
    const different = Object.entries(c.set).filter(([k, v]) => plain(was[k]) !== say(k, v) && plain(was[k]) !== plain(v)).map(([k, v]) => ({ what: word(k), ...difference(say(k, was[k]), say(k, v)) }));
    // A second change to the same record starts from the first.
    before.set(key, { ...was, ...c.set });
    return { correct: `${KIND[c.edit]}: ${which}`, ...(different.length ? { wording: different } : { same: "This is what’s saved already." }) };
  });
}
