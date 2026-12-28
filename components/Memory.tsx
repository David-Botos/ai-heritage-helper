"use client";
import { useT } from "@/components/Lang";
import { useEffect, useState, useTransition } from "react";
import { saveFamily } from "@/app/add/actions";
import { Problem } from "./Problem";
import { forget, hold, kept } from "@/lib/kept";
import { whyNot } from "@/lib/stale";
import { FIELD } from "./Suggest";
import { Undo } from "./Undo";

/** A memory in the words it was told in. Whoever wrote it down, or the owner, can correct it. */
export function Memory({ id, text, translation, by, canEdit }: { id: string; text: string; translation?: string | null; by: string; canEdit: boolean }) {
  const t = useT();
  const key = `reword:${id}`;
  const [draft, write] = useState<string | null>(null), [error, setError] = useState(""), [saved, setSaved] = useState<number | null>(null);
  const [busy, begin] = useTransition();
  const setDraft = (now: string | null) => { write(now); if (now === null) forget(key); else hold(key, now); };
  useEffect(() => { if (canEdit) write(kept(key)); }, [key, canEdit]);
  const save = () => begin(async () => {
    const r = await saveFamily({ do: "reword", document: id, text: draft ?? "", seen: text }).catch((e) => ({ save: null, error: whyNot(e, t, t("That wasn’t saved. Check your connection and try again. What you typed is still here.")) }));
    setError(r.error ?? "");
    if (!r.error) { setDraft(null); setSaved(r.save); }
  });
  return (
    <figure className="rounded-2xl bg-paper p-5 text-ink">
      {draft === null ? <blockquote className="whitespace-pre-line break-words font-read text-lg leading-relaxed">{text}</blockquote>
        : <textarea aria-label={t("The memory")} value={draft} rows={6} maxLength={10000} onChange={(e) => setDraft(e.target.value)} className={`${FIELD} py-2 font-read text-lg`} />}
      {translation && draft === null && <div className="mt-3 border-t-2 border-moss/25 pt-3"><p className="text-sm font-semibold text-fern">{t("In English")}</p><p className="whitespace-pre-line break-words font-read text-lg leading-relaxed">{translation}</p></div>}
      <figcaption className="mt-2 flex flex-wrap items-center justify-between gap-2 text-fern">{t("Told by {name}", { name: by })}
        {canEdit && draft === null && <button type="button" onClick={() => { setDraft(text); setSaved(null); }} className="min-h-11 px-2 font-semibold underline underline-offset-4">{t("Fix the words")}</button>}</figcaption>
      {draft !== null && <div className="mt-2 flex gap-2"><button type="button" disabled={busy || !draft.trim()} onClick={save} className="min-h-12 flex-1 rounded-full bg-ink px-5 font-semibold text-paper disabled:opacity-60">{busy ? t("Saving…") : t("Save")}</button><button type="button" onClick={() => { setDraft(null); setError(""); }} className="min-h-12 rounded-full border-2 border-ink px-5 font-semibold">{t("Cancel")}</button></div>}
      <Problem error={error} />
      {saved !== null && <Undo key={saved} save={saved} />}
    </figure>
  );
}
