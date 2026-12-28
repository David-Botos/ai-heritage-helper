"use client";
import { createContext, use, useMemo, useTransition, type ReactNode } from "react";
import { chooseLanguage } from "@/app/language";
import { makeT, type Lang, type Words } from "@/lib/i18n";

const Words = createContext<{ lang: Lang; words: Words }>({ lang: "en", words: {} });
/** `words` is empty in English, so those phones download nothing extra. */
export function LangProvider({ lang, words, children }: { lang: Lang; words: Words; children: ReactNode }) {
  const value = useMemo(() => ({ lang, words }), [lang, words]);
  return <Words value={value}>{children}</Words>;
}
export function useT() {
  const { lang, words } = use(Words);
  return useMemo(() => makeT(lang, words), [lang, words]);
}

/** One tap to the other language. It’s named in the language it leads to. */
export function LangSwitch({ long, className = "" }: { long?: boolean; className?: string }) {
  const { lang } = use(Words), [busy, begin] = useTransition();
  const to = lang === "en" ? "id" : "en", name = to === "id" ? "Bahasa Indonesia" : "English";
  return <button type="button" lang={to} disabled={busy} onClick={() => begin(() => chooseLanguage(to))} aria-label={name} className={`min-h-11 min-w-11 shrink-0 rounded-full font-semibold disabled:opacity-60 ${className}`}>{long ? name : to.toUpperCase()}</button>;
}
