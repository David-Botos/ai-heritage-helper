import { mark } from "@/lib/i18n";
export const MONTHS: string[] = [mark("January"), mark("February"), mark("March"), mark("April"), mark("May"), mark("June"), mark("July"), mark("August"), mark("September"), mark("October"), mark("November"), mark("December")];
export type DateParts = { day: string; month: string; year: string; about: boolean };

/** Splits a saved date such as “3 May 1961”, “about 1930” or “17 February” into its parts. Null if it’s worded some other way. */
export function partsOf(text: string | null): DateParts | null {
  if (!text) return { day: "", month: "", year: "", about: false };
  const m = text.match(/^(about )?(?:(\d{1,2}) (?=[A-Z]))?(?:([A-Z][a-z]+)(?: |$))?(\d{4})?$/), month = m?.[3] ? MONTHS.indexOf(m[3]) + 1 : 0;
  if (!m || (m[3] && !month) || (!month && !m[4])) return null;
  return { day: m[2] ?? "", month: month ? String(month) : "", year: m[4] ?? "", about: !!m[1] };
}
