"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { browserClient } from "@/lib/supabase-browser";

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
type Key = { id: string; can: string; on: boolean; note: string };

/** The key is made here on the phone and shown once. The database only ever gets its fingerprint. */
export function UploadKeys({ keys }: { keys: Key[] }) {
  const router = useRouter();
  const [fresh, setFresh] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [sure, setSure] = useState("");

  async function make(can_edit_data: boolean) {
    setBusy(true);
    setMessage("");
    const key = `ft_${hex(crypto.getRandomValues(new Uint8Array(32)))}`;
    const key_hash = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key))));
    const { error } = await browserClient().then((db) => db.from("upload_keys").insert({ name: "Claude", key_hash, can_edit_data })).catch(() => ({ error: true }));
    setBusy(false);
    if (error) return setMessage("The key wasn’t made. Try again.");
    setFresh(key);
    router.refresh();
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(fresh);
      setMessage("Copied.");
    } catch {
      setMessage("Couldn’t copy. Press and hold the key to select it.");
    }
  }
  async function off(id: string) {
    setBusy(true);
    const { error } = await browserClient().then((db) => db.from("upload_keys").update({ revoked_at: new Date().toISOString() }).eq("id", id)).catch(() => ({ error: true }));
    setBusy(false);
    setSure("");
    setMessage(error ? "That key is still on. Try again." : "Switched off.");
    if (!error) router.refresh();
  }

  const button = "min-h-12 rounded-full px-5 font-semibold disabled:opacity-60";
  return (
    <div className="mt-6 space-y-6">
      {fresh ? (
        <section className="rounded-2xl bg-leaf p-5 text-ink">
          <h2 className="text-xl font-bold">Your new key</h2>
          <p className="mt-1">Copy it now. It won’t be shown again. Don’t paste it into a chat.</p>
          <p className="mt-3 select-all break-all rounded-xl bg-paper p-3 font-mono">{fresh}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button onClick={copy} className={`${button} bg-ink text-paper`}>Copy key</button>
            <button onClick={() => { setFresh(""); setMessage(""); }} className={`${button} border-2 border-ink`}>I’ve saved it</button>
          </div>
        </section>
      ) : (
        <ul className="space-y-3">
          <li className="rounded-2xl bg-pine-deep p-5">
            <h2 className="text-xl font-bold">Pictures and family data</h2>
            <p className="mt-1">Reads everything in the tree, living relatives included. Adds and corrects people, facts, stories and pictures. It can’t delete. Every change is recorded, and you can undo it.</p>
            <button onClick={() => make(true)} disabled={busy} className={`${button} mt-3 bg-leaf text-ink`}>Make a data key</button>
          </li>
          <li className="rounded-2xl bg-pine-deep p-5">
            <h2 className="text-xl font-bold">Pictures only</h2>
            <p className="mt-1">Adds pictures to documents. It can’t see, change or delete anything.</p>
            <button onClick={() => make(false)} disabled={busy} className={`${button} mt-3 border-2 border-leaf`}>Make a picture key</button>
          </li>
        </ul>
      )}
      <p role="status" className="empty:hidden">{message}</p>
      {keys.length > 0 && (
        <ul className="space-y-3">
          {keys.map((k) => (
            <li key={k.id} className="rounded-2xl bg-paper p-4 text-ink">
              <p className="text-lg font-bold">{k.can}</p>
              <p className="text-fern">{k.note}</p>
              {k.on && (sure === k.id ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button onClick={() => off(k.id)} disabled={busy} className={`${button} bg-coral text-ink`}>Yes, switch it off</button>
                  <button onClick={() => setSure("")} className={`${button} border-2 border-fern`}>Keep it</button>
                </div>
              ) : (
                <button onClick={() => setSure(k.id)} className={`${button} mt-3 border-2 border-fern`}>Switch off</button>
              ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
