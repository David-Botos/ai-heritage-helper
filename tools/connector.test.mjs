// What a member's Claude is told, and how a save is put into plain words. Made-up people only.
import { readFileSync } from "node:fs";
import { checklist, SAVING, START } from "../lib/connector-rules.ts";
import { difference, preview } from "../lib/preview.mjs";
import { research } from "../lib/research.mjs";

let pass = 0, fail = 0;
const ok = (name, good, x) => { good ? pass++ : (fail++, console.log("FAIL", name, JSON.stringify(x))); };
const U = (n) => `00000000-0000-4000-8000-0000000000${n}`;
const long = `Ana was born in a small town by the sea. ${"She sang in the choir every week. ".repeat(12)}She died in 1950, and was missed.`;
const data = {
  people: [{ id: U(31), display_name: "Ana Reed", bio_md: long }, { id: U(32), display_name: "Ben Reed", bio_md: null }],
  places: [{ id: U(51), name: "Oldtown, Ohio" }, { id: U(52), name: "Newtown, Ohio" }],
  events: [{ id: U(61), kind: "birth", date_text: "about 1880", place_id: U(51) }],
  documents: [{ id: U(41), title: "Two photos", kind: "photo", date_text: null, review_status: "accepted" }, { id: U(42), title: "What Ben told us" }, { id: U(43), title: "Empty", review_status: "lead" }],
  document_files: [{ id: U(71), document_id: U(41), page: 1 }, { id: U(72), document_id: U(41), page: 2 }],
  document_people: [{ document_id: U(41), person_id: U(31), role: "subject", file_id: U(72), region: { x: 0.2, y: 0.3 } }, { document_id: U(41), person_id: U(32), role: "subject" }],
  helper_questions: [{ id: U(81), document_id: U(41), question: "Where?", state: "answered", answer: "At the beach", answer_document_id: U(42) }, { id: U(82), document_id: U(41), question: "When?", state: null }],
};
const rows = async (table, where = {}) => (data[table] ?? []).filter((r) => Object.entries(where).every(([k, v]) => (Array.isArray(v) ? v.includes(r[k]) : r[k] === v)));

const agents = readFileSync(new URL("../AGENTS.md", import.meta.url), "utf8"), list = checklist(agents);
ok("nothing about commands", ![START, SAVING, list].some((t) => /family\.mjs|npm|repository\b.*outside|`(check|save|gaps)`/.test(t)));
ok("the start is short", START.length < 3500, START.length);
ok("the whole checklist", list.includes("Living people") && list.includes("| Birth, baptism") && !list.includes("## Two languages"));

const said = await preview({ changes: [
  { add: "people", as: "kid", row: { display_name: "Cy Reed" } },
  { add: "claims", as: "c", row: { statement: "Ana was Cy’s mother", grade: "probable", rationale: null } },
  { add: "parent_child", row: { parent_id: U(31), child_id: "$kid", claim_id: "$c" } },
  { edit: "events", key: { id: U(61) }, set: { place_id: U(52), date_text: "about 1880" } },
  { edit: "people", key: { id: U(31) }, set: { bio_md: long.replace("1950", "1951") } },
  { edit: "people", key: { id: U(32) }, set: { bio_md: "He fished." } },
  { edit: "people", key: { id: U(32) }, set: { bio_md: "He farmed." } },
  { edit: "document_people", key: { document_id: U(41), person_id: U(31) }, set: { role: "subject" } },
] }, rows);
ok("new person", said[0] === "New person: name: Cy Reed", said[0]);
ok("empty left out", !said[1].includes("rationale"), said[1]);
ok("names, not ids", said[2] === "New parent and child: parent: Ana Reed; child: Cy Reed; finding: Ana was Cy’s mother", said[2]);
ok("only what differs", JSON.stringify(said[3].wording) === '[{"what":"place","old":"Oldtown, Ohio","new":"Newtown, Ohio"}]' && said[3].correct === "event: birth, about 1880", said[3]);
const w = said[4].wording[0];
ok("part of a long text", w.old.includes("died in 1950,") && w.new.includes("died in 1951,") && w.old.length < 200 && w.old.startsWith("… "), w);
ok("from nothing", said[5].wording[0].old === "nothing" && said[5].wording[0].new === "He fished.", said[5]);
ok("the second starts from the first", said[6].wording[0].old === "He fished.", said[6]);
ok("no difference", !!said[7].same && said[7].correct === "person in a document: Two photos, Ana Reed", said[7]);
const cut = difference(long, "Short."), added = difference(long, `${long} More was found later.`), whole = difference("a ".repeat(2000), "b");
ok("rewritten whole", cut.old.startsWith("Ana was born") && cut.old.endsWith("missed.") && cut.new === "Short.", cut);
ok("added at the end", added.new.endsWith("More was found later.") && !added.old.includes("More"), added);
ok("cut is said", /4000 characters in all/.test(whole.old), whole);

const tree = research({ rows, untranslated: async () => [] }), one = await tree.page(U(41), 1), two = await tree.page(U(41), 2);
ok("which page", one.about.page === "1 of 2" && one.file.id === U(71), one);
ok("who, and where", one.about.people[0].name === "Ana Reed" && one.about.people[0].place === "marked on page 2" && two.about.people[0].at.x === 0.2 && two.about.people[1].place === "not marked on any page", [one, two]);
ok("what family said", one.about.family_said.length === 1 && one.about.family_said[0].saved_as === "What Ben told us" && !!one.about.careful, one);
const trouble = async (...a) => { try { await tree.page(...a); return ""; } catch (e) { return e.message; } };
ok("no such page", /Its pages: 1, 2/.test(await trouble(U(41), 3)) && /has no pages/.test(await trouble(U(43), 1)) && /No such document/.test(await trouble(U(99), 1)));
console.log("pass", pass, "fail", fail); process.exitCode = fail ? 1 : 0;
