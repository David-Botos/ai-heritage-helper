import { getT } from "@/lib/lang";
export default async function NotInvited() {
  const t = await getT();
  return <main className="mx-auto grid min-h-dvh max-w-md content-center gap-3 p-6"><h1 className="text-4xl font-bold">{t("You’re not on the list yet")}</h1><p className="text-lg">{t("Ask the person who runs this archive to invite the email address you signed in with.")}</p><a href="/login" className="min-h-11 font-semibold text-leaf underline underline-offset-4">{t("Use a different email")}</a></main>;
}
