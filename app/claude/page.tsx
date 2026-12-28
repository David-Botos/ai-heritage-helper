import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { ConnectClaude } from "@/components/ConnectClaude";
import { countQueue } from "@/lib/helper";
import { getT } from "@/lib/lang";
import { requireMember } from "@/lib/supabase-server";

export default async function ClaudePage() {
  const t = await getT(), { db, canEdit } = await requireMember();
  if (!canEdit) notFound();
  const [{ data: grants }, h, waiting] = await Promise.all([db.auth.oauth.listGrants(), headers(), countQueue(db)]);
  const host = h.get("host") ?? "", address = `${/^(localhost|127\.)/.test(host) ? "http" : "https"}://${host}/mcp`;
  return (
    <main className="mx-auto max-w-2xl p-4 pb-16 pt-[max(1rem,env(safe-area-inset-top))]">
      <Link href="/documents" className="inline-flex min-h-11 items-center font-semibold text-leaf">← {t("Documents")}</Link>
      <h1 className="mt-4 text-4xl font-bold">{t("Research with Claude")}</h1>
      <p className="mt-3 font-read text-lg">{t("Connect your own Claude, and it can look things up in the tree, read what you’ve added, and save what it finds in your name.")}</p>
      {waiting > 0 && <p className="mt-3 rounded-2xl bg-pine-deep p-4">{t("Added by family and waiting to be read: {n}. When you’re ready, tell Claude “read the queue”.", { n: waiting })}</p>}
      <ConnectClaude address={address} connected={(grants?.length ?? 0) > 0} />
    </main>
  );
}
