import { localize } from "@/lib/translate";
import { getT } from "@/lib/lang";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Settle } from "@/components/Settle";
import { loadQuestions, loadSaves } from "@/lib/history";
import { requireMember } from "@/lib/supabase-server";

export default async function Changes({ searchParams }: { searchParams: Promise<{ before?: string | string[] }> }) {
  const t = await getT();
  const { db, canEdit, isOwner, userId } = await requireMember();
  if (!canEdit) notFound();
  const before = Number((await searchParams).before);
  const from = Number.isSafeInteger(before) && before > 0 ? before : null;
  const [{ saves, older }, questions] = await Promise.all([loadSaves(db, t, userId, from), from ? [] : loadQuestions(db, t, userId).then((q) => localize(db, t, q))]);
  const days = [...Map.groupBy(saves, (s) => s.when)];
  return (
    <main className="mx-auto max-w-2xl p-4 pb-16 pt-[max(1rem,env(safe-area-inset-top))]">
      <Link href="/documents" className="inline-flex min-h-11 items-center font-semibold text-leaf">← {t("Documents")}</Link>
      <h1 className="mt-4 text-4xl font-bold">{t("What changed")}</h1>
      <p className="mt-3 font-read text-lg">{isOwner ? t("A record of everything anyone has saved.") : t("A record of everything you’ve saved.")} {t("It’s all done already, so there’s nothing you need to do here.")}{questions.length > 0 && isOwner && ` ${t("Except this:")}`}</p>
      <Settle questions={questions} isOwner={isOwner} />
      {/* Plain lines, not cards: a card is something to act on. */}
      {days.map(([day, list]) => (
        <section key={day} className="mt-8"><h2 className="text-sm font-semibold text-leaf">{day}</h2>
          <ul className="mt-1 divide-y divide-moss border-y border-moss">{list.map((s) => (
            <li key={s.id}><Link href={`/changes/${s.id}`} className="flex min-h-12 items-center gap-3 py-3">
              <span className="min-w-0 flex-1"><span className={`line-clamp-3 leading-snug ${s.undoneBy ? "text-leaf line-through" : ""}`}>{s.note}</span><span className="mt-0.5 block text-sm text-leaf">{s.who}{s.undoneBy && `. ${t("Undone")}`}</span></span>
              <span aria-hidden className="text-2xl leading-none text-leaf">›</span>
            </Link></li>
          ))}</ul>
        </section>
      ))}
      {saves.length === 0 && <p className="mt-6">{t("Nothing yet.")}</p>}
      {older && <Link href={`/changes?before=${older}`} className="mt-6 flex min-h-12 items-center justify-center rounded-full border-2 border-leaf px-5 font-semibold">{t("Older changes")}</Link>}
    </main>
  );
}
