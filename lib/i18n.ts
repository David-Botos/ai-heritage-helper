import { createElement, Fragment, type ReactNode } from "react";

export const LANGS = ["en", "id"] as const;
export type Lang = (typeof LANGS)[number];
export type Words = Record<string, string>;
type Vars = Record<string, string | number>;
/** English is the key: `t("Told by {who}", { who })`. */
export type T = {
  (text: string, vars?: Vars): string;
  /** The same, with links or bold text in the gaps. */
  rich(text: string, vars: Record<string, ReactNode>): ReactNode;
  /** A saved date such as “about May 1961”. */
  date(text: string): string;
  /** A sentence the database wrote, such as “A memory of Rosa”. Comes back unchanged if it isn’t one we know. */
  phrase(text: string): string;
  lang: Lang;
};
/** Marks words that are translated later, where they’re shown. The test in tools/check-words.mjs looks for it. */
export const mark = <S extends string>(text: S) => text;

const GAP = /\{(\w+)\}/;
const fill = (text: string, vars?: Vars) => (vars ? text.replace(/\{(\w+)\}/g, (all, k) => String(vars[k] ?? all)) : text);

export function makeT(lang: Lang, words: Words): T {
  const say = (text: string) => (lang === "en" ? text : Object.hasOwn(words, text) ? words[text] : text);
  const t = ((text, vars) => fill(say(text), vars)) as T;
  t.rich = (text, vars) => createElement(Fragment, null, ...say(text).split(GAP).map((part, i) => (i % 2 ? vars[part] : part)));
  t.date = (text) => (lang === "en" ? text : dateInIndonesian(text));
  t.phrase = (text) => (lang === "en" ? text : Object.hasOwn(words, text) ? words[text] : phraseInIndonesian(text) ?? text);
  t.lang = lang;
  return t;
}

const DATE_WORDS: Words = {
  january: "Januari", february: "Februari", march: "Maret", april: "April", may: "Mei", june: "Juni", july: "Juli", august: "Agustus", september: "September", october: "Oktober", november: "November", december: "Desember",
  "date unknown": "tanggal tidak diketahui", "the end of": "akhir", "at least": "setidaknya", "right after": "tepat setelah",
  about: "sekitar", by: "paling lambat", to: "sampai", until: "sampai", and: "dan", or: "atau", from: "sejak", since: "sejak", before: "sebelum", after: "setelah", between: "antara", in: "pada",
  early: "awal", late: "akhir", mid: "pertengahan", spring: "musim semi", summer: "musim panas", autumn: "musim gugur", fall: "musim gugur", winter: "musim dingin",
  probably: "mungkin", uncertain: "belum pasti", recently: "belum lama ini", filed: "diajukan", amended: "diubah", printed: "dicetak", registered: "didaftarkan", read: "dibaca", seen: "dilihat", sailed: "berlayar", applied: "diajukan",
};
const DATE_WORD = new RegExp(`\\b(${Object.keys(DATE_WORDS).sort((a, b) => b.length - a.length).join("|")})\\b`, "gi");
/** Day, month and year come in the same order in both languages, so a date is translated word by word. */
export function dateInIndonesian(text: string) {
  return text.replace(/\b(\d{3}0)s\b/g, "$1-an").replace(/\bfor (\d+) years?\b/gi, "selama $1 tahun")
    .replace(DATE_WORD, (w, _, at: number) => { const to = DATE_WORDS[w.toLowerCase()]; return at === 0 && /^[A-Z]/.test(w) ? to[0].toUpperCase() + to.slice(1) : to; });
}
/** Is anything in this date still English? */
export const dateIsKnown = (text: string) => !(text.replace(DATE_WORD, "").replace(/\bfor \d+ years?\b|\b\d{4}s\b/gi, "").match(/[A-Za-z]{2,}/));

// Sentences the database puts together from names and dates: see 0013 to 0017 in supabase/migrations.
const all = (names: string) => names.replace(/ and others$/, " dan lainnya").replace(/ and /g, " dan ");
const MONTH = "(?:January|February|March|April|May|June|July|August|September|October|November|December)";
const D = `(?:about )?(?:\\d{1,2} )?(?:${MONTH} )?\\d{4}|(?:about )?(?:\\d{1,2} )?${MONTH}`;
const KIND: Words = { Photo: "Foto", Letter: "Surat", Certificate: "Akta", "Newspaper cutting": "Guntingan koran", Obituary: "Berita duka", "Military paper": "Surat militer", "Immigration paper": "Surat imigrasi", Census: "Sensus", Paper: "Dokumen", Recording: "Rekaman" };
const EVENT: Words = { birth: "kelahiran", death: "kematian", "birth name": "nama lahir" };
const sub = (text: string): string => phraseInIndonesian(text) ?? text;
const RULES: [RegExp, (...m: string[]) => string][] = [
  [new RegExp(`^(.+?) (was born|died)(?: (?:on |in )?(${D}))?(?: in (\\p{Lu}[^.]*))?$`, "u"), (who, did, when, where) => `${who} ${did === "died" ? "meninggal" : "lahir"}${when ? ` pada ${dateInIndonesian(when)}` : ""}${where ? ` di ${where}` : ""}`],
  [/^(.+) has died$/, (who) => `${who} sudah meninggal`],
  [/^(.+)’s name is also written (.+)$/, (who, n) => `Nama ${who} juga ditulis ${n}`],
  [/^(.+) is also known as (.+)$/, (who, n) => `${who} juga dikenal sebagai ${n}`],
  [/^(.+) and (.+) were married, and have divorced$/, (a, b) => `${a} dan ${b} pernah menikah, lalu bercerai`],
  [/^(.+) and (.+) are married, and didn’t divorce$/, (a, b) => `${a} dan ${b} menikah, dan tidak bercerai`],
  [/^(.+) and (.+) never married$/, (a, b) => `${a} dan ${b} tidak pernah menikah`],
  [new RegExp(`^(.+) and (.+?) divorced(?: (?:on |in )?(${D}))?$`), (a, b, when) => `${a} dan ${b} bercerai${when ? ` pada ${dateInIndonesian(when)}` : ""}`],
  [/^(.+) and (.+) are the same person(?:\n\nHow they know: ([^]+))?$/, (a, b, how) => `${a} dan ${b} adalah orang yang sama${how ? `\n\nTahu dari: ${how}` : ""}`],
  [/^Suggested that (.+) and (.+) are the same person$/, (a, b) => `Menyarankan bahwa ${a} dan ${b} adalah orang yang sama`],
  [/^Joined (.+) and (.+) into one person$/, (a, b) => `Menggabungkan ${a} dan ${b} jadi satu orang`],
  [/^Said (.+) and (.+) are two different people$/, (a, b) => `Menyebut ${a} dan ${b} dua orang yang berbeda`],
  [/^They’re marked as two different people in “(.+)”\. If that’s wrong, fix the photo first\.$/, (title) => `Mereka ditandai sebagai dua orang yang berbeda di “${sub(title)}”. Kalau itu salah, perbaiki fotonya dulu.`],
  [/^(.+) and (.+) are two different people$/, (a, b) => `${a} dan ${b} adalah dua orang yang berbeda`],
  [/^(.+) and (.+) were mixed up here, and nobody has said yet how both belong$/, (a, b) => `${a} dan ${b} sempat tercampur di sini, dan belum ada yang menjelaskan hubungan keduanya dengan keluarga`],
  [/^Are (.+) and (.+) the same person\?$/, (a, b) => `Apakah ${a} dan ${b} orang yang sama?`],
  [/^Split (.+) off from (.+)$/, (a, b) => `Memisahkan ${a} dari ${b}`],
  [/^What happened to the marriage of (.+) and (.+)\?$/, (a, b) => `Bagaimana pernikahan ${a} dan ${b}?`],
  [/^(\S.{0,80}) and (\S.{0,80}) married$/, (a, b) => `${a} dan ${b} menikah`],
  [/^(.+) and (.+) are a couple$/, (a, b) => `${a} dan ${b} adalah pasangan`],
  [/^(\S.{0,80}) is a parent of (\S.{0,80}[^.])$/, (a, b) => `${a} adalah orang tua ${b}`],
  [/^(\S.{0,120}?) isn’t a parent of (\S.{0,120}?)(?:\. It was (.+))?$/, (a, b, c) => `${a} bukan orang tua ${b}${c ? `. Yang benar: ${c === "someone whose name they don’t know" ? "orang lain yang namanya belum diketahui" : c}` : ""}`],
  [/^Is (.+) a parent of (.+)\?$/, (a, b) => `Apakah ${a} orang tua ${b}?`],
  [/^(.+) already has two parents here\. If one is wrong, use “Fix a parent” on their page\.$/, (who) => `${who} sudah punya dua orang tua di sini. Kalau ada yang salah, pakai “Perbaiki orang tua” di halamannya.`],
  [/^(\S.{0,80}) is a brother or sister of (\S.{0,80}[^.])$/, (a, b) => `${a} adalah saudara kandung ${b}`],
  [/^(\S.{0,80}) is a child of (\S.{0,80}[^.])$/, (a, b) => `${a} adalah anak ${b}`],
  [/^(\S.{0,80}) is a friend of (\S.{0,80}[^.])$/, (a, b) => `${a} adalah teman ${b}`],
  [/^(\S.{0,80}) is like an aunt or uncle to (\S.{0,80}[^.])$/, (a, b) => `${a} sudah seperti om atau tante bagi ${b}`],
  [/^(\S.{0,80}) is a godparent of (\S.{0,80}[^.])$/, (a, b) => `${a} adalah wali baptis ${b}`],
  [/^(\S.{0,80}) is a neighbour of (\S.{0,80}[^.])$/, (a, b) => `${a} adalah tetangga ${b}`],
  [/^(\S.{0,80}) is family of (\S.{0,80}), but nobody has said how yet$/, (a, b) => `${a} adalah keluarga ${b}, tapi belum ada yang tahu hubungannya`],
  [/^(.+) was about (\d+)$/, (who, age) => `${who} berumur sekitar ${age} tahun`],
  [/^(.+) told us in the app on ([^.]+)\.(?: How they know: ([^]+)\.)? No record checked yet\.$/, (who, when, how) => `${who} memberi tahu kami di aplikasi pada ${dateInIndonesian(when)}.${how ? ` Tahu dari: ${how}.` : ""} Belum dicocokkan dengan catatan resmi.`],
  [/^What (.+?) told us about (.+)$/, (who, what) => `Cerita ${who} tentang ${sub(what)}`],
  [/^the (birth name|birth|death) of (.+)$/, (what, who) => `${EVENT[what]} ${who}`],
  [/^“(.+)”$/, (title) => `“${sub(title)}”`],
  [/^[Aa] memory of (.+)$/, (who) => `Kenangan tentang ${all(who)}`],
  [new RegExp(`^(${Object.keys(KIND).join("|")}) (?:of|about) (.+)$`), (kind, who) => `${KIND[kind]} ${kind === "Photo" ? "" : "tentang "}${all(who)}`],
  [new RegExp(`^(${Object.keys(KIND).join("|")}) added by (.+)$`), (kind, who) => `${KIND[kind]} yang ditambahkan ${who}`],
  [/^(.+), family memory(?:, written down by (.+))? in the app on (.+)\.$/, (who, by, when) => `${who}, kenangan keluarga${by ? `, dicatat oleh ${by}` : ""} di aplikasi pada ${dateInIndonesian(when)}.`],
  [/^(.+), family knowledge, told in the app on (.+)\.$/, (who, when) => `${who}, pengetahuan keluarga, disampaikan di aplikasi pada ${dateInIndonesian(when)}.`],
  [/^(Photo|Paper|Recording) added in the app by (.+), (\d.+)\.$/, (kind, who, when) => `${KIND[kind]} ditambahkan di aplikasi oleh ${who}, ${dateInIndonesian(when)}.`],
  [/^Do you know when (.+) was born\? Even the decade helps\.$/, (who) => `Tahukah Anda kapan ${who} lahir? Perkiraan dekadenya saja sudah membantu.`],
  [/^What was (.+)’s name at birth\?$/, (who) => `Siapa nama ${who} saat lahir?`],
  [/^What’s not right about (.+)\?$/, (who) => `Apa yang salah tentang ${who}?`],
  [/^(When|Where|When and where) was (.+) born\?$/, (q, who) => `${q === "When" ? "Kapan" : q === "Where" ? "Di mana" : "Kapan dan di mana"} ${who} lahir?`],
  [/^(When|Where|When and where) did (.+) die\?$/, (q, who) => `${q === "When" ? "Kapan" : q === "Where" ? "Di mana" : "Kapan dan di mana"} ${who} meninggal?`],
  [/^(.+)’s other parent$/, (who) => `Orang tua ${who} yang lain`],
  [/^(.+)’s parents$/, (who) => `Orang tua ${who}`],
  // What changed
  [/^Undid: ([^]+)$/, (note) => `Dibatalkan: ${sub(note)}`],
  [/^Put back: ([^]+)$/, (note) => `Dikembalikan: ${sub(note)}`],
  [/^Chose a picture for (.+)$/, (who) => `Memilih foto untuk ${who}`],
  [/^Added pages to “(.+)”$/, (title) => `Menambahkan halaman ke “${sub(title)}”`],
  [/^Replaced a picture in “(.+)”$/, (title) => `Mengganti foto di “${sub(title)}”`],
  [/^Removed “(.+)”$/, (title) => `Menghapus “${sub(title)}”`],
  [/^Removed a picture from “(.+)”$/, (title) => `Menghapus satu foto dari “${sub(title)}”`],
  [/^Added a file to “(.+)”$/, (title) => `Menambahkan berkas ke “${sub(title)}”`],
  [/^A talk with (.+)$/, (who) => `Obrolan dengan ${all(who)}`],
  [/^Stories told by (.+)$/, (who) => `Cerita dari ${who}`],
  [/^Added “(.+)”$/, (title) => `Menambahkan “${sub(title)}”`],
  [/^(.+) has another answer for the (birth name|birth|death) of (.+)$/, (who, what, whom) => `${who} punya jawaban lain tentang ${EVENT[what]} ${whom}`],
  [/^(Added|Changed) the (birth|death) of (.+)$/, (did, what, who) => `${did === "Added" ? "Menambahkan" : "Mengubah"} data ${EVENT[what]} ${who}`],
  [/^Changed the name (.+) to (.+)$/, (from, to) => `Mengubah nama ${from} menjadi ${to}`],
  [/^Added a name for (.+): (.+)$/, (who, n) => `Menambahkan nama untuk ${who}: ${n}`],
  [/^(Added|Linked) (.+), a (parent|brother or sister|partner|child) of (.+)$/, (did, who, how, whom) => `${did === "Added" ? "Menambahkan" : "Menghubungkan"} ${who}, ${({ parent: "orang tua", "brother or sister": "saudara kandung", partner: "pasangan", child: "anak" } as Words)[how]} ${whom}`],
  [/^Took (.+) away as a parent of (.+)$/, (a, b) => `Menghapus ${a} sebagai orang tua ${b}`],
  [/^Changed a parent of (.+) from (.+) to (.+)$/, (who, from, to) => `Mengubah orang tua ${who} dari ${from} menjadi ${to}`],
  [/^Marked (.+) and (.+) as (divorced|married|never married)$/, (a, b, as) => `Menandai ${a} dan ${b} ${as === "divorced" ? "sudah bercerai" : as === "married" ? "menikah" : "tidak pernah menikah"}`],
  [/^Changed when (.+) and (.+) divorced$/, (a, b) => `Mengubah kapan ${a} dan ${b} bercerai`],
  [/^Said something’s not right about (.+)$/, (who) => `Melaporkan ada yang salah tentang ${who}`],
  [/^Took the family’s answer: ([^]+)$/, (said) => `Memakai jawaban keluarga: ${sub(said)}`],
  [/^Kept what the record says: ([^]+)$/, (was) => `Tetap memakai isi catatan: ${sub(was)}`],
  [/^Dealt with: ([^]+)$/, (q) => `Sudah ditangani: ${sub(q)}`],
  [/^Said (.+) is in “(.+)”$/, (who, title) => `Menyebut ${who} ada di “${sub(title)}”`],
  [/^Marked where (.+) is in “(.+)”$/, (who, title) => `Menandai letak ${who} di “${sub(title)}”`],
  [/^Said (.+) isn’t in “(.+)”$/, (who, title) => `Menyebut ${who} tidak ada di “${sub(title)}”`],
  [/^Said who is in “(.+)”$/, (title) => `Menyebut siapa saja di “${sub(title)}”`],
  [/^Said when “(.+)” was taken$/, (title) => `Menyebut kapan “${sub(title)}” diambil`],
  [/^Asked the family when “(.+)” was taken$/, (title) => `Bertanya ke keluarga kapan “${sub(title)}” diambil`],
  [/^Wrote down a memory of (.+)$/, (who) => `Mencatat kenangan tentang ${all(who)}`],
  [/^Changed the words of a memory of (.+)$/, (who) => `Mengubah kata-kata kenangan tentang ${all(who)}`],
  [/^(Answered|Didn’t know|Passed on): ([^]+)$/, (did, q) => `${did === "Answered" ? "Dijawab" : did === "Passed on" ? "Diteruskan" : "Tidak tahu"}: ${sub(q)}`],
  [/^Part of this was changed again later: “([^]+)”\. Undo that one first\.$/, (note) => `Sebagian dari ini sudah diubah lagi: “${sub(note)}”. Batalkan yang itu dulu.`],
];
export function phraseInIndonesian(text: string): string | null {
  for (const [rule, make] of RULES) { const m = text.match(rule); if (m) return make(...m.slice(1)); }
  return null;
}

const INDONESIAN = /\b(yang|dan|di|ke|dari|dengan|untuk|tidak|bukan|adalah|ini|itu|saya|aku|kami|kita|dia|beliau|mereka|pada|waktu|sudah|belum|masih|pernah|sering|suka|juga|karena|kalau|anak|ibu|bapak|ayah|mami|papi|oma|opa|nenek|kakek|kakak|adik|tante|rumah|lahir|meninggal|menikah|tinggal|tahun|kata|cerita|orang|dulu|sekali|saat|ketika|foto|surat|nama|ada|akan|bisa|sama|tapi|tetapi|atau|oleh|dalam)\b|\b\p{L}{3,}nya\b/giu;
const ENGLISH = /\b(the|and|of|to|in|is|was|were|are|a|an|he|she|it|they|we|his|her|with|for|from|on|at|by|not|that|this|told|as|had|has|have|but|or|when|who|be|i|my)\b/gi;
/** Good enough to flag what someone wrote in Indonesian, so it gets put into English and read. */
export function looksIndonesian(text: string | null | undefined) {
  if (!text) return false;
  const words = text.replace(/\n\nHow they know: /g, " "), found = words.match(INDONESIAN)?.length ?? 0;
  return found > 0 && found > (words.match(ENGLISH)?.length ?? 0);
}
