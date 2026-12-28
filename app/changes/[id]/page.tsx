import { getT } from "@/lib/lang";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Face } from "@/components/Face";
import { Undo } from "@/components/Undo";
import { loadSave, type Line } from "@/lib/history";
import { requireMember } from "@/lib/supabase-server";

export default async function ChangePage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  const id = Number((await params).id);
  const { db, canEdit, userId } = await requireMember();
  if (!canEdit || !Number.isSafeInteger(id) || id < 1) notFound();
  const found = await loadSave(db, t, userId, id);
  if (!found) notFound();
  const { save, changes, more, ties, said } = found, FEW = 8, rest = Math.max(0, said.length - FEW) + more, total = changes.length + more + ties;
  const value = (v: string | null, l: Line) => (v === null ? t("Nothing") : l.face ? <Face src={v} size={72} /> : v);
  return (
    <main className="mx-auto max-w-2xl space-y-6 p-4 pb-16 pt-[max(1rem,env(safe-area-inset-top))]">
      <Link href="/changes" className="inline-flex min-h-11 items-center font-semibold text-leaf">← {t("What changed")}</Link>
      <header>
        {!save.undoneBy && <p className="font-semibold text-leaf">✓ {t("Already saved. Nothing for you to do.")}</p>}
        <h1 className="mt-2 font-read text-xl leading-snug">{save.note}</h1>
        <p className="mt-1 text-sm text-leaf">{save.who}, {save.when}</p>
      </header>
      {save.undoneBy && (
        <p className="rounded-2xl border-2 border-dashed border-leaf p-4">
          {save.isUndo ? t("The change has been put back since.") : <>{t("This has been undone.")} <Link href={`/changes/${save.undoneBy}`} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{t("See the undo, or put it back")}</Link></>}
        </p>
      )}
      {/* Plain text, not cards: a card is something to act on. */}
      <section>
        <h2 className="font-semibold text-leaf">{t("What was done")}</h2>
        <ul className="mt-1 list-disc space-y-1 pl-5">{said.slice(0, FEW).map((s) => <li key={s.text} className="break-words leading-snug">{s.text}{s.times > 1 && ` (${t("{n} times", { n: s.times })})`}</li>)}</ul>
        {rest > 0 && <p className="mt-1 pl-5 text-leaf">{t("And {n} more.", { n: rest })}</p>}
      </section>
      <details>
        <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-leaf underline underline-offset-4">{t("Show the details")}</summary>
        <ul className="divide-y divide-moss border-y border-moss">{changes.map((c) => (
          <li key={c.id} className="py-3">
            <p className="break-words leading-snug">{c.what}</p>
            {c.lines.map((l) => <dl key={l.label} className="mt-2 border-l-2 border-moss pl-3"><dt className="text-sm font-semibold text-leaf">{l.label}</dt><dd className="mt-1 whitespace-pre-line break-words text-leaf"><span className="text-sm">{t("Before")}: </span>{value(l.before, l)}</dd><dd className="mt-1 whitespace-pre-line break-words"><span className="text-sm text-leaf">{t("Now")}: </span>{value(l.after, l)}</dd></dl>)}
          </li>
        ))}</ul>
        {ties > 0 && <p className="mt-3 text-leaf">{ties === 1 ? t("And 1 link that ties these together.") : t("And {n} links that tie these together.", { n: ties })}</p>}
        {more > 0 && <p className="mt-3 text-leaf">{t("And {n} more.", { n: more })}</p>}
      </details>
      {save.canUndo && (save.isUndo
        ? <Undo key="back" quiet save={save.id} label={t("Put it back")} done={t("It’s back.")} />
        : <Undo key="undo" quiet save={save.id} label={t("Something wrong? Undo this")} sure={t("Undo this")} ask={total > 1 ? t("This puts back everything here as it was before, all {n} changes together.", { n: total }) : t("This puts back everything here as it was before.")} />)}
    </main>
  );
}
