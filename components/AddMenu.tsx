"use client";
import { useT } from "@/components/Lang";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Editing, TreePerson } from "@/lib/types";
import { lifespan } from "@/lib/family";
import { Suggest } from "./Suggest";

/** One way in for everything family can add. */
export function AddMenu({ people }: { people: Editing["people"] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-4">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-leaf px-5 text-lg font-bold text-ink">{t("Add")}<span aria-hidden className={`text-2xl leading-none ${open ? "rotate-45" : ""}`}>+</span></button>
      {open && <div className="mt-3 rounded-2xl bg-paper px-5 text-ink"><Choices people={people} /></div>}
    </div>
  );
}

/** The same choices from the tree. */
export function AddButton({ people, className }: { people: TreePerson[]; className: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return <><button type="button" onClick={() => setOpen(true)} className={className}><span aria-hidden className="text-2xl leading-none">+</span>{t("Add")}</button>{open && <AddSheet people={people} onClose={() => setOpen(false)} />}</>;
}

function AddSheet({ people, onClose }: { people: TreePerson[]; onClose: () => void }) {
  const t = useT(), box = useRef<HTMLDialogElement>(null);
  useEffect(() => { const el = box.current; el?.showModal(); return () => el?.close(); }, []);
  const options = people.map((p) => ({ id: p.id, name: p.display_name, also: [...new Set(p.person_names.flatMap((n) => (n.as_written && n.as_written !== p.display_name ? [n.as_written] : [])))], note: lifespan(p, t) ?? undefined }));
  return (
    // At the top, where the keyboard can’t cover the names. The tree’s buttons sit in a layer that lets taps through, so this turns them back on.
    <dialog ref={box} aria-labelledby="add-title" onClose={onClose} onKeyDown={(e) => e.stopPropagation()} className="pointer-events-auto mx-auto mb-auto mt-[max(0.75rem,env(safe-area-inset-top))] max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto overscroll-contain rounded-3xl bg-paper p-5 text-ink backdrop:bg-pine-deep/80">
      <div className="flex items-center justify-between"><h2 id="add-title" className="text-2xl font-bold">{t("Add")}</h2><button type="button" onClick={() => box.current?.close()} aria-label={t("Close")} className="grid size-11 place-items-center rounded-full bg-ink text-xl text-paper">×</button></div>
      <Choices people={options} tree />
    </dialog>
  );
}

function Choices({ people, tree }: { people: Editing["people"]; /** Leads back to the tree. */ tree?: boolean }) {
  const t = useT(), router = useRouter(), from = tree ? "?from=tree" : "";
  const [memory, setMemory] = useState(false), [name, setName] = useState("");
  const row = "flex min-h-16 w-full flex-col justify-center py-2 text-left", big = "text-lg font-bold", small = "text-fern";
  return (
    <ul className="divide-y divide-moss/25">
      <li><Link href={`/add${from}`} className={row}><span className={big}>{t("A photo or document")}</span><span className={small}>{t("From this phone")}</span></Link></li>
      <li>
        <button type="button" aria-expanded={memory} onClick={() => setMemory(!memory)} className={row}><span className={big}>{t("A memory")}</span><span className={small}>{t("Something you remember about someone")}</span></button>
        {memory && <div className="pb-4"><Suggest label={t("Who is it about?")} title={t("Tap to choose")} value={name} picked={null} options={people} onType={setName} onPick={(p) => router.push(`/people/${p.id}?edit=memory`)} /></div>}
      </li>
      <li><Link href={`/talk${from}`} className={row}><span className={big}>{t("A recording")}</span><span className={small}>{t("Tell a story, or talk with a relative")}</span></Link></li>
    </ul>
  );
}
