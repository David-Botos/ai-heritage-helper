import { getT } from "@/lib/lang";
import { localize } from "@/lib/translate";
import { TreeExplorer } from "@/components/TreeExplorer";
import { loadDetails, loadTree } from "@/lib/data";
import { countForYou, loadFaces, loadHelper } from "@/lib/helper";
import { homeOf } from "@/lib/family";
import { currentMember, requireMember } from "@/lib/supabase-server";

/** Seconds the browser may reuse the tree, so coming back from a profile is instant. Saving something in the app clears it sooner. */
export const unstable_dynamicStaleTime = 300;

export default async function Home() {
  const t = await getT();
  const { db, personId, canEdit, isOwner } = await requireMember();
  const details = loadDetails(db).then((d) => localize(db, t, d)); // not awaited: the tree shows first
  const [{ people, links, partnerships, ties }, leads, questions] = await Promise.all([loadTree(db), countForYou(db, { isOwner }), canEdit ? loadHelper(db).then((q) => localize(db, t, q)) : []]);
  if (!people.length) return <main className="grid h-dvh place-items-center p-6 text-center text-xl">{t("No one has been added yet.")}</main>;
  const faces = canEdit ? await loadFaces(db, people) : [];
  const homeId = homeOf(people, links, personId), mine = (await currentMember()).member?.person_id === homeId;
  return <TreeExplorer people={people} links={links} partnerships={partnerships} ties={ties} details={details} homeId={homeId} mine={mine} canEdit={canEdit} leads={leads.all} questions={questions} faces={faces} />;
}
