"use client";
import { useState, useTransition } from "react";
import { disconnect } from "@/app/claude/actions";
import { useT } from "./Lang";

const SETTINGS = "https://claude.ai/customize/connectors";

export function ConnectClaude({ address, connected }: { address: string; connected: boolean }) {
  const t = useT(), [message, setMessage] = useState(""), [sure, setSure] = useState(false), [busy, begin] = useTransition();
  const button = "min-h-12 rounded-full px-5 font-semibold disabled:opacity-60";
  async function copy() {
    try { await navigator.clipboard.writeText(address); setMessage(t("Copied.")); } catch { setMessage(t("Couldn’t copy. Press and hold the address to select it.")); }
  }
  const off = () => begin(async () => { const ok = await disconnect().catch(() => false); setSure(false); setMessage(ok ? t("Disconnected.") : t("Claude is still connected. Try again.")); });
  return (
    <div className="mt-6 space-y-6">
      {connected && (
        <section className="rounded-2xl bg-paper p-5 text-ink">
          <h2 className="text-xl font-bold">{t("Claude is connected")}</h2>
          <p className="mt-1">{t("In a new chat, try “What’s missing about my grandparents?” or “Read the queue”.")}</p>
          {sure ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <button onClick={off} disabled={busy} className={`${button} bg-coral`}>{t("Yes, disconnect it")}</button>
              <button onClick={() => setSure(false)} disabled={busy} className={`${button} border-2 border-fern`}>{t("Keep it")}</button>
            </div>
          ) : <button onClick={() => setSure(true)} className={`${button} mt-3 border-2 border-fern`}>{t("Disconnect")}</button>}
        </section>
      )}
      <section className="rounded-2xl bg-pine-deep p-5">
        <h2 className="text-xl font-bold">{connected ? t("Connect again") : t("How to connect")}</h2>
        <ol className="mt-3 list-decimal space-y-3 pl-6">
          <li>{t("Copy this address:")}
            <span className="mt-2 block select-all break-all rounded-xl bg-paper p-3 font-mono text-ink">{address}</span>
            <button onClick={copy} className={`${button} mt-2 bg-leaf text-ink`}>{t("Copy address")}</button>
          </li>
          <li>{t.rich("Open {link} in your browser and sign in to Claude.", { link: <a href={SETTINGS} target="_blank" rel="noreferrer" className="break-words font-semibold underline underline-offset-4">{SETTINGS.slice(8)}</a> })}</li>
          <li>{t("Tap Add, then Add custom connector. Name it Family tree and paste the address.")}</li>
          <li>{t("Tap Connect. You’ll come back here to say yes.")}</li>
          <li>{t("After that it also works in the Claude app on your phone. If Claude doesn’t use it, tap + in the chat, then Connectors, and switch it on.")}</li>
        </ol>
      </section>
      <p role="status" className="empty:hidden">{message}</p>
      <p className="text-leaf">{t("Claude can’t store a picture you send in a chat. Add it here first, then ask Claude to read it.")}</p>
    </div>
  );
}
