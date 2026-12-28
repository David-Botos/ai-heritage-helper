import { mark } from "./i18n";

const NAMES: Record<string, string> = {
  newspaper: mark("Newspaper"), photo: mark("Photo"), certificate: mark("Certificate"), census: mark("Census"), military: mark("Military"), immigration: mark("Immigration"),
  letter: mark("Letter"), obituary: mark("Obituary"), interview: mark("Interview"), story: mark("Story"), other: mark("Other"),
};
/** The groups to choose from on the Documents page, in the order they're offered. */
export const KINDS: [string, string][] = [
  ["photo", mark("Photos")], ["certificate", mark("Certificates")], ["census", mark("Censuses")], ["obituary", mark("Obituaries")], ["newspaper", mark("Newspapers")], ["letter", mark("Letters")], ["military", mark("Military")], ["immigration", mark("Immigration")],
  ["interview", mark("Conversations")], ["memory", mark("Memories")], ["story", mark("Stories")], ["other", mark("Other")],
];
/** What a kind of document is called, for t(). */
export const kindName = (kind: string) => NAMES[kind] ?? kind;

const NAMED: Record<string, string> = { birth: mark("Born {name}"), "known as": mark("Known as {name}"), "also known as": mark("Also known as {name}"), "Chinese name": mark("Chinese name {name}"), "Indonesian name": mark("Indonesian name {name}") };
/** How each kind of name is introduced, for t(). */
export const namedAs = (kind: string) => NAMED[kind] ?? mark("Also written as {name}");
