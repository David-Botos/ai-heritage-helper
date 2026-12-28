"use client";
import { useT } from "@/components/Lang";
import { useState, type ReactNode } from "react";
import { MONTHS, type DateParts } from "@/lib/dates";
import { FIELD, Suggest } from "./Suggest";

export const SAVE = "min-h-12 w-full rounded-full bg-ink px-5 font-semibold text-paper disabled:opacity-60";
export const Title = ({ children }: { children: ReactNode }) => <h2 className="text-2xl font-bold leading-tight text-balance">{children}</h2>;
export const numberOf = (text: string) => (text ? Number(text) : null);
type Who = { id: string; name: string };

export function Chips<T extends string>({ label, options, value, set }: { label: string; options: readonly (readonly [T, string])[]; value: T | null; set: (v: T) => void }) {
  const t = useT();
  return (
    <fieldset><legend className="font-semibold">{label}</legend>
      <div className="mt-2 flex flex-wrap gap-2">{options.map(([v, text]) => <button key={v} type="button" aria-pressed={value === v} onClick={() => set(v)} className={`min-h-11 rounded-full border-2 border-moss px-4 font-semibold ${value === v ? "bg-leaf" : ""}`}>{t(text)}</button>)}</div>
    </fieldset>
  );
}

/** A date of which any part may be missing. Months are named, because 9/6 is June to some of the family and September to others. */
export function DateFields({ date, set }: { date: DateParts; set: (d: DateParts) => void }) {
  const t = useT();
  const digits = (key: "day" | "year", label: string, max: number) => (
    <label className="block font-semibold">{label}<input inputMode="numeric" maxLength={max} value={date[key]} autoComplete="off" onChange={(e) => set({ ...date, [key]: e.target.value.replace(/\D/g, "") })} className={`${FIELD} font-normal`} /></label>
  );
  return (
    <div>
      <div className="grid grid-cols-[3.25rem_minmax(0,1fr)_4.75rem] gap-2">
        {digits("day", t("Day"), 2)}
        <label className="block font-semibold">{t("Month")}<select value={date.month} onChange={(e) => set({ ...date, month: e.target.value })} className={`${FIELD} font-normal`}><option value="" />{MONTHS.map((m, i) => <option key={m} value={i + 1}>{t(m)}</option>)}</select></label>
        {digits("year", t("Year"), 4)}
      </div>
      <label className="mt-2 flex min-h-11 items-center gap-3"><input type="checkbox" checked={date.about} onChange={(e) => set({ ...date, about: e.target.checked })} className="size-6 accent-moss" />{t("I’m not certain of the date")}</label>
    </div>
  );
}

/** Picks any number of people who are already in the tree. */
export function People({ label, hint, people, chosen, set }: { label: string; hint?: string; people: (Who & { also: string[]; note?: string })[]; chosen: Who[]; set: (list: Who[]) => void }) {
  const t = useT();
  const [text, setText] = useState("");
  const left = people.filter((p) => !chosen.some((c) => c.id === p.id));
  return (
    <div>
      {chosen.length > 0 && <ul className="mb-2 flex flex-wrap gap-2">{chosen.map((c) => (
        <li key={c.id}><button type="button" onClick={() => set(chosen.filter((x) => x.id !== c.id))} aria-label={t("Leave out {name}", { name: c.name })} className="flex min-h-11 items-center gap-2 rounded-full bg-leaf px-4 font-semibold">{c.name}<span aria-hidden className="text-xl leading-none">×</span></button></li>
      ))}</ul>}
      <Suggest label={label} hint={hint} title={t("Tap to choose")} value={text} picked={null} options={left} onType={setText} onPick={(p) => { set([...chosen, { id: p.id, name: p.name }]); setText(""); }} />
      {text.trim().length > 2 && !left.some((p) => [p.name, ...p.also].some((n) => n.toLowerCase().includes(text.trim().toLowerCase()))) && <p className="mt-1 text-sm text-fern">{t("Nobody here by that name yet. You can add them later from a relative’s page.")}</p>}
    </div>
  );
}
