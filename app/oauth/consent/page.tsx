import { redirect } from "next/navigation";
import { isClaude } from "@/lib/claude";
import { getT } from "@/lib/lang";
import { currentMember } from "@/lib/supabase-server";
import { decide } from "./actions";

/** Claude sends people here to say yes before it can use the tree as them. */
export default async function Consent({ searchParams }: { searchParams: Promise<{ authorization_id?: string | string[] }> }) {
  const t = await getT(), { authorization_id: id } = await searchParams;
  const { db, userId, member } = await currentMember();
  const known = typeof id === "string" && /^[\w-]{1,200}$/.test(id);
  if (known && !userId) redirect(`/login?next=${encodeURIComponent(`/oauth/consent?authorization_id=${id}`)}`);
  if (userId && !member) redirect("/not-invited");
  const { data } = known ? await db.auth.oauth.getAuthorizationDetails(id) : { data: null };
  // They've said yes to this one before.
  if (data && "redirect_url" in data && isClaude(data.redirect_url) && member?.role !== "viewer") redirect(data.redirect_url);
  const asking = data && "authorization_id" in data ? data : null;
  const shell = "mx-auto grid min-h-dvh max-w-md content-center gap-4 p-6", h1 = "text-4xl font-bold leading-tight", back = "min-h-11 font-semibold text-leaf underline underline-offset-4";
  if (member?.role === "viewer") return <main className={shell}><h1 className={h1}>{t("You can look, but not connect Claude")}</h1><p className="text-lg">{t("Connecting is for family who can add and change things. Ask the person who runs this archive.")}</p><a href="/" className={back}>{t("Back to the tree")}</a></main>;
  if (!asking || !isClaude(asking.redirect_uri)) return <main className={shell}><h1 className={h1}>{asking ? t("This isn’t Claude asking") : t("That link has run out")}</h1><p className="text-lg">{asking ? t("Something else asked to use your family tree, so it was stopped. Nothing was shared.") : t("Go back to Claude and connect again.")}</p><a href="/" className={back}>{t("Back to the tree")}</a></main>;
  return (
    <main className={shell}>
      <h1 className={h1}>{t("Let Claude use the family tree?")}</h1>
      <p className="font-read text-lg">{t("Claude will be able to read everything here, living relatives included. It can add and correct things in your name, but it can’t delete.")}</p>
      <p>{t("You can undo what it saves under What changed, and disconnect it whenever you like.")}</p>
      <p className="break-words text-leaf">{t("Signed in as {email}", { email: asking.user.email })}</p>
      <form action={decide} className="mt-2 grid gap-3">
        <input type="hidden" name="id" value={asking.authorization_id} />
        <button name="answer" value="yes" className="min-h-13 rounded-full bg-coral font-bold text-ink">{t("Yes, connect Claude")}</button>
        <button name="answer" value="no" className="min-h-13 rounded-full border-2 border-leaf font-semibold">{t("No, don’t connect")}</button>
      </form>
    </main>
  );
}
