"use client";
import { useT } from "@/components/Lang";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { browserClient } from "@/lib/supabase-browser";
import { PICTURES, replacePicture } from "@/lib/upload";
import { Undo } from "./Undo";

/** Puts a better picture in this one’s place. Everything said about it stays. */
export function ReplacePicture({ documentId, page, photo }: { documentId: string; page: number; photo?: boolean }) {
  const t = useT(), router = useRouter();
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [saved, setSaved] = useState<number | null>(null);
  async function replace(file: File) {
    setBusy(true); setError(""); setSaved(null);
    try {
      setSaved(await replacePicture(await browserClient(), t, documentId, page, file));
      router.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : t("Something went wrong. Try again.")); } finally { setBusy(false); }
  }
  return (
    <div className="mt-2">
      <label className={`relative inline-flex min-h-11 items-center font-semibold underline underline-offset-4 focus-within:outline-2 focus-within:outline-offset-4 focus-within:outline-coral ${busy ? "opacity-60" : "cursor-pointer"}`}>
        {busy ? t("Saving…") : photo ? t("Replace this photo") : t("Replace this picture")}
        <input type="file" accept={PICTURES} disabled={busy} className="sr-only" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void replace(file); }} />
      </label>
      <p role="alert" className="font-semibold empty:hidden">{error}</p>
      {saved !== null && <div className={photo ? "rounded-xl bg-leaf/50 p-3" : ""}><p role="status" className="font-semibold">{photo ? t("Replaced. Marked faces and the photo on the tree came from the old one, so set those again.") : t("Replaced.")}</p><Undo key={saved} save={saved} onUndone={() => setSaved(null)} /></div>}
    </div>
  );
}
