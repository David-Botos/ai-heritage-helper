import { getT } from "@/lib/lang";
import Link from "next/link";
import { notFound } from "next/navigation";
import { NewDocument } from "@/components/NewDocument";
import { loadEditing } from "@/lib/data";
import { requireMember } from "@/lib/supabase-server";

export default async function Add({ searchParams }: { searchParams: Promise<{ person?: string | string[]; from?: string | string[] }> }) {
  const t = await getT();
  const { db, canEdit } = await requireMember();
  if (!canEdit) notFound();
  const [{ person, from }, { people, places }] = await Promise.all([searchParams, loadEditing(db, t, null)]);
  const about = people.find((p) => p.id === person);
  return (
    <main className="mx-auto max-w-lg p-4 pb-16 pt-[max(1rem,env(safe-area-inset-top))]">
      <Link href={about ? `/people/${about.id}` : from === "tree" ? "/" : "/documents"} className="inline-flex min-h-11 items-center font-semibold text-leaf">← {about?.name ?? (from === "tree" ? t("Tree") : t("Documents"))}</Link>
      <NewDocument people={people} places={places} about={about ? [{ id: about.id, name: about.name }] : []} />
    </main>
  );
}
