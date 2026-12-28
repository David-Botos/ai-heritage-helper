"use client";
import { useT } from "@/components/Lang";
import { LangSwitch } from "@/components/Lang";
import { useState } from "react";
import { browserClient } from "@/lib/supabase-browser";

export default function Login() {
  const t = useT();
  const [state, setState] = useState<"idle" | "sending" | "error">("idle");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState<"idle" | "checking" | "error">("idle");
  async function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const to = String(new FormData(e.currentTarget).get("email")).trim();
    setState("sending");
    const { error } = await browserClient().then((db) => db.auth.signInWithOtp({ email: to, options: { emailRedirectTo: `${location.origin}/auth/callback` } })).catch(() => ({ error: true }));
    setState(error ? "error" : "idle");
    if (!error) { setCode("idle"); setEmail(to); }
  }
  // Typed here, not opened from the email: a link can open in another browser, which can't finish the sign-in.
  async function check(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const token = String(new FormData(e.currentTarget).get("code")).replace(/\D/g, "");
    setCode("checking");
    const { error } = await browserClient().then((db) => db.auth.verifyOtp({ email, token, type: "email" })).catch(() => ({ error: true }));
    if (error) setCode("error");
    else {
      // Back to what they were doing, if that was letting Claude in. Nowhere else, so a link can't send them somewhere odd.
      const next = new URLSearchParams(location.search).get("next") ?? "";
      location.replace(/^\/oauth\/consent\?authorization_id=[\w-]+$/.test(next) ? next : "/");
    }
  }
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-end gap-6 p-6 pb-[max(3rem,env(safe-area-inset-bottom))] md:justify-center">
      <svg viewBox="0 0 320 300" aria-hidden className={email ? "h-32 self-start" : "w-full"} fill="none" strokeLinecap="round">
        <path className="stroke-leaf" strokeWidth="14" d="M160 290C160 220 80 230 80 150" /><path className="stroke-leaf" strokeWidth="14" d="M160 290C160 220 240 230 240 150" />
        <path className="stroke-moss" strokeWidth="8" d="M80 150C80 95 35 100 35 40M80 150C80 95 125 100 125 40M240 150C240 95 195 100 195 40M240 150C240 95 285 100 285 40" />
        <circle cx="160" cy="280" r="18" className="fill-coral" />{[80, 240].map((x) => <circle key={x} cx={x} cy="150" r="15" className="fill-paper" />)}{[35, 125, 195, 285].map((x) => <circle key={x} cx={x} cy="40" r="11" className="fill-pine stroke-leaf" strokeWidth="3" />)}
      </svg>
      <h1 className="text-4xl font-bold leading-tight">{t("Family tree")}</h1>
      {email ? (
        <form key="code" onSubmit={check} className="space-y-3">
          <label htmlFor="code" className="block" role="status">{t.rich("We emailed a code to {email}. Type it here. If you can’t see it, look in spam.", { email: <strong className="break-words">{email}</strong> })}</label>
          {code === "error" && <p role="alert" className="font-semibold">{t("That code didn’t work. Use the newest email, or ask for another code.")}</p>}
          <input id="code" name="code" required autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={12} className="min-h-13 w-full rounded-xl bg-paper px-4 text-center text-2xl font-bold tracking-[0.3em] text-ink" />
          <button disabled={code === "checking"} className="min-h-13 w-full rounded-full bg-coral font-bold text-ink disabled:opacity-70">{code === "checking" ? t("Checking…") : t("Sign in")}</button>
          <button type="button" onClick={() => setEmail("")} className="min-h-12 w-full font-semibold underline">{t("Send another code or change email")}</button>
        </form>
      ) : (
        <form key="email" onSubmit={send} className="space-y-3">
          <label htmlFor="email" className="block">{t("This archive is for invited family. We’ll email you a code to sign in.")}</label>
          <input id="email" name="email" type="email" required autoComplete="email" placeholder="you@example.com" className="min-h-13 w-full rounded-xl bg-paper px-4 text-ink" />
          <button disabled={state === "sending"} className="min-h-13 w-full rounded-full bg-coral font-bold text-ink disabled:opacity-70">{state === "sending" ? t("Sending…") : t("Email me a code")}</button>
          {state === "error" && <p role="alert">{t("The code couldn’t be sent. Use the email address you were invited with. If you did, wait a minute and try again.")}</p>}
        </form>
      )}
      <LangSwitch long className="self-start underline underline-offset-4" />
    </main>
  );
}
