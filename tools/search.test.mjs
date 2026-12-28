// Finding someone by name: accents, other names, half-typed words and slips of the finger.
import assert from "node:assert/strict";
import { findPeople, search } from "../lib/search.ts";
const who = (display_name, ...also) => ({ display_name, person_names: also.map((as_written) => ({ as_written })) });
const people = [who("Søren Åberg"), who("Zelda Reed", "Zizi Oak"), who("Ana Reed"), who("Fiona O’Neil"), who("Wira Hartono", "陈大文"), who("Annabel Freed"), who("Harriet Oak", null)];
const names = (text) => findPeople(people, text).map((f) => f.person.display_name);
assert.equal(names("").length, people.length); assert.equal(names("  ")[0], "Ana Reed");
assert.deepEqual(names("soren"), ["Søren Åberg"]); assert.deepEqual(names("aberg so"), ["Søren Åberg"]);
assert.deepEqual(names("reed"), ["Ana Reed", "Zelda Reed", "Annabel Freed"], "the start of a word comes first");
assert.deepEqual(names("oneil"), ["Fiona O’Neil"]); assert.deepEqual(names("大文"), ["Wira Hartono"]);
assert.deepEqual(findPeople(people, "zizi").map((f) => f.as), ["Zizi Oak"], "says which name matched");
assert.equal(findPeople(people, "zelda")[0].as, null);
assert.deepEqual(names("harono"), ["Wira Hartono"]); assert.deepEqual(names("hariet"), ["Harriet Oak"]);
assert.deepEqual(names("zzzz"), []); assert.deepEqual(names("ax"), []);
const papers = [{ t: "1930 census, Harbour", p: "Ana Reed" }, { t: "1931 census, Hill", p: null }, { t: "Wedding photo", p: "Zelda Reed" }], look = (text) => search(papers, text, (d) => [d.t, d.p]).map((d) => papers.indexOf(d));
assert.deepEqual(look(""), [0, 1, 2]); assert.deepEqual(look("reed census"), [0], "words may come from different places"); assert.deepEqual(look("weding"), [2]);
assert.deepEqual(look("1931"), [1]); assert.deepEqual(look("1932"), [], "a year is never nearly right"); assert.deepEqual(look("census"), [0, 1]);
console.log("search: all good");
