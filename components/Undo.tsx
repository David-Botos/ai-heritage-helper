"use client";
import { useT } from "@/components/Lang";
import { useState, useTransition } from "react";
import { undoChange } from "@/app/changes/actions";
import { Problem } from "./Problem";
import { whyNot } from "@/lib/stale";

/** Undoes one save. Right after saving, one tap is enough. From the history, `ask` checks first. */
export function Undo({ save, label: called, done, ask, sure, quiet, onUndone }: { save: number; label?: string; done?: string; ask?: string; /** What saying yes does, when the label says more than that. */ sure?: string; /** A link, for when undoing is the exception. */ quiet?: boolean | "dark"; onUndone?: () => void }) {
  const t = useT();
  const label = called ?? t("Undo");
  const [state, setState] = useState<"ready" | "sure" | "done">("ready");
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const undo = () => start(async () => {
    const result = await undoChange(save).catch((e) => ({ error: whyNot(e, t, t("That wasn’t undone. Check your connection and try again.")) }));
    setError(result.error ?? "");
    setState(result.error ? "ready" : "done");
    if (!result.error) onUndone?.();
  });
  const button = "min-h-12 rounded-full px-5 font-semibold disabled:opacity-60";
  return (
    <div className="mt-2">
      {state === "sure" ? (
        <div className="space-y-3">
          <p>{ask}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={undo} className={`${button} bg-coral text-ink`}>{busy ? t("Working…") : t("Yes, {do}", { do: (sure ?? label).toLowerCase() })}</button>
            <button type="button" disabled={busy} onClick={() => setState("ready")} className={`${button} border-2 border-leaf`}>{t("Leave it")}</button>
          </div>
        </div>
      ) : state === "ready" && <button type="button" disabled={busy} onClick={() => (ask ? setState("sure") : undo())} className={quiet ? `min-h-11 font-semibold underline underline-offset-4 disabled:opacity-60 ${quiet === "dark" ? "" : "text-leaf"}` : `${button} bg-leaf text-ink`}>{busy ? t("Working…") : label}</button>}
      <p role="status" className="mt-2 empty:hidden">{state === "done" && (done ?? t("Undone. It’s back as it was."))}</p>
      <Problem error={state === "done" ? "" : error} className="mt-2" />
    </div>
  );
}
