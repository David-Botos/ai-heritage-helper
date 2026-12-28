/** Where a face is in a picture: its middle and size, as parts of the picture's width and height. */
export type Spot = { x: number; y: number; w: number; h: number };

let worker: Worker | null = null, next = 0;
const waiting = new Map<number, (answer: unknown) => void>(), known = new Map<string, Promise<Spot[] | null>>();

/** People further back than this, next to the biggest face, are passers-by. */
const FAR = 0.3;

/** Null when the phone couldn't look. */
const ask = <T>(path: string, spots?: { x: number; y: number }[]) => new Promise<T | null>((done) => {
  try {
    if (!worker) {
      worker = new Worker(new URL("./faces.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }: MessageEvent<{ id: number; answer: unknown }>) => { waiting.get(data.id)?.(data.answer); waiting.delete(data.id); };
      worker.onerror = () => { for (const tell of waiting.values()) tell(null); waiting.clear(); worker = null; };
    }
    waiting.set(++next, (answer) => done(answer as T | null));
    worker.postMessage({ id: next, spots, url: new URL(`/picture?page=${encodeURIComponent(path)}`, location.origin).href });
  } catch { done(null); }
});

/** The faces in a stored picture, from left to right. The phone does the looking (lib/face-net.ts). Null when it couldn't look. */
export function findFaces(path: string): Promise<Spot[] | null> {
  const before = known.get(path);
  if (before) return before;
  const looking = ask<Spot[]>(path).then((faces) => {
    if (!faces) { known.delete(path); return null; }
    const most = Math.max(...faces.map((f) => f.h));
    return faces.filter((f) => f.h >= most * FAR).sort((a, b) => a.x - b.x);
  });
  known.set(path, looking);
  return looking;
}

/**
 * These faces as numbers to compare people by (lib/face-print.ts). Null for one that's too small or that this phone doesn't find.
 * The first time, it downloads about 10 MB, so it's only asked for once someone in the family has said yes to being recognised.
 */
export const printFaces = (path: string, spots: { x: number; y: number }[]) => ask<(number[] | null)[]>(path, spots);

/** Has someone marked this face? The database draws the same line (same_face in 0021_who_and_when.sql). */
export const isFace = (mark: { x: number; y: number }, face: Spot) => Math.abs(mark.x - face.x) < face.w * 0.75 && Math.abs(mark.y - face.y) < face.h * 0.75;
/** The face someone marked, if it's one of these. */
export const faceAt = (faces: Spot[], x: number, y: number) => faces.filter((f) => Math.abs(f.x - x) < f.w && Math.abs(f.y - y) < f.h).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
