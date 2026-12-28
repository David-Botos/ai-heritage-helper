"use client";
import { useT } from "@/components/Lang";
import { useState, type ReactNode } from "react";

/** What’s useful now and then. It isn’t put on the page until someone asks, because a scan can only be drawn where it can be seen. */
export function More({ children }: { children: ReactNode }) {
  const t = useT();
  const [open, setOpen] = useState(false), [seen, setSeen] = useState(false);
  return (
    <section>
      <button type="button" aria-expanded={open} onClick={() => { setOpen(!open); setSeen(true); }} className="flex min-h-12 w-full items-center justify-between rounded-full border-2 border-leaf px-5 font-semibold">{t("More")}<span aria-hidden className={`text-2xl leading-none ${open ? "rotate-45" : ""}`}>+</span></button>
      {seen && <div hidden={!open} className="mt-6 space-y-6">{children}</div>}
    </section>
  );
}
