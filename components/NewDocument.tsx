"use client";
import { useT } from "@/components/Lang";
import { mark } from "@/lib/i18n";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { DateParts } from "@/lib/dates";
import { browserClient } from "@/lib/supabase-browser";
import type { Editing } from "@/lib/types";
import { takenOn } from "@/lib/taken";
import { PDF, PICTURES, problemWith, sendPictures } from "@/lib/upload";
import { Chips, DateFields, numberOf, People, SAVE } from "./Fields";
import { FIELD, Suggest } from "./Suggest";

const KINDS = [["photo", mark("Photo")], ["letter", mark("Letter")], ["certificate", mark("Certificate")], ["newspaper", mark("Newspaper")], ["other", mark("Something else")]] as const;
type Kind = (typeof KINDS)[number][0];

/** One photo or paper, from the phone. Everything but the picture is optional: the research helper asks for the rest. */
export function NewDocument({ people, places, about }: { people: Editing["people"]; places: Editing["places"]; about: { id: string; name: string }[] }) {
  const t = useT();
  const router = useRouter();
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [kind, setKind] = useState<Kind>("photo");
  const [title, setTitle] = useState("");
  const [who, setWho] = useState(about);
  const [date, setDate] = useState<DateParts>({ day: "", month: "", year: "", about: false });
  const [place, setPlace] = useState<{ id: string | null; name: string }>({ id: null, name: "" });
  const [unsure, setUnsure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  // Once the document exists, trying again only sends the pictures that are left.
  const made = useRef<{ document: string; save: number } | null>(null);
  const [started, setStarted] = useState<string | null>(null);
  useEffect(() => {
    const urls = files.filter((f) => f.type.startsWith("image/")).map((f) => URL.createObjectURL(f));
    setPreviews(urls);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [files]);

  const choose = (list: File[]) => {
    const wrong = list.map((f) => problemWith(f, t)).find(Boolean);
    setError(wrong ?? "");
    if (!wrong && list.length) setFiles(list);
  };
  // On a slow phone someone can choose a picture before this is listening.
  const input = useRef<HTMLInputElement>(null), pdf = useRef<HTMLInputElement>(null);
  useEffect(() => { const early = [input, pdf].find((i) => i.current?.files?.length)?.current?.files; if (early) choose([...early]); }, []);
  const paper = kind !== "photo", photo = !paper && !unsure;
  async function save() {
    setBusy(true); setError(""); setMessage(t("Saving…"));
    try {
      const db = await browserClient(), typed = place.name.trim();
      if (!made.current) {
        // A file that won’t open is found out before anything is saved.
        for (const f of files) if (f.type.startsWith("image/")) (await createImageBitmap(f).catch(() => { throw new Error(t("{file} couldn’t be opened as a picture.", { file: f.name })); })).close();
        const { data, error } = await db.rpc("add_document", {
          p_kind: kind, p_title: title, p_year: numberOf(date.year), p_month: numberOf(date.month), p_day: numberOf(date.day), p_about: date.about,
          p_place: place.id ?? places.find((p) => p.name.toLowerCase() === typed.toLowerCase())?.id ?? null, p_place_name: typed, p_people: who.map((w) => w.id), p_unsure: unsure,
        });
        if (error) throw new Error(error.code === "FT002" ? t.phrase(error.message) : t("That wasn’t saved. Check your connection and try again."));
        made.current = data as { document: string; save: number };
        setStarted(made.current.document);
      }
      const { document, save: set } = made.current, day = photo ? await takenOn(files[0]) : null;
      await sendPictures(db, t, document, files, set, setMessage, ({ left }) => setFiles(left));
      // Who’s in a photo and when it was taken come next, one question at a time.
      router.push(photo ? `/documents/${document}/who?save=${set}${day ? `&taken=${day}` : ""}` : `/documents/${document}?new=${set}`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Something went wrong. Try again."));
      setMessage("");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(); }} className="mt-2 space-y-5 rounded-3xl bg-paper p-5 text-ink">
      <h1 className="text-3xl font-bold leading-tight text-balance">{t("Add a photo or document")}</h1>
      {previews.length > 0 && <ul className="flex gap-2 overflow-x-auto">{previews.map((u) => (
        // eslint-disable-next-line @next/next/no-img-element
        <li key={u} className="shrink-0"><img src={u} alt="" className="h-40 w-auto rounded-xl bg-moss" /></li>
      ))}</ul>}
      {files.length > previews.length && <p>{files.filter((f) => !f.type.startsWith("image/")).map((f) => f.name).join(", ")}</p>}
      {!started && <div>
        <label className={`relative flex min-h-14 cursor-pointer items-center justify-center rounded-2xl px-5 font-semibold focus-within:outline-2 focus-within:outline-offset-4 focus-within:outline-coral ${files.length ? "border-2 border-ink" : "border-2 border-dashed border-moss bg-leaf/50"}`}>
          {files.length ? t("Choose different ones") : t("Choose photos")}
          <input ref={input} type="file" accept={PICTURES} multiple disabled={busy} className="sr-only" onChange={(e) => { choose([...(e.target.files ?? [])]); e.target.value = ""; }} />
        </label>
        <label className="relative mt-2 flex min-h-11 cursor-pointer items-center justify-center font-semibold underline underline-offset-4 focus-within:outline-2 focus-within:outline-coral">
          {t("Choose a PDF")}
          <input ref={pdf} type="file" accept={PDF} multiple disabled={busy} className="sr-only" onChange={(e) => { choose([...(e.target.files ?? [])]); e.target.value = ""; }} />
        </label>
      </div>}
      {files.length > 1 && !started && <p className="text-sm text-fern">{t("These are saved together as pages of one thing, such as a letter, or a photo’s front and back. Add separate photos one at a time.")}</p>}
      {files.length > 0 && !started && <>
        <Chips label={t("What is it?")} options={KINDS} value={kind} set={setKind} />
        {!photo && <People label={paper ? t("Who is it about?") : t("Who’s in it?")} people={people} chosen={who} set={setWho} />}
        <details className="rounded-2xl border-2 border-moss/40 px-3"><summary className="flex min-h-12 cursor-pointer items-center font-semibold">{photo ? t("Where, and a title (optional)") : t("When, where and a title (optional)")}</summary>
          <div className="space-y-4 pb-4">
            {!photo && <DateFields date={date} set={setDate} />}
            <Suggest label={t("Where?")} hint={t("A town and its country or state, or just the country")} title={t("Already in the tree. Is it one of these?")} value={place.name} picked={place.id} options={places} onType={(name) => setPlace({ id: null, name })} onPick={setPlace} />
            <label className="block font-semibold">{t("Title")}<input value={title} maxLength={200} placeholder={paper ? t("Letter from the farm") : t("At the beach")} autoComplete="off" onChange={(e) => setTitle(e.target.value)} className={`${FIELD} font-normal`} /></label>
          </div>
        </details>
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={unsure} onChange={(e) => setUnsure(e.target.checked)} className="size-6 shrink-0 accent-moss" />{t("I’m not sure it’s our family")}</label>
      </>}
      {files.length > 0 && <button disabled={busy} className={SAVE}>{busy ? message : started ? t("Send the rest") : photo ? t("Save, then say who’s in it") : t("Save")}</button>}
      {error && <p role="alert" className="font-semibold text-[#9c2f12]">{error}</p>}
      {started && !busy && <Link href={`/documents/${started}`} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{t("Open what’s saved so far")}</Link>}
    </form>
  );
}
