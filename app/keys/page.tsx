import Link from "next/link";
import { notFound } from "next/navigation";
import { UploadKeys } from "@/components/UploadKeys";
import { requireMember } from "@/lib/supabase-server";

export default async function Keys() {
  const { db, isOwner } = await requireMember();
  if (!isOwner) notFound();
  const { data, error } = await db.from("upload_keys").select("id, can_edit_data, created_at, expires_at, last_used_at, revoked_at").order("created_at", { ascending: false });
  if (error) throw error;
  const day = (t: string) => new Date(t).toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const keys = data.map((k) => ({
    id: k.id as string, can: k.can_edit_data ? "Pictures and family data" : "Pictures only", on: !k.revoked_at && new Date(k.expires_at) > new Date(),
    note: k.revoked_at ? `Switched off ${day(k.revoked_at)}` : `Made ${day(k.created_at)}. ${k.last_used_at ? `Last used ${day(k.last_used_at)}` : "Not used yet"}. Stops working ${day(k.expires_at)}.`,
  }));
  return (
    <main className="mx-auto max-w-2xl p-4 pb-16 pt-[max(1rem,env(safe-area-inset-top))]">
      <Link href="/documents" className="inline-flex min-h-11 items-center font-semibold text-leaf">← Documents</Link>
      <h1 className="mt-4 text-4xl font-bold">Keys</h1>
      <p className="mt-3 font-read text-lg">A key lets Claude work on this app without asking you each time. You can switch it off whenever you like.</p>
      <UploadKeys keys={keys} />
      <p className="mt-8">Everything saved with a key is listed under <Link href="/changes" className="font-semibold text-leaf underline underline-offset-4">What changed</Link>, where you can undo it.</p>
    </main>
  );
}
