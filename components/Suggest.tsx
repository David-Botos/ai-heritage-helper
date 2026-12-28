"use client";
import { useId } from "react";
import { plain } from "@/lib/search";

export const FIELD = "mt-1 min-h-12 w-full rounded-xl border-2 border-moss bg-white px-3 text-ink";

/** A text box that offers what’s already saved, so nobody adds the same person or place twice. */
export function Suggest<T extends { id: string; name: string; also?: string[]; note?: string }>({ label, hint, value, picked, options, title, onType, onPick }: {
  label: string; hint?: string; value: string; picked: string | null; options: T[]; title: string; onType: (text: string) => void; onPick: (option: T) => void;
}) {
  const id = useId(), words = plain(value).split(/\s+/).filter(Boolean);
  const score = (o: T) => { const names = [o.name, ...(o.also ?? [])].map(plain); return names.some((n) => words.every((w) => n.includes(w))) ? 2 : words.some((w) => w.length > 2 && names.some((n) => n.split(/[\s,]+/).includes(w))) ? 1 : 0; };
  const found = picked || value.trim().length < 2 ? [] : options.map((o) => ({ o, s: score(o) })).filter((x) => x.s).sort((a, b) => b.s - a.s).slice(0, 5);
  return (
    <div>
      <label htmlFor={id} className="font-semibold">{label}</label>
      {hint && <p className="text-sm text-fern">{hint}</p>}
      <input id={id} value={value} maxLength={120} autoComplete="off" autoCapitalize="words" onChange={(e) => onType(e.target.value)} className={FIELD} />
      {found.length > 0 && (
        <div className="mt-2 rounded-xl bg-leaf/50 p-3">
          <p className="text-sm font-semibold">{title}</p>
          <ul>{found.map(({ o }) => (
            <li key={o.id}><button type="button" onClick={() => onPick(o)} className="flex min-h-11 w-full flex-wrap items-center gap-x-2 text-left"><strong className="underline underline-offset-4">{o.name}</strong>{(o.note || !!o.also?.length) && <span className="text-sm">{[o.note, o.also?.length && `also ${o.also.slice(0, 2).join(", ")}`].filter(Boolean).join(", ")}</span>}</button></li>
          ))}</ul>
        </div>
      )}
    </div>
  );
}
