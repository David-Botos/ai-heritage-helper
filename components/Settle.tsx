"use client";
import { useT } from "@/components/Lang";
import Link from "next/link";
import { useState, useTransition } from "react";
import { saveEdit } from "@/app/people/actions";
import type { Question } from "@/lib/types";
import { Problem } from "./Problem";
import { whyNot } from "@/lib/stale";
import { Undo } from "./Undo";

/** Questions still open. The owner settles them; whoever asked can see they’re waiting. A settled one stays until the page is left, with Undo. */
export function Settle({ questions, isOwner }: { questions: Question[]; isOwner: boolean }) {
  const t = useT();
  const [settled, setSettled] = useState<{ q: Question; save: number; at: number }[]>([]);
  const list = [...questions];
  for (const s of settled) if (!list.some((q) => q.id === s.q.id)) list.splice(Math.min(s.at, list.length), 0, s.q);
  if (!list.length) return null;
  return (
    <section className="mt-6"><h2 className="text-2xl font-bold">{isOwner ? t("Needs your answer") : t("Waiting to be settled")}</h2>
      <ul className="mt-3 space-y-3">{list.map((q, at) => {
        const done = questions.some((x) => x.id === q.id) ? undefined : settled.find((s) => s.q.id === q.id);
        return <One key={q.id} q={q} isOwner={isOwner} save={done?.save ?? null} onSettled={(save) => setSettled((all) => [...all.filter((s) => s.q.id !== q.id), { q, save, at }])} />;
      })}</ul>
    </section>
  );
}

function One({ q, isOwner, save, onSettled }: { q: Question; isOwner: boolean; save: number | null; onSettled: (save: number) => void }) {
  const t = useT();
  const [error, setError] = useState("");
  const [busy, begin] = useTransition();
  const answer = (a: "kept" | "taken" | "done") => begin(async () => {
    const r = await saveEdit({ do: "settle", question: q.id, answer: a }).catch((e) => ({ save: null, error: whyNot(e, t, t("That wasn’t saved. Check your connection and try again.")) }));
    setError(r.error ?? "");
    if (r.save !== null) onSettled(r.save);
  });
  const button = "min-h-12 w-full rounded-full px-4 font-semibold disabled:opacity-60";
  return (
    <li className="rounded-2xl bg-paper p-4 text-ink">
      <h3 className="text-lg font-bold leading-snug"><Link href={`/people/${q.person_id}`} className="underline decoration-moss/50 underline-offset-4">{q.question}</Link></h3>
      <dl className="mt-3 space-y-2">
        {q.was && <div className="rounded-xl bg-moss/10 p-3"><dt className="text-sm font-semibold text-fern">{t("The tree says, from a record")}</dt><dd>{q.was}</dd></div>}
        <div className="rounded-xl bg-leaf/50 p-3"><dt className="text-sm font-semibold text-fern">{q.who === null ? t("You say") : t("{name} says", { name: q.who })}</dt><dd className="whitespace-pre-line break-words">{q.said}</dd></div>
      </dl>
      {save !== null ? <><p className="mt-3 font-semibold">{t("Settled.")}</p><Undo key={save} save={save} /></> : isOwner && (
        <div className="mt-3 space-y-2">
          {q.kind === "which" ? <>
            <button type="button" disabled={busy} onClick={() => answer("kept")} className={`${button} bg-ink text-paper`}>{t("Keep what the record says")}</button>
            <button type="button" disabled={busy} onClick={() => answer("taken")} className={`${button} border-2 border-ink`}>{q.who === null ? t("Use my answer") : t("Use {name}’s answer", { name: q.who.split(" ")[0] })}</button>
          </> : q.kind === "same" ? <Link href={`/people/${q.person_id}/same/${q.other_id}`} className={`${button} flex items-center justify-center bg-ink text-paper`}>{t("Look at them side by side")}</Link>
          : <button type="button" disabled={busy} onClick={() => answer("done")} className={`${button} bg-ink text-paper`}>{t("I’ve dealt with this")}</button>}
        </div>
      )}
      <Problem error={error} />
    </li>
  );
}
