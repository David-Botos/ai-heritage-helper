"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "@/components/Lang";
import { browserClient } from "@/lib/supabase-browser";
import { dropTake, leftTakes } from "@/lib/takes";
import { fileName, RECORDING, TOPICS, unknownAbout } from "@/lib/talk";
import type { Editing } from "@/lib/types";
import { problemWithAny, sendFiles } from "@/lib/upload";
import { People, SAVE } from "./Fields";
import { Recorder, type Phase, type Taken } from "./Recorder";
import { FIELD } from "./Suggest";

type Who = { id: string; name: string };
type Mode = "with" | "alone";
const KEPT = "talk"; // what’s been typed and ticked, in case the phone closes the page during a long talk
const CARD = "rounded-3xl bg-paper p-5 text-ink";

export function Talk({ people, light, me, about, asked }: { people: Editing["people"]; light: Parameters<typeof unknownAbout>[2]; me: string | null; about: Who | null; asked: { person: string; question: string }[] }) {
  const t = useT();
  const router = useRouter();
  const [mode, setMode] = useState<Mode | null>(about ? "with" : null);
  const [who, setWho] = useState<Who[]>(about ? [about] : []);
  const [other, setOther] = useState("");
  const [covered, setCovered] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [at, setAt] = useState(0);
  const [saved, setSaved] = useState(0);
  const [phase, setPhase] = useState<Phase>("ready");
  const [found, setFound] = useState(false);
  // Which files were recorded in the page, so the phone’s own copy can go once they’re sent.
  const takes = useRef(new Map<File, string>());
  const holding = phase === "recording" || phase === "taken";
  const [busy, setBusy] = useState<"" | "record" | "send">("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  // Once the document exists, everything else goes to the same one, and trying again sends only what’s left.
  const made = useRef<{ document: string; save: number; at: number } | null>(null);
  const [started, setStarted] = useState<string | null>(null);

  const [read, setRead] = useState(false);
  useEffect(() => {
    try {
      const was = JSON.parse(localStorage.getItem(KEPT) ?? "null");
      if (was && (!about || was.who?.[0]?.id === about.id)) { setMode(was.mode); setWho(was.who); setOther(was.other); setCovered(was.covered); setNotes(was.notes); }
    } catch {}
    setRead(true);
  }, [about]);
  useEffect(() => {
    let here = true;
    void leftTakes().then((list) => {
      if (!here || !list.length) return;
      for (const x of list) takes.current.set(x.file, x.id);
      setFiles((was) => [...list.map((x) => x.file), ...was]);
      setFound(true); setMode((m) => m ?? "with");
    }).catch(() => {});
    return () => { here = false; };
  }, []);
  const sent = (file: File) => { const id = takes.current.get(file); if (id) void dropTake(id).catch(() => {}); };
  useEffect(() => {
    if (!read) return;
    try { if (mode && !started) localStorage.setItem(KEPT, JSON.stringify({ mode, who, other, covered, notes })); } catch {}
  }, [read, mode, who, other, covered, notes, started]);
  const forget = () => { try { localStorage.removeItem(KEPT); } catch {} };
  const unsent = holding || !!busy || files.length > 0;
  useEffect(() => {
    if (!unsent) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsent]);
  const onPhase = useCallback((p: Phase) => setPhase(p), []);

  async function send(list: File[], left: (files: File[]) => void) {
    const db = await browserClient();
    if (!made.current) {
      const { data, error } = await db.rpc("add_talk", { p_alone: mode === "alone", p_people: mode === "alone" ? [] : who.map((w) => w.id), p_with: mode === "alone" ? "" : other });
      if (error) throw new Error(error.code === "FT002" ? t.phrase(error.message) : t("That wasn’t saved. Check your connection and try again."));
      made.current = { ...(data as { document: string; save: number }), at: Date.now() };
      setStarted(made.current.document);
      forget();
    }
    // What’s added much later can’t join the first save any more, so it becomes one of its own.
    await sendFiles(db, t, made.current.document, list, Date.now() - made.current.at < 50 * 60_000 ? made.current.save : null, setMessage, left);
  }
  async function attempt(kind: "record" | "send", run: () => Promise<void>) {
    setBusy(kind); setError(""); setMessage(t("Saving…"));
    try { await run(); return true; } catch (e) { setError(e instanceof Error ? e.message : t("Something went wrong. Try again.")); return false; } finally { setBusy(""); setMessage(""); }
  }
  const saveRecording = (list: Taken[]) => void attempt("record", () => send(list.map((x) => x.file), () => {})).then((ok) => {
    if (!ok) return;
    for (const x of list) void dropTake(x.id).catch(() => {});
    setSaved((n) => n + 1); setAt((n) => n + 1);
  });
  const sendAll = () => void attempt("send", async () => {
    const text = notes.trim(), all = text ? [...files, new File([text], "Notes.txt", { type: "text/plain" })] : files; // not words
    await send(all, (left) => { files.filter((f) => !left.includes(f)).forEach(sent); setFiles(left.filter((f) => files.includes(f))); if (!left.length) setNotes(""); });
  }).then((ok) => { if (ok && made.current) { router.push(`/documents/${made.current.document}?new=${made.current.save}`); router.refresh(); } });
  const choose = (list: File[]) => {
    const wrong = list.map((f) => problemWithAny(f, t)).find(Boolean);
    setError(wrong ?? "");
    if (!wrong) setFiles((was) => [...was, ...list.filter((f) => !was.some((w) => w.name === f.name && w.size === f.size))]);
  };

  if (!mode) return (
    <div className="mt-2 space-y-4">
      <h1 className="text-4xl font-bold leading-tight">{t("Record family stories")}</h1>
      <p className="font-read text-lg">{t("Many things about our family were never written down. A recording keeps them, in the voice of the person who tells it.")}</p>
      {([["with", t("I’m with someone"), t("Talk about anything, in any order. We’ll show what to listen for.")], ["alone", t("I’m on my own"), t("One question at a time. Tap record and tell the story.")]] as const).map(([m, title, text]) => (
        <button key={m} type="button" onClick={() => setMode(m)} className="block w-full rounded-3xl bg-leaf p-5 text-left text-ink"><span className="block text-2xl font-bold">{title}</span><span className="mt-1 block">{text}</span></button>
      ))}
      <p>{t("You can speak any language. Claude listens later, writes it down, and looks for the people in it.")}</p>
    </div>
  );

  const alone = mode === "alone", topic = TOPICS[at % TOPICS.length], subjects = alone ? (me ? [me] : []) : who.map((w) => w.id);
  const unknown = [...new Set([...asked.filter((a) => subjects.includes(a.person)).map((a) => a.question), ...subjects.flatMap((s) => unknownAbout(t, s, light))])].slice(0, 6);
  const gaps = unknown.length > 0 && (
    <section className={CARD}>
      <h2 className="text-xl font-bold">{t("What we’d love to find out")}</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5">{unknown.map((q) => <li key={q}>{q}</li>)}</ul>
      <p className="mt-2 text-fern">{alone ? t("If you know any of these, even a little, tell us that too.") : t("No need to ask these one by one. Listen for them in the stories.")}</p>
    </section>
  );
  const nobody = !alone && !who.length && !other.trim();
  const thanks = saved > 0 && started && <p role="status" className="rounded-2xl bg-pine-deep p-4">{saved === 1 ? t("Your recording is saved. Thank you. Tell another, or stop here.") : t("{n} recordings are saved. Thank you. Tell another, or stop here.", { n: saved })} <Link href={`/documents/${started}?new=${made.current?.save ?? ""}`} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{t("Listen to what’s saved")}</Link></p>;
  const trouble = error && busy !== "send" && !files.length && !notes.trim() && <p role="alert" className="rounded-2xl bg-paper p-4 font-semibold text-[#9c2f12]">{error}</p>;
  const three = (
    <section className="rounded-3xl bg-leaf p-5 text-ink">
      <h2 className="text-xl font-bold">{alone ? t("When you mention someone, tell us three things") : t("When someone new comes up, get three things")}</h2>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-lg"><li>{t("Their name, and any other name they used")}</li><li>{t("How they’re related, and to whom")}</li><li>{t("One place, or roughly when")}</li></ol>
      <p className="mt-2">{alone ? t("That’s often enough for us to find them in old records. “I’m not sure” is useful too. So is how you know: did you see it, or did someone tell you?") : t("That’s often enough for us to find them in old records. “I’m not sure” is useful too. So is how they know: did they see it, or did someone tell them?")}</p>
    </section>
  );
  return (
    <div className="mt-2 space-y-5">
      <div>
        <h1 className="text-3xl font-bold leading-tight text-balance">{alone ? t("Tell your stories") : t("Talk together")}</h1>
        {!started && !holding && !busy && <button type="button" onClick={() => { setMode(alone ? "with" : "alone"); setError(""); }} className="min-h-11 font-semibold text-leaf underline underline-offset-4">{alone ? t("I’m with someone") : t("I’m on my own")}</button>}
      </div>

      {found && files.some((f) => takes.current.has(f)) && <p role="status" className="rounded-2xl bg-coral p-4 font-semibold text-ink">{t("A recording on this phone was never sent. It’s safe.")} <a href="#send" className="inline-flex min-h-11 items-center underline underline-offset-4">{t("Send it now")}</a></p>}
      {alone ? <>
        <section className={CARD}>
          <p className="text-fern">{t("Question {n} of {total}", { n: (at % TOPICS.length) + 1, total: TOPICS.length })}</p>
          <h2 aria-live="polite" className="mt-1 text-2xl font-bold leading-tight text-balance">{t(topic.ask)}</h2>
          <p className="mt-3 font-semibold">{t("If you know, mention:")}</p>
          <ul className="mb-4 mt-1 list-disc space-y-1 pl-5">{topic.listen.map((l) => <li key={l}>{t(l)}</li>)}</ul>
          <Recorder key={at} name={topic.ask} busy={busy === "record"} status={message} onSave={saveRecording} onPhase={onPhase} />
          {!holding && !busy && <button type="button" onClick={() => setAt(at + 1)} className="mt-2 min-h-11 w-full font-semibold underline underline-offset-4">{t("Another question")}</button>}
        </section>
        {thanks}
        {trouble}
        {three}
        {gaps}
      </> : <>
        <section className={`${CARD} space-y-3`}>
          <People label={t("Who are you talking with?")} people={people} chosen={who} set={setWho} />
          <label className="block font-semibold">{t("Someone who isn’t in the tree yet")}<input value={other} maxLength={120} autoComplete="off" autoCapitalize="words" onChange={(e) => setOther(e.target.value)} className={`${FIELD} font-normal`} /></label>
        </section>
        <section className={`${CARD} ${phase === "recording" ? "sticky top-2 z-10 shadow-xl" : ""}`}>
          {phase === "ready" && <>
            <h2 className="text-xl font-bold">{t("Start recording first")}</h2>
            <ol className="mb-4 mt-2 list-decimal space-y-2 pl-5">
              <li>{t("Ask: “May I record this, so the family can keep it?”")}</li>
              <li>{t("Tap record and put the phone between you, away from a TV or fan.")}</li>
              <li>{t("Each say your name first. That tells us whose voice is whose.")}</li>
              <li>{t("Then just talk, for as long as you like. You can look at the ideas below while it records.")}</li>
            </ol>
          </>}
          <Recorder key={at} name={RECORDING} busy={busy === "record"} status={message} blocked={nobody ? t("First say who you talked with, at the top.") : undefined} onSave={saveRecording} onPhase={onPhase} />
          {phase === "ready" && <p className="mt-2 text-fern">{t("Rather use your phone’s own recorder? That works too, and it keeps going with the screen off. Add the file below when you’re done.")}</p>}
        </section>
        {thanks}
        {trouble}
        {gaps}
        {three}
        <section>
          <h2 className="text-2xl font-bold">{t("Things to talk about")}</h2>
          <p className="text-leaf">{t("In any order. Open whatever comes up, and tick it when you’ve talked about it.")}</p>
          <ul className="mt-3 space-y-3">{TOPICS.map((x) => { const done = covered.includes(x.id); return (
            <li key={x.id}><details className="rounded-2xl bg-paper px-4 text-ink">
              <summary className="flex min-h-14 cursor-pointer items-center justify-between gap-3 text-lg font-bold">{t(x.name)}{done && <span className="shrink-0 text-base font-semibold text-fern">✓ {t("Talked about")}</span>}</summary>
              <div className="pb-4">
                <p className="font-read text-lg">“{t(x.ask)}”</p>
                <p className="mt-3 font-semibold">{t("Listen for, or ask:")}</p>
                <ul className="mt-1 list-disc space-y-1 pl-5">{x.listen.map((l) => <li key={l}>{t(l)}</li>)}</ul>
                <p className="mt-2 text-fern">{t(x.why)}</p>
                <label className="mt-2 flex min-h-11 items-center gap-3 font-semibold"><input type="checkbox" checked={done} onChange={() => setCovered(done ? covered.filter((c) => c !== x.id) : [...covered, x.id])} className="size-6 shrink-0 accent-moss" />{t("We talked about this")}</label>
              </div>
            </details></li>
          ); })}</ul>
          <p className="mt-3 text-leaf">{t("If something is painful, leave it. They can always come back to it.")}</p>
        </section>
      </>}

      <section id="send" className={`${CARD} scroll-mt-4 space-y-4`}>
        <h2 className="text-xl font-bold">{alone ? t("Already have a recording?") : t("When you’re done")}</h2>
        <p>{t("Add the recording, a transcript, photos, or any other file. You don’t have to tidy anything up.")}</p>
        <details><summary className="flex min-h-11 cursor-pointer items-center font-semibold underline underline-offset-4">{t("I can’t find the recording")}</summary>
          <ul className="list-disc space-y-1 pl-5"><li>{t("iPhone: open Voice Memos, tap the recording, then the three dots, then “Save to Files”. After that, choose it here.")}</li><li>{t("Android: choose a file here and look under Audio or Recordings. If it isn’t there, open the recorder, press share, and save it to your files.")}</li></ul>
        </details>
        {files.length > 0 && <ul className="space-y-2">{files.map((f) => (
          <li key={f.name + f.size} className="flex items-center justify-between gap-3 rounded-xl bg-leaf/50 pl-3"><span className="min-w-0 break-words">{fileName(t, f.name)}</span><button type="button" disabled={!!busy} onClick={() => { if (takes.current.has(f) && !window.confirm(t("Throw this recording away? It hasn’t been sent."))) return; sent(f); setFiles(files.filter((x) => x !== f)); }} aria-label={t("Leave out {name}", { name: fileName(t, f.name) })} className="size-11 shrink-0 text-2xl">×</button></li>
        ))}</ul>}
        <label className="relative flex min-h-14 cursor-pointer items-center justify-center rounded-2xl border-2 border-dashed border-moss bg-leaf/50 px-5 font-semibold focus-within:outline-2 focus-within:outline-offset-4 focus-within:outline-coral">
          {files.length ? t("Add another file") : t("Choose files")}
          <input type="file" multiple disabled={!!busy} className="sr-only" onChange={(e) => { choose([...(e.target.files ?? [])]); e.target.value = ""; }} />
        </label>
        <label className="block font-semibold">{t("Notes, or a transcript to paste")}<span className="block text-sm font-normal text-fern">{t("New names, who’s related to whom, how to spell something")}</span><textarea value={notes} rows={4} onChange={(e) => setNotes(e.target.value)} className={`${FIELD} py-2 font-normal`} /></label>
        {(files.length > 0 || notes.trim()) && <button type="button" disabled={!!busy || holding || nobody} onClick={sendAll} className={SAVE}>{busy === "send" ? message : t("Send to the family archive")}</button>}
        {(files.length > 0 || notes.trim()) && nobody && <p className="font-semibold">{t("First say who you talked with, at the top.")}</p>}
        {error && (files.length > 0 || notes.trim()) && <p role="alert" className="font-semibold text-[#9c2f12]">{error}</p>}
        <p className="text-sm text-fern">{t("Only the family can hear it.")}</p>
      </section>
    </div>
  );
}
