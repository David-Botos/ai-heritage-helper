import Link from "next/link";
import { notFound } from "next/navigation";
import { Talk } from "@/components/Talk";
import { loadEditing, loadTree } from "@/lib/data";
import { loadHelper } from "@/lib/helper";
import { getT } from "@/lib/lang";
import { requireMember } from "@/lib/supabase-server";
import { localize } from "@/lib/translate";

/** Help with collecting stories: what to talk about, how to record it, and a place to send it. */
export default async function TalkPage({ searchParams }: { searchParams: Promise<{ person?: string | string[]; from?: string | string[] }> }) {
  const t = await getT();
  const { db, canEdit, personId } = await requireMember();
  if (!canEdit) notFound();
  const [{ person, from }, { people }, tree, questions] = await Promise.all([searchParams, loadEditing(db, t, null), loadTree(db), loadHelper(db).then((q) => localize(db, t, q))]);
  const about = people.find((p) => p.id === person);
  const light = tree.people.map((p) => ({ id: p.id, name: p.display_name, parents: tree.links.filter((l) => l.child_id === p.id).map((l) => l.parent_id), born: p.event_people.some((e) => e.event?.kind === "birth" && e.event.date_text) }));
  return (
    <main className="mx-auto max-w-lg p-4 pb-16 pt-[max(1rem,env(safe-area-inset-top))]">
      <Link href={about ? `/people/${about.id}` : from === "tree" ? "/" : "/documents"} className="inline-flex min-h-11 items-center font-semibold text-leaf">← {about?.name ?? (from === "tree" ? t("Tree") : t("Documents"))}</Link>
      <Talk people={people} light={light} me={personId} about={about ? { id: about.id, name: about.name } : null}
        asked={questions.flatMap((q) => (q.person_id && !q.document_id ? [{ person: q.person_id, question: q.question }] : []))} />
    </main>
  );
}
