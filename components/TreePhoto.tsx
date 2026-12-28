"use client";
import { useT } from "@/components/Lang";
import Link from "next/link";
import { useRef } from "react";
import type { Original } from "@/lib/types";

/** Choosing the photo someone has on the tree, from the ones they’re in, or a new one. */
export function TreePhoto({ person, name, docs, change, className }: { person: string; name: string; docs: Original[]; change: boolean; className: string }) {
  const t = useT(), box = useRef<HTMLDialogElement>(null);
  const photos = docs.filter((d) => d.kind === "photo" && d.thumb), words = change ? t("Change photo") : t("+ Add a photo of {name}", { name });
  if (!photos.length) return <Link href={`/add?person=${person}`} className={`${className} inline-flex items-center`}>{words}</Link>;
  return (
    <>
      <button type="button" onClick={() => box.current!.showModal()} className={className}>{words}</button>
      <dialog ref={box} aria-label={t("Photo for the tree")} className="mx-auto mb-0 mt-auto max-h-[92dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-3xl bg-paper p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-ink backdrop:bg-pine-deep/80">
        <button type="button" onClick={() => box.current?.close()} aria-label={t("Close")} className="float-right ml-3 grid size-11 place-items-center rounded-full bg-ink text-xl text-paper">×</button>
        <h2 className="text-2xl font-bold leading-tight">{t("Which photo of {name}?", { name })}</h2>
        <ul className="mt-4 grid clear-both grid-cols-3 gap-2">{photos.map((d) => (
          <li key={d.id}><Link href={`/documents/${d.id}?from=${person}&face=${person}`} aria-label={d.title} className="block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={d.thumb!} alt="" loading="lazy" className="aspect-square w-full rounded-xl bg-moss object-cover" />
          </Link></li>
        ))}</ul>
        <Link href={`/add?person=${person}`} className="mt-4 flex min-h-12 items-center justify-center rounded-full border-2 border-ink px-5 font-semibold">{t("Add a new photo")}</Link>
      </dialog>
    </>
  );
}
