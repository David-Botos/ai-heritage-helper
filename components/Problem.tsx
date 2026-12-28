"use client";
import { useT } from "@/components/Lang";
import { UPDATED } from "@/lib/stale";

/** Why something wasn’t saved. After an update there’s a button to load the page again: `again` says what else it does. */
export function Problem({ error, className = "mt-2 text-[#9c2f12]", again, onAgain }: { error: string; className?: string; again?: string; onAgain?: () => void }) {
  const t = useT();
  return (
    <div role="alert" className={`font-semibold empty:hidden ${className}`}>
      {error && <p>{error}</p>}
      {error === t(UPDATED) && <button type="button" onClick={onAgain ?? (() => location.reload())} className="mt-2 min-h-12 w-full rounded-full bg-ink px-5 font-semibold text-paper">{again ?? t("Load the page again")}</button>}
    </div>
  );
}
