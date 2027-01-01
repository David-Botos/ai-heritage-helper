// Claude's list of moves without a story has to be the map's own, and a check has to notice what doesn't fit. Made-up people only.
import { homeOf } from "../lib/family.ts";
import { findJourneys, stepsOf } from "../lib/journeys.ts";
import { inParts, lookAgain, missing, research } from "../lib/research.mjs";

let pass = 0, fail = 0;
const ok = (name, good, x) => { good ? pass++ : (fail++, console.log("FAIL", name, JSON.stringify(x))); };
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const reader = (data) => async (table, where = {}) => (data[table] ?? []).filter((r) => Object.entries(where).every(([k, v]) => (Array.isArray(v) ? v.includes(r[k]) : r[k] === v)));

const place = (id, name, lat, precision = "town", country = "X") => ({ id: U(id), name, country, lat, lng: -90, precision });
const HOME = place(1, "Aville, North", 45), FAR = place(2, "Bville, South", 30), NEAR = place(3, "Cville, North", 45.54), REGION = place(4, "Dregion", 46.8, "region"), LAND = place(5, "X", 45, "country"), IN_LAND = place(6, "Eville, South", 37), NOWHERE = { ...place(7, "Fville", 0), lat: null, lng: null }, ABROAD = place(8, "Gville, Y", 60, "town", "Y");
/** Events are [person, kind, place, year, story]. The second person is the first one's child. */
function family(list, grade = "probable") {
  const events = list.map(([, kind, p, year, why], i) => ({ id: U(100 + i), kind, place_id: p?.id ?? null, date_text: year && String(year), date_from: year && `${year}-01-01`, claim_id: U(200 + i), why_moved: why ?? null, world_then: null }));
  return {
    people: [1, 2].map((n) => ({ id: U(10 + n), display_name: `${n === 1 ? "Ana" : "Ben"} Reed`, living_status: "deceased", created_at: `2020-01-0${n}`, bio_stale: false })),
    parent_child: [{ parent_id: U(11), child_id: U(12), claim_id: U(300) }], places: [HOME, FAR, NEAR, REGION, LAND, IN_LAND, NOWHERE, ABROAD], events,
    event_people: list.map(([who], i) => ({ event_id: U(100 + i), person_id: U(10 + who), role: "subject" })),
    claims: [...events.map((e, i) => ({ id: e.claim_id, grade: i === list.length - 1 ? grade : "probable", statement: "s" })), { id: U(300), grade: "proven", statement: "p" }],
  };
}
/** What the map page draws, put together the way loadPlaces does. */
function mapOf(d) {
  const event = (id) => { const e = d.events.find((x) => x.id === id), p = d.places.find((x) => x.id === e.place_id); return { ...e, place: p && p.lat !== null ? p : null, claim: d.claims.find((c) => c.id === e.claim_id) }; };
  const people = d.people.map((p) => ({ ...p, person_names: [], event_people: d.event_people.filter((r) => r.person_id === p.id).map((r) => ({ event: event(r.event_id) })) })), links = d.parent_child.map((l) => ({ ...l, claim: { grade: "proven" } }));
  return stepsOf(findJourneys(people, links, [], homeOf(people, links, null), 2026).moves);
}
for (const [name, list, expected, grade] of [
  ["a visit isn't a move", [[1, "birth", HOME, 1900], [1, "visit to Bville", FAR, 1930]], 0],
  ["a country, then a town in it", [[1, "birth", LAND, 1900], [1, "living at Eville", IN_LAND, 1930]], 0],
  ["a town 60 km away", [[1, "birth", HOME, 1900], [1, "living at Cville", NEAR, 1930]], 1],
  ["a region 200 km away", [[1, "birth", HOME, 1900], [1, "living in Dregion", REGION, 1930]], 1],
  ["a town far away", [[1, "birth", HOME, 1900], [1, "living at Bville", FAR, 1930]], 1],
  ["a child born somewhere new", [[1, "birth", HOME, 1900], [2, "birth", FAR, 1930]], 1],
  ["told already", [[1, "birth", HOME, 1900], [1, "living at Bville", FAR, 1930, "For work."]], 0],
  ["told on the crossing", [[1, "birth", HOME, 1900], [1, "came to Y", null, 1920, "For land."], [1, "living at Gville", ABROAD, 1930]], 0],
  ["a crossing with no story", [[1, "birth", HOME, 1900], [1, "came to Y", null, 1920], [1, "living at Gville", ABROAD, 1930]], 1],
  ["a burial elsewhere", [[1, "birth", HOME, 1900], [1, "burial", FAR, 1930]], 0],
  ["a place with no coordinates", [[1, "birth", HOME, 1900], [1, "living at Fville", NOWHERE, 1930]], 0],
  ["disproven", [[1, "birth", HOME, 1900], [1, "living at Bville", FAR, 1930]], 0, "disproven"],
]) {
  const d = family(list, grade), found = (await research({ rows: reader(d), untranslated: async () => [] }).gaps()).moves_without_a_story, map = mapOf(d).filter((s) => !s.why);
  ok(name, found.length === expected && map.length === expected && found.every((g, i) => g.event_id === map[i].event && g.to === map[i].to.name), { found, map: map.length });
}
const told = family([[1, "birth", HOME, 1900], [1, "came to Y", null, 1920], [1, "living at Gville", ABROAD, 1930]]), gaps = (who, d = told) => research({ rows: reader(d), untranslated: async () => [] }).gaps(who);
const [crossing] = (await gaps(U(11))).moves_without_a_story;
ok("the story goes on the crossing", crossing.event_id === U(101) && crossing.kind === "came to Y" && crossing.who === "Ana Reed" && crossing.from === "Aville, North", crossing);
ok("someone else's move isn't theirs", (await gaps(U(12))).moves_without_a_story.length === 0);
ok("one person's own gaps", (await gaps(U(11))).events_without_a_place.length === 1 && (await gaps(U(12))).events_without_a_place.length === 0);
ok("nobody yet", (await gaps(undefined, {})).moves_without_a_story.length === 0);
// An answer holds 1000 rows at most. Ben's only event is the last of 600, each with Ana twice, so his link is past the 1000th.
const big = family([...Array.from({ length: 599 }, () => [1, "birth", HOME, 1900]), [2, "birth", HOME, 1930]]);
big.event_people = big.event_people.flatMap((r) => (r.person_id === U(11) ? [r, { ...r, role: "named" }] : [r]));
const capped = async (...q) => (await reader(big)(...q)).slice(0, 1000), all = await research({ rows: capped, untranslated: async () => [] }).gaps();
ok("more than 1000 links", big.event_people.length > 1000 && !all.people_with_no_place_at_all.length, all.people_with_no_place_at_all);
const sizes = [], many = await inParts(async (_, w) => { sizes.push(w.id.length); return w.id; })("people", { id: Array.from({ length: 250 }, (_, i) => i) });
ok("asked for in parts", sizes.join() === "100,100,50" && many.length === 250 && many[249] === 249, sizes);

// What a check says about dates and lives.
const dated = (date_text, date_from, date_to) => missing({ changes: [{ add: "events", row: { kind: "x", place_id: "p", date_text, date_from, date_to } }] });
for (const [text, from, to] of [["about 1880", "1880-01-01", "1880-12-31"], ["3 May 1961", "1961-05-03"], ["1920–1945", "1920-01-01", "1945-12-31"], ["1878–79", "1879-01-01", "1879-12-31"], ["1711/12", "1712-02-03"], ["1870s", "1870-01-01", "1879-12-31"], ["before 1900", "1850-01-01", "1899-12-31"], ["spring", "1880-01-01"], [null, "1880-01-01"]]) ok(`fits: ${text}`, !dated(text, from, to).length, dated(text, from, to));
ok("another year", /says “1950”, but is dated 1850/.test(dated("1950", "1850-01-01", "1850-12-31")[0])); ok("backwards", /is after/.test(dated("1950", "1950-12-31", "1950-01-01")[0]));

const saved = family([[1, "birth", HOME, 1900], [2, "birth", HOME, 1930]]), look = (changes, d = saved) => lookAgain({ changes }, reader(d));
const life = (kind, year, person, more = {}) => [{ add: "claims", as: "c", row: { statement: "s", grade: "probable", ...more } }, { add: "events", as: "e", row: { kind, place_id: HOME.id, date_text: String(year), date_from: `${year}-01-01`, date_to: `${year}-12-31`, claim_id: "$c" } }, { add: "event_people", row: { event_id: "$e", person_id: person, role: "subject" } }];
const second = await look(life("birth", 1905, U(11))), early = await look(life("death", 1890, U(11)));
ok("a second birth", second.length === 1 && /Ana Reed would have 2 births: 1900, 1905/.test(second[0]), second);
ok("dead before born", early.length === 1 && /Ana Reed would have died before being born/.test(early[0]), early);
ok("a death that fits", !(await look(life("death", 1980, U(11)))).length); ok("the same year fits", !(await look(life("death", 1900, U(11)))).length);
ok("a disproven second", !(await look(life("birth", 1905, U(11), { grade: "disproven" }))).length);
ok("the first disproven in the same save", !(await look([{ edit: "claims", key: { id: U(200) }, set: { grade: "disproven" } }, ...life("birth", 1905, U(11))])).length);
ok("someone new", !(await look([{ add: "people", as: "new", row: { display_name: "Cy" } }, ...life("birth", 1905, "$new")])).length);
const moved = await look([{ edit: "events", key: { id: U(100) }, set: { date_text: "1990", date_from: "1990-01-01", date_to: "1990-12-31" } }], family([[1, "birth", HOME, 1900], [1, "death", HOME, 1980]]));
ok("a birth corrected past the death", moved.length === 1 && /died before/.test(moved[0]), moved);
const half = await look([{ edit: "events", key: { id: U(100) }, set: { date_text: "1910" } }]);
ok("only the words corrected", half.length === 1 && /says “1910”, but is dated 1900/.test(half[0]), half);
ok("trouble doesn't stop a check", /couldn't be compared/.test((await lookAgain({ changes: life("birth", 1905, U(11)) }, async () => { throw new Error("x"); }))[0]));
console.log("pass", pass, "fail", fail); process.exitCode = fail ? 1 : 0;
