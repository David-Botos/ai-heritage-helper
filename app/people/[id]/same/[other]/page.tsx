import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Join, type Life, type Pair } from "@/components/Join";
import { loadPerson } from "@/lib/data";
import { eventsOf, familyOf, type Relative } from "@/lib/family";
import { loadQuestions } from "@/lib/history";
import { getT } from "@/lib/lang";
import { requireMember } from "@/lib/supabase-server";
import { localize } from "@/lib/translate";

type Before = { stop: string | null; different: boolean } & Record<"birth" | "death", { clash: boolean; a: Life | null; b: Life | null }>;

/** Two records side by side, for the owner to say if they’re one person. After joining there’s only one left, and the page stays open for Undo. */
export default async function Same({ params }: { params: Promise<{ id: string; other: string }> }) {
  const t = await getT(), { id, other } = await params;
  if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(other).success || id === other) notFound();
  const { db, isOwner, userId } = await requireMember();
  if (!isOwner) notFound();
  const [{ data, error }, one, two, asked] = await Promise.all([db.rpc("before_joining", { p_a: id, p_b: other }), loadPerson(db, id), loadPerson(db, other), loadQuestions(db, t, userId)]);
  if (error) throw new Error(error.message);
  const before = data as Before | null;
  let pair: Pair | null = null;
  if (before && one && two) {
    const question = asked.find((q) => q.kind === "same" && [q.person_id, q.other_id].sort().join() === [id, other].sort().join());
    const kinds = await localize(db, t, [one, two].map((p) => eventsOf(p.person).map((e) => ({ id: e.id, what: e.kind, when: e.date_text ? t.date(e.date_text) : null, plain: e.kind }))));
    await localize(db, t, [question]);
    const [a, b] = [one, two].map((p) => familyOf(p.person.id, p.people, p.links, p.partnerships, p.ties, t));
    // With a parent in common, each shows up as the other’s brother or sister. That says nothing.
    for (const f of [a, b]) f.siblings = f.siblings.filter((r) => r.id !== id && r.id !== other);
    const kin = (label: string, x: Relative[], y: Relative[]) => ({ label, a: x.map((r) => r.name), b: y.map((r) => r.name), fits: x.some((r) => y.some((o) => o.id === r.id)) || null });
    const life = (e: Life | null) => (e ? [[e.date_text && t.date(e.date_text), e.place].filter(Boolean).join(", ") || t("Date not known")] : []);
    const born = before.birth, died = before.death, gone = [one, two].map((p) => p.person.living_status);
    const others = kinds.map((l) => l.filter((e) => !/^(birth|death)$/.test(e.plain)).map((e) => [e.what, e.when].filter(Boolean).join(", ")));
    const names = [one, two].map((p) => p.person.person_names.flatMap((n) => (n.as_written && n.as_written !== p.person.display_name ? [n.as_written] : [])));
    pair = {
      a: { id, name: one.person.display_name, portrait: one.person.portrait }, b: { id: other, name: two.person.display_name, portrait: two.person.portrait },
      stop: before.stop && t.phrase(before.stop), different: before.different, said: question ? { who: question.who, text: question.said } : null,
      births: born.clash ? [born.a!, born.b!].map((e) => ({ id: e.id, text: life(e)[0] })) : null, deaths: died.clash ? [died.a!, died.b!].map((e) => ({ id: e.id, text: life(e)[0] })) : null,
      together: kinds[0].filter((e) => kinds[1].some((o) => o.id === e.id) && !/^(marriage|divorce)/.test(e.plain)).map((e) => [e.what, e.when].filter(Boolean).join(", ")),
      rows: [
        { label: t("Other names"), a: names[0], b: names[1], fits: names[0].some((n) => [two.person.display_name, ...names[1]].includes(n)) || names[1].includes(one.person.display_name) || null },
        { label: t("Born"), a: life(born.a), b: life(born.b), fits: born.a && born.b ? !born.clash : null },
        { label: t("Died"), a: died.a ? life(died.a) : gone[0] === "living" ? [t("Living")] : [], b: died.b ? life(died.b) : gone[1] === "living" ? [t("Living")] : [], fits: died.a && died.b ? !died.clash : gone.includes("living") && (gone.includes("deceased") || !!died.a || !!died.b) ? false : null },
        kin(t("Parents"), a.parents, b.parents), kin(t("Husband, wife or partner"), a.partners, b.partners), kin(t("Brothers and sisters"), a.siblings, b.siblings), kin(t("Children"), a.children, b.children), kin(t("Close to the family"), a.close, b.close),
        { label: t("Life"), a: others[0], b: others[1], fits: null },
        { label: t("Documents"), a: one.person.originals.map((d) => d.title), b: two.person.originals.map((d) => d.title), fits: null },
      ].filter((r) => r.a.length || r.b.length),
    };
  }
  return (
    <main className="mx-auto max-w-2xl p-4 pb-16 pt-[max(1rem,env(safe-area-inset-top))]">
      <Link href="/changes" className="inline-flex min-h-11 items-center font-semibold text-leaf">← {t("What changed")}</Link>
      <Join pair={pair} />
    </main>
  );
}
