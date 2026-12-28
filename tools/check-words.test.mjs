// Does the checker catch what it should? And do dates, sentences and language detection hold up?
import { dateInIndonesian, dateIsKnown, looksIndonesian, makeT, phraseInIndonesian } from "../lib/i18n.ts";
import { wordsIn } from "./check-words.mjs";
let pass = 0, fail = 0;
const is = (name, got, want) => (JSON.stringify(got) === JSON.stringify(want) ? pass++ : (fail++, console.log("FAIL", name, got)));
const loose = (code) => wordsIn(code).loose.map((l) => l.text);
is("plain text", loose("const a = <p>Hello there</p>"), ["Hello there"]);
is("a label", loose('const a = <b aria-label="Close" className="Big box" />'), ["Close"]);
is("a small word shown", loose('const a = <p>{x ? "one" : t("two")}</p>'), ["one"]);
is("a template", loose("const a = <p>{`Told by ${x}`}</p>"), ["Told by {}"]);
is("a message", loose('setError("That failed.")'), ["That failed."]);
is("a list outside", loose('const K = [["a", "Photo"]]'), ["Photo"]);
is("translated", loose('const a = <p title={t("Close")}>{t("Hello {x}", { x: 1 })}{t.rich("Bold", {})}</p>, b = mark("Later")'), []);
is("code", loose('import "Abc"; if (e.key === "Home") go("/people"); const c = "min-h-12 rounded-full"'), []);
is("keys", wordsIn('t(a ? "One" : "Two"); mark("Three")').keys.map((k) => k.text), ["One", "Two", "Three"]);
for (const [en, id] of [["about May 1961", "sekitar Mei 1961"], ["3 August 1990", "3 Agustus 1990"], ["1940s", "1940-an"], ["by the end of 1910", "paling lambat akhir 1910"], ["for 39 years", "selama 39 tahun"], ["After January 2010", "Setelah Januari 2010"], ["between 1917 and 1940", "antara 1917 dan 1940"]]) { is(en, dateInIndonesian(en), id); is(`${en}: known`, dateIsKnown(en), true); }
is("not known", dateIsKnown("harvest 1910"), false);
for (const [en, id] of [
  ["Ana Reed was born on 3 May 1961 in Harbour, Maine", "Ana Reed lahir pada 3 Mei 1961 di Harbour, Maine"], ["Ana was born", "Ana lahir"], ["Ana was born in Bali", "Ana lahir di Bali"], ["Ben died about 1990", "Ben meninggal pada sekitar 1990"],
  ["What Ben Oak told us about the birth of Ana Reed", "Cerita Ben Oak tentang kelahiran Ana Reed"], ["What Ben told us about “Photo of Ana and Zelda”", "Cerita Ben tentang “Foto Ana dan Zelda”"], ["A memory of Ana, Ben and others", "Kenangan tentang Ana, Ben dan lainnya"],
  ["Undid: Added “Letter about Ana”", "Dibatalkan: Menambahkan “Surat tentang Ana”"], ["Answered: What’s not right about Ana?", "Dijawab: Apa yang salah tentang Ana?"], ["Ana was born in a storm. Nobody knew.", null], ["The 1950 census lists Ana", null],
]) is(en, phraseInIndonesian(en), id);
is("English stays", makeT("en", {}).phrase("Ana was born"), "Ana was born");
is("gaps", makeT("id", { "Hi {a}": "Halo {a}" })("Hi {a}", { a: "Ana" }), "Halo Ana");
for (const s of ["Dulu Oma suka memasak di dapur.", "Waktu kecil kami tinggal di Bandung", "Di pantai", "What is it?\nFoto pernikahan orang tua saya", "Mami yang cerita"]) is(s, looksIndonesian(s), true);
for (const s of ["She always sang in the kitchen.", "We lived in Bandung, near the station.", "Født i Røros", "", null, "Photo of Ana", "Orang tua is what they called the old man of the house"]) is(String(s), looksIndonesian(s), false);
console.log("words test: pass", pass, "fail", fail);
process.exitCode = fail ? 1 : 0;
