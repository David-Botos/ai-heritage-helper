"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { removePhoto } from "@/app/add/actions";
import { useT } from "@/components/Lang";
import { whyNot } from "@/lib/stale";
import { Problem } from "./Problem";
import { Undo } from "./Undo";

/** Takes a photo away. It asks first, and says what goes with it. */
export function RemovePhoto({ documentId, page, only }: { documentId: string; page: number; /** It has no other pictures. */ only: boolean }) {
  const t = useT(), [sure, setSure] = useState(false), [error, setError] = useState(""), [busy, begin] = useTransition();
  const remove = () => begin(async () => {
    try { const r = await removePhoto(documentId, page); if (r?.error) { setError(r.error); setSure(false); } }
    catch (e) { if (String((e as { digest?: string }).digest).startsWith("NEXT_REDIRECT")) throw e; setError(whyNot(e, t, t("That wasn’t saved. Check your connection and try again."))); setSure(false); }
  });
  return (
    <div>
      {sure ? (
        <div className="mt-2 space-y-3 rounded-xl border-2 border-moss/30 p-4">
          <p className="font-semibold">{only ? t("Remove this photo? It also comes off the tree and off everyone’s page. The people stay.") : t("Remove this page? Whoever is marked on it is taken off this photo. The people stay.")}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={remove} className="min-h-12 rounded-full bg-coral px-5 font-semibold text-ink disabled:opacity-60">{busy ? t("Working…") : t("Yes, remove it")}</button>
            <button type="button" disabled={busy} onClick={() => setSure(false)} className="min-h-12 rounded-full border-2 border-moss px-5 font-semibold disabled:opacity-60">{t("Leave it")}</button>
          </div>
        </div>
      ) : <button type="button" onClick={() => { setError(""); setSure(true); }} className="min-h-11 font-semibold underline underline-offset-4">{only ? t("Remove this photo") : t("Remove this page")}</button>}
      <Problem error={error} />
    </div>
  );
}

/** Shown after removing, where the person lands. Undoing goes back to the photo. */
export function Removed({ save, back }: { save: number; back: string }) {
  const t = useT(), router = useRouter();
  return <div className="mt-6 rounded-2xl bg-pine-deep p-4"><p role="status" className="font-semibold">{t("The photo is removed.")}</p><Undo save={save} label={t("Put it back")} onUndone={() => router.replace(back)} /></div>;
}
