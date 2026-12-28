import { getT } from "@/lib/lang";
import { localize } from "@/lib/translate";
import type { Metadata } from "next";
import { FamilyMap } from "@/components/FamilyMap";
import { loadPlaces } from "@/lib/data";
import { countForYou } from "@/lib/helper";
import { homeOf } from "@/lib/family";
import { findJourneys } from "@/lib/journeys";
import { requireMember } from "@/lib/supabase-server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: `${t("Map")} · ${t("Family tree")}` };
}

export default async function MapPage() {
  const t = await getT();
  const { db, personId, isOwner } = await requireMember();
  const [{ people, links, partnerships }, leads] = await Promise.all([loadPlaces(db), countForYou(db, { isOwner })]);
  if (!people.length) return <main className="grid h-dvh place-items-center p-6 text-center text-xl">{t("No one has been added yet.")}</main>;
  // Worked out in English first: what an event is called decides whether it counts as a move.
  const journeys = await localize(db, t, findJourneys(people, links, partnerships, homeOf(people, links, personId), new Date().getFullYear()));
  return <FamilyMap journeys={journeys} leads={leads.all} />;
}
