/**
 * Turns one face into 128 numbers that come out alike for the same person, with SFace (Apache 2.0, public/faces/SOURCE.md).
 * It runs on the phone. The picture never leaves it, only the numbers do, and what's done with them is in 0022_recognise.sql.
 */
import type { Point } from "./face-net";

export const SIDE = 112;
/** Where the eyes, the nose and the corners of the mouth belong in the little picture the model was trained on. */
const PLACES = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]] as const;

/** How to turn, size and move a picture so the face sits where it belongs: x' = a·x − b·y + e, y' = b·x + a·y + f. */
export function straighten(points: Point[]) {
  const mean = (list: readonly (readonly [number, number])[], i: 0 | 1) => list.reduce((s, p) => s + p[i], 0) / list.length;
  const from = points.map((p) => [p.x, p.y] as const), fx = mean(from, 0), fy = mean(from, 1), tx = mean(PLACES, 0), ty = mean(PLACES, 1);
  let a = 0, b = 0, size = 0;
  from.forEach(([x, y], i) => { const u = x - fx, v = y - fy, p = PLACES[i][0] - tx, q = PLACES[i][1] - ty; a += u * p + v * q; b += u * q - v * p; size += u * u + v * v; });
  a /= size; b /= size;
  return { a, b, e: tx - a * fx + b * fy, f: ty - b * fx - a * fy };
}

/** The slow part again, several times faster (tools/mix.wat). Null on a phone that can't run it, which then does it the plain way. */
const MIX = "AGFzbQEAAAABDAFgCH9/f39/f39/AAMCAQAFBAEAoAEHCwIBbQIAA21peAAACuwDAekDAwF9B38KeyAHQQJ0IQ8DQCACKgIAIQggAyoCAP0TIREgBCAPaiEOIAQhDQNAIA0gEf0LBAAgDUEQaiINIA5JDQALQQAhCSAAIQoDQCAIIAEsAACylP0TIRIgCCABLAABspT9EyETIAggASwAArKU/RMhFCAIIAEsAAOylP0TIRUgCCABLAAEspT9EyEWIAggASwABbKU/RMhFyAIIAEsAAaylP0TIRggCCABLAAHspT9EyEZIAQhDSAKIQsDQCAN/QAEACEQIAshDCAQIBIgDP0ABAD95gH95AEhECAMIA9qIQwgECATIAz9AAQA/eYB/eQBIRAgDCAPaiEMIBAgFCAM/QAEAP3mAf3kASEQIAwgD2ohDCAQIBUgDP0ABAD95gH95AEhECAMIA9qIQwgECAWIAz9AAQA/eYB/eQBIRAgDCAPaiEMIBAgFyAM/QAEAP3mAf3kASEQIAwgD2ohDCAQIBggDP0ABAD95gH95AEhECAMIA9qIQwgECAZIAz9AAQA/eYB/eQBIRAgDCAPaiEMIA0gEP0LBAAgC0EQaiELIA1BEGoiDSAOSQ0ACyABQQhqIQEgCiAPQQN0aiEKIAlBCGoiCSAFSQ0ACyACQQRqIQIgA0EEaiEDIA4hBCAGQQFrIgYNAAsL";
type Fast = { m: WebAssembly.Memory; mix: (x: number, k: number, scale: number, add: number, d: number, from: number, to: number, n: number) => void };
let fast: Fast | null | undefined;
function quick(): Fast | null {
  if (fast === undefined) try { fast = new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from(atob(MIX), (c) => c.charCodeAt(0)))).exports as unknown as Fast; } catch { fast = null; }
  return fast;
}

/** What each step does: `[channels, stride]` mixes neighbours within a channel, a plain number mixes the channels. */
const STEPS: (number | [number])[] = [[1], 64, [2], 128, [1], 128, [2], 256, [1], 256, [2], 512, [1], 512, [1], 512, [1], 512, [1], 512, [1], 512, [2], 1024, [1], 1024];

/** `file` is what tools/faces.py wrote: how many numbers, the numbers, then the weights as whole numbers. `rgba` is 112 by 112. */
export function printOf(file: ArrayBuffer, rgba: ArrayLike<number>, help = quick()): Float32Array {
  const count = new Uint32Array(file, 0, 1)[0], numbers = new Float32Array(file, 4, count), weights = new Int8Array(file, 4 + count * 4);
  let at = 0, w8 = 0, side = SIDE, channels = 3;
  const take = (n: number) => numbers.subarray(at, (at += n)), heavy = (n: number) => weights.subarray(w8, (w8 += n));
  let x = new Float32Array(3 * SIDE * SIDE);
  for (let c = 0; c < 3; c++) for (let p = 0; p < SIDE * SIDE; p++) x[c * SIDE * SIDE + p] = (rgba[p * 4 + c] - 127.5) / 128;

  /** 3×3 from one channel onto another, with nothing beyond the edges. */
  const three = (src: Float32Array, from: number, W: number, k: Int8Array, ka: number, scale: number, out: Float32Array, to: number, step: number) => {
    const k0 = k[ka] * scale, k1 = k[ka + 1] * scale, k2 = k[ka + 2] * scale, k3 = k[ka + 3] * scale, k4 = k[ka + 4] * scale, k5 = k[ka + 5] * scale, k6 = k[ka + 6] * scale, k7 = k[ka + 7] * scale, k8 = k[ka + 8] * scale;
    for (let y = 0, o = to; y < W; y += step) for (let i = 0; i < W; i += step, o++) {
      const p = from + y * W + i, l = i > 0, r = i < W - 1;
      let sum = k4 * src[p];
      if (l) sum += k3 * src[p - 1];
      if (r) sum += k5 * src[p + 1];
      if (y > 0) { sum += k1 * src[p - W]; if (l) sum += k0 * src[p - W - 1]; if (r) sum += k2 * src[p - W + 1]; }
      if (y < W - 1) { sum += k7 * src[p + W]; if (l) sum += k6 * src[p + W - 1]; if (r) sum += k8 * src[p + W + 1]; }
      out[o] += sum;
    }
  };
  /** What's below nothing counts for less, by a share of its own in each channel. */
  const bend = (d: Float32Array, n: number, slope: Float32Array) => { for (let c = 0, i = 0; c < slope.length; c++) for (const end = i + n, s = slope[c]; i < end; i++) if (d[i] < 0) d[i] *= s; };

  {
    const scale = take(32), add = take(32), slope = take(32), k = heavy(32 * 27), n = side * side, d = new Float32Array(32 * n);
    for (let o = 0; o < 32; o++) { d.fill(add[o], o * n, (o + 1) * n); for (let i = 0; i < 3; i++) three(x, i * n, side, k, (o * 3 + i) * 9, scale[o], d, o * n, 1); }
    bend(d, n, slope); x = d; channels = 32;
  }
  for (const step of STEPS) {
    const n = side * side;
    if (typeof step === "number") {
      const scale = take(step), add = take(step), slope = take(step), k = heavy(step * channels), d = new Float32Array(step * n);
      if (help) {
        // Side by side in its memory: the scales, what's added, the weights, what comes in, and what goes out. Each starts on a multiple of 16.
        const adds = step * 4, ks = adds + step * 4, from = ks + k.length, to = from + x.length * 4 + 16;
        new Float32Array(help.m.buffer, 0, step).set(scale); new Float32Array(help.m.buffer, adds, step).set(add); new Int8Array(help.m.buffer, ks, k.length).set(k); new Float32Array(help.m.buffer, from, x.length).set(x);
        help.mix(from, ks, 0, adds, to, channels, step, n);
        d.set(new Float32Array(help.m.buffer, to, d.length));
      } else for (let o = 0; o < step; o++) {
        const to = o * n, s = scale[o], row = o * channels;
        d.fill(add[o], to, to + n);
        for (let i = 0; i < channels; i += 8) {
          const r = row + i, k0 = k[r] * s, k1 = k[r + 1] * s, k2 = k[r + 2] * s, k3 = k[r + 3] * s, k4 = k[r + 4] * s, k5 = k[r + 5] * s, k6 = k[r + 6] * s, k7 = k[r + 7] * s;
          for (let p = 0, a = i * n; p < n; p++, a++) d[to + p] += k0 * x[a] + k1 * x[a + n] + k2 * x[a + 2 * n] + k3 * x[a + 3 * n] + k4 * x[a + 4 * n] + k5 * x[a + 5 * n] + k6 * x[a + 6 * n] + k7 * x[a + 7 * n];
        }
      }
      bend(d, n, slope); x = d; channels = step;
    } else {
      const half = Math.ceil(side / step[0]), m = half * half, scale = take(channels), add = take(channels), slope = take(channels), k = heavy(channels * 9), d = new Float32Array(channels * m);
      for (let c = 0; c < channels; c++) { d.fill(add[c], c * m, (c + 1) * m); three(x, c * n, side, k, c * 9, scale[c], d, c * m, step[0]); }
      bend(d, m, slope); x = d; side = half;
    }
  }
  const scale = take(128), add = take(128), k = heavy(128 * x.length), out = new Float32Array(128);
  let length = 0;
  for (let o = 0; o < 128; o++) { let sum = 0; for (let i = 0, r = o * x.length; i < x.length; i++) sum += k[r + i] * x[i]; out[o] = sum * scale[o] + add[o]; length += out[o] ** 2; }
  // All of them the same length, so two faces are compared by adding up the products.
  length = Math.sqrt(length) || 1;
  for (let o = 0; o < 128; o++) out[o] /= length;
  return out;
}
