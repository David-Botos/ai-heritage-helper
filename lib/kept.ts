import { useEffect, useState } from "react";

// What someone has typed or was sending, until it’s saved or the app is closed. Loading the page again doesn’t lose it.
export const kept = (key: string) => { try { return sessionStorage.getItem(key); } catch { return null; } };
export const hold = (key: string, text: string) => { try { sessionStorage.setItem(key, text); } catch {} };
export const forget = (key: string) => { try { sessionStorage.removeItem(key); } catch {} };

/** Text for a box that stays there after loading the page again. Once it’s saved, `forget(key)`. */
export function useKept(key: string) {
  const [text, setText] = useState("");
  // The server has nothing kept, so it’s read once the page is up.
  useEffect(() => setText((now) => now || (kept(key) ?? "")), [key]);
  return [text, (next: string) => { setText(next); hold(key, next); }] as const;
}
