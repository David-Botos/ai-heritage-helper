"use client";
import { useT } from "@/components/Lang";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { browserClient } from "@/lib/supabase-browser";
import { PDF, PICTURES, sendPictures } from "@/lib/upload";
import { Undo } from "./Undo";

/** Adds pages to a document that’s already here. Pages chosen together are undone together. */
export function AddScan({ documentId, more, label }: { documentId: string; more?: boolean; label?: string }) {
  const t = useT();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [saved, setSaved] = useState<number | null>(null);

  async function add(files: File[]) {
    setBusy(true);
    setSaved(null);
    let done = 0;
    try {
      await sendPictures(await browserClient(), t, documentId, files, null, setMessage, ({ set, pages }) => { done = pages; setSaved(set); });
      setMessage(done === 1 ? t("Picture added.") : t("{n} pages added.", { n: done }));
    } catch (e) {
      setMessage(`${done ? `${t("{n} added.", { n: done })} ` : ""}${e instanceof Error ? e.message : t("Something went wrong. Try again.")}`);
    } finally {
      setBusy(false);
      if (done) router.refresh();
    }
  }

  return (
    <div>
      <label className={`relative inline-flex min-h-12 items-center rounded-full border-2 border-leaf px-5 font-semibold focus-within:outline-2 focus-within:outline-offset-4 focus-within:outline-leaf ${busy ? "opacity-60" : "cursor-pointer"}`}>
        {label ?? (more ? t("Add another page") : t("Add photo or scan"))}
        <input type="file" accept={PICTURES} multiple disabled={busy} className="sr-only" onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; if (files.length) void add(files); }} />
      </label>
      <label className={`relative ml-4 inline-flex min-h-12 items-center font-semibold underline underline-offset-4 focus-within:outline-2 focus-within:outline-leaf ${busy ? "opacity-60" : "cursor-pointer"}`}>
        {t("Add a PDF")}
        <input type="file" accept={PDF} multiple disabled={busy} className="sr-only" onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; if (files.length) void add(files); }} />
      </label>
      <p role="status" className="mt-2 empty:hidden">{message}</p>
      {saved !== null && !busy && <Undo key={saved} save={saved} onUndone={() => setMessage("")} />}
    </div>
  );
}
