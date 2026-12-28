import { getT } from "@/lib/lang";
import { localize } from "@/lib/translate";
import Link from "next/link";
import { z } from "zod";
import { Removed } from "@/components/RemovePhoto";
import { AddMenu } from "@/components/AddMenu";
import { DocumentList } from "@/components/DocumentList";
import { Nav } from "@/components/Nav";
import { loadDocs, loadEditing } from "@/lib/data";
import { countForYou } from "@/lib/helper";
import { requireMember } from "@/lib/supabase-server";

export default async function Documents({ searchParams }: { searchParams: Promise<{ removed?: string | string[]; photo?: string | string[] }> }) {
  const t = await getT(), { removed, photo } = await searchParams, save = Number(removed);
  const { db, canEdit, isOwner } = await requireMember();
  const [all, forYou, editing] = await Promise.all([loadDocs(db).then((d) => localize(db, t, d)), countForYou(db, { isOwner }), canEdit ? loadEditing(db, t, null) : null]);
  const number = (n: number, what: string) => n > 0 && <span className="ml-2 rounded-full bg-coral px-2 text-sm text-ink" aria-label={`${n} ${what}`}>{n}</span>;
  const link = "inline-flex min-h-11 items-center font-semibold text-leaf underline underline-offset-4";
  return (
    <main className="mx-auto max-w-2xl p-4 pb-16 pt-[max(1rem,env(safe-area-inset-top))]">
      <div className="inline-block"><Nav at="documents" leads={forYou.all} /></div>
      <h1 className="mt-8 text-4xl font-bold">{t("Documents")}</h1>
      {canEdit && Number.isSafeInteger(save) && save > 0 && z.uuid().safeParse(photo).success && <Removed save={save} back={`/documents/${photo}`} />}
      {editing && <AddMenu people={editing.people} />}
      {canEdit && (
        <details className="mt-2">
          <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-leaf underline underline-offset-4">{t("More")}{number(forYou.settle, t("to settle"))}</summary>
          <div className="flex flex-col items-start">
            <Link href="/changes" className={link}>{t("What changed")}{number(forYou.settle, t("to settle"))}</Link>
            <Link href="/claude" className={link}>{t("Research with Claude")}</Link>
            {isOwner && <Link href="/keys" className={link}>{t("Keys")}</Link>}
          </div>
        </details>
      )}
      {all.length > 0 && <DocumentList docs={all} isOwner={isOwner} />}
      {all.length === 0 && <p className="mt-6">{t("Nothing here yet.")}</p>}
    </main>
  );
}
