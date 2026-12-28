import { facesIn, type Box } from "./face-net";
import { printOf, SIDE, straighten } from "./face-print";

/** Works beside the page, so the page never waits for it. With `spots`, it also turns those faces into numbers (lib/face-print.ts). */
type Ask = { id: number; url: string; spots?: { x: number; y: number }[] };
const here = self as unknown as { onmessage: (e: MessageEvent<Ask>) => void; postMessage: (m: unknown) => void };
const LONG = 640, /** Smaller than this, in dots, a face says too little about whose it is. */ SMALL = 40, /** A face on its own: the cut-out, and how much of it the face fills. */ CLOSE = 320, FACE = 160;
let finder: Promise<Float32Array> | null = null, knower: Promise<ArrayBuffer> | null = null;
const seen = new Map<string, Box[]>();
const get = async (url: string) => { const r = await fetch(url); if (!r.ok) throw new Error(String(r.status)); return r; };
const paper = (w: number, h: number) => { const ctx = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true })!; ctx.imageSmoothingQuality = "high"; return ctx; };

/** The faces, as parts of the picture's width and height. */
async function find(bitmap: ImageBitmap, url: string) {
  const known = seen.get(url);
  if (known) return known;
  const weights = await (finder ??= get(new URL("/faces/yunet.bin?v=2", url).href).then(async (r) => new Float32Array(await r.arrayBuffer())));
  const k = LONG / Math.max(bitmap.width, bitmap.height), width = Math.max(1, Math.round(bitmap.width * k)), height = Math.max(1, Math.round(bitmap.height * k)), ctx = paper(width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  const faces = facesIn(weights, ctx.getImageData(0, 0, width, height).data, width, height).map((f) => ({ ...f, x: f.x / width, y: f.y / height, w: f.w / width, h: f.h / height, points: f.points.map((p) => ({ x: p.x / width, y: p.y / height })) }));
  seen.set(url, faces);
  return faces;
}

/** One face again, cut out at a standard size. Where its eyes are found shifts a little with how big it is, and shrinking a close-up in one go leaves it jagged. Both change its numbers. */
async function closer(bitmap: ImageBitmap, face: Box) {
  const weights = await finder!, width = face.w * bitmap.width, height = face.h * bitmap.height, side = Math.max(width, height) * (CLOSE / FACE), cx = face.x * bitmap.width, cy = face.y * bitmap.height, k = CLOSE / side;
  // By halves, so that every dot counts.
  const ctx = paper(CLOSE, CLOSE);
  let from: ImageBitmap | OffscreenCanvas = bitmap, left = cx - side / 2, top = cy - side / 2, size = side;
  while (size > CLOSE * 2) {
    const half = Math.ceil(size / 2), next = paper(half, half);
    next.drawImage(from, left, top, size, size, 0, 0, half, half);
    from = next.canvas; left = top = 0; size = half;
  }
  ctx.drawImage(from, left, top, size, size, 0, 0, CLOSE, CLOSE);
  const mid = CLOSE / 2, again = facesIn(weights, ctx.getImageData(0, 0, CLOSE, CLOSE).data, CLOSE, CLOSE).filter((f) => Math.hypot(f.x - mid, f.y - mid) < FACE / 3).sort((a, b) => b.score - a.score)[0];
  return { canvas: ctx.canvas, points: again?.points ?? face.points.map((p) => ({ x: (p.x * bitmap.width - cx) * k + mid, y: (p.y * bitmap.height - cy) * k + mid })) };
}

async function print(bitmap: ImageBitmap, face: Box | undefined, url: string) {
  if (!face || face.h * bitmap.height < SMALL) return null;
  const model = await (knower ??= get(new URL("/faces/sface.bin?v=1", url).href).then((r) => r.arrayBuffer())), near = await closer(bitmap, face);
  const { a, b, e, f } = straighten(near.points), ctx = paper(SIDE, SIDE);
  ctx.setTransform(a, b, -b, a, e, f);
  ctx.drawImage(near.canvas, 0, 0);
  return Array.from(printOf(model, ctx.getImageData(0, 0, SIDE, SIDE).data));
}

here.onmessage = async ({ data: { id, url, spots } }) => {
  try {
    const bitmap = await createImageBitmap(await (await get(url)).blob()), faces = await find(bitmap, url);
    if (!spots) here.postMessage({ id, answer: faces.map(({ x, y, w, h }) => ({ x, y, w, h })) });
    else {
      const prints = [];
      for (const s of spots) prints.push(await print(bitmap, faces.find((f) => Math.abs(f.x - s.x) < f.w * 0.75 && Math.abs(f.y - s.y) < f.h * 0.75), url));
      here.postMessage({ id, answer: prints });
    }
    bitmap.close();
  } catch {
    finder = knower = null; seen.clear();
    here.postMessage({ id, answer: null });
  }
};
