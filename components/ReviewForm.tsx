"use client";
import { useT } from "@/components/Lang";
import { useActionState } from "react";
import { reviewDocument } from "@/app/documents/actions";
import type { Review } from "@/lib/types";
import { whyNot } from "@/lib/stale";
import { Problem } from "./Problem";
import { Undo } from "./Undo";

export function ReviewForm({ id, status, note }: { id: string; status: Review; note: string }) {
  const t = useT();
  const [state, action, busy] = useActionState(async (was: Awaited<ReturnType<typeof reviewDocument>>, form: FormData) => reviewDocument(was, form).catch((e) => ({ save: null, error: whyNot(e, t, t("That wasn’t saved. Check your connection and try again.")) })), { save: null });
  const choice = "min-h-12 flex-1 rounded-full px-4 font-semibold disabled:opacity-60";
  return (
    <section className="rounded-2xl bg-pine-deep p-5">
      <form action={action} className="space-y-3">
        <h2 className="text-xl font-bold">{t("Is this our family?")}</h2>
        <input type="hidden" name="id" value={id} />
        <label className="block" htmlFor="note">{t("What makes you think so? (optional)")}</label>
        <textarea key={note} id="note" name="note" rows={2} maxLength={2000} defaultValue={note} className="w-full rounded-xl bg-paper p-3 text-ink" />
        <div className="flex gap-2">
          <button name="status" value="accepted" disabled={busy} className={`${choice} bg-leaf text-ink`}>{t("Yes, ours")}</button>
          <button name="status" value="rejected" disabled={busy} className={`${choice} bg-coral text-ink`}>{t("Not ours")}</button>
          <button name="status" value="lead" disabled={busy} className={`${choice} border-2 border-leaf`}>{t("Not sure")}</button>
        </div>
        {state.error ? <Problem error={state.error} className="text-leaf" /> : <p role="status" className="text-leaf">{({ accepted: t("Current answer: ours"), rejected: t("Current answer: not ours"), lead: t("Current answer: not decided") }[status])}</p>}
      </form>
      {state.save !== null && <Undo key={state.save} save={state.save} />}
    </section>
  );
}
