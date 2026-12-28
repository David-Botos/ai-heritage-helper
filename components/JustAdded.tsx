"use client";
import { useT } from "@/components/Lang";
import { useRouter } from "next/navigation";
import { Undo } from "./Undo";

/** Shown once on a new document. Taking it back leaves nothing to look at here, so it goes to the list. */
export function JustAdded({ save }: { save: number }) {
  const t = useT();
  const router = useRouter();
  return <div className="rounded-2xl bg-pine-deep p-4"><p className="font-semibold">{t("Saved. Thank you.")}</p><Undo save={save} label={t("Undo adding this")} onUndone={() => router.replace("/documents")} /></div>;
}
