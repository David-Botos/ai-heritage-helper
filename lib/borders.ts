import { piecesOf, unpack } from "./outline";

/**
 * The world's borders as they were, so a place can be seen in the country it was in at the time.
 * One file per year in public/borders, built by tools/borders.mjs and served by this app, so the
 * map still calls no outside service. They are fetched only when a year needs them.
 */
type Raw = { scale: number; lines: { sure: number; pts: number[] }[]; countries: { name: string; at: [number, number]; reach: number; rings: number[][] }[] };
export type Country = { name: string; middle: [number, number]; reach: number; rings: [number, number][][] };
export type Borders = {
  /** Grouped by the source's own confidence in where a border ran, 1 to 5. A vague border is drawn fainter. */
  lines: { sure: number; pieces: ReturnType<typeof piecesOf> }[];
  /** Widest first, so they get first pick of the room for names. */
  countries: Country[];
};

/** The years we hold. A year between two of them is shown with the last one before it. */
export const YEARS = [1880, 1900, 1914, 1920, 1930, 1938, 1945, 1960, 1994, 2010];

/** Which snapshot to show for a year: the newest one that had already happened. */
export function snapshotFor(year: number) {
  let found = YEARS[0];
  for (const y of YEARS) if (y <= year) found = y;
  return found;
}

const held = new Map<number, Borders>();
const asked = new Map<number, Promise<Borders | null>>();

/** The outlines for a year, if they are already here. Painting can't wait. */
export const bordersHeld = (year: number) => held.get(year);

/** Fetches a year's outlines once. A year that won't load is left out rather than retried forever. */
export function loadBorders(year: number): Promise<Borders | null> {
  let job = asked.get(year);
  if (!job) {
    job = fetch(`/borders/${year}.json?v=2`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((raw: Raw) => {
        const ready: Borders = {
          lines: [1, 2, 3, 4, 5].map((sure) => ({ sure, pieces: raw.lines.filter((l) => l.sure === sure).flatMap((l) => piecesOf(unpack(l.pts, raw.scale))) })).filter((l) => l.pieces.length),
          countries: raw.countries.map((c) => ({ name: c.name, middle: c.at, reach: c.reach, rings: c.rings.map((r) => unpack(r, 100)) })).sort((a, b) => b.reach - a.reach),
        };
        held.set(year, ready);
        return ready;
      })
      .catch(() => null);
    asked.set(year, job);
  }
  return job;
}

/** Is this point in the country? Good to about ten kilometres. */
export const holds = (c: Country, lng: number, lat: number) => {
  const x = ((((lng + 180) % 360) + 360) % 360) - 180;
  return c.rings.some((r) => {
    let odd = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > lat !== r[j][1] > lat && x < ((r[j][0] - r[i][0]) * (lat - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) odd = !odd;
    return odd;
  });
};
