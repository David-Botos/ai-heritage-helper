/**
 * Finds faces in a picture with YuNet, a very small model (MIT, public/faces/SOURCE.md). It says where a face is, and its eyes, nose and mouth, never whose.
 * It runs on the phone, so no photo is sent anywhere, and its few kinds of layer are written out here to spare a download of several MB.
 */
export type Point = { x: number; y: number };
export type Box = { /** Middle and size, in the picture's pixels. */ x: number; y: number; w: number; h: number; score: number; /** The eyes, the nose and the corners of the mouth, each from the left. */ points: Point[] };
type Map3 = { c: number; h: number; w: number; d: Float32Array };

/** `weights` are read in order, as tools/faces.py wrote them: each layer's weights, then what it adds. */
function look(weights: Float32Array, rgba: ArrayLike<number>, width: number, height: number, sure = 0.6): Box[] {
  // The model halves the picture five times, so it's padded to a multiple of 32.
  const w = Math.ceil(width / 32) * 32, h = Math.ceil(height / 32) * 32;
  let at = 0;
  const take = (n: number) => weights.subarray(at, (at += n));

  /** 1×1: each new channel is a mix of the old ones. */
  const mix = (x: Map3, c: number): Map3 => {
    const k = take(c * x.c), b = take(c), n = x.h * x.w, d = new Float32Array(c * n);
    for (let o = 0; o < c; o++) {
      const out = d.subarray(o * n, (o + 1) * n).fill(b[o]);
      let i = 0;
      for (; i + 3 < x.c; i += 4) {
        const at = o * x.c + i, k0 = k[at], k1 = k[at + 1], k2 = k[at + 2], k3 = k[at + 3];
        const a0 = x.d.subarray(i * n, (i + 1) * n), a1 = x.d.subarray((i + 1) * n, (i + 2) * n), a2 = x.d.subarray((i + 2) * n, (i + 3) * n), a3 = x.d.subarray((i + 3) * n, (i + 4) * n);
        for (let p = 0; p < n; p++) out[p] += k0 * a0[p] + k1 * a1[p] + k2 * a2[p] + k3 * a3[p];
      }
      for (; i < x.c; i++) { const q = k[o * x.c + i], a = x.d.subarray(i * n, (i + 1) * n); for (let p = 0; p < n; p++) out[p] += q * a[p]; }
    }
    return { c, h: x.h, w: x.w, d };
  };
  /** 3×3 on one channel, with nothing beyond the edges. */
  const three = (src: Float32Array, W: number, H: number, k: Float32Array, out: Float32Array, step: number) => {
    for (let y = 0, o = 0; y < H; y += step) for (let x = 0; x < W; x += step, o++) {
      const p = y * W + x;
      if (x > 0 && y > 0 && x < W - 1 && y < H - 1) { out[o] += k[0] * src[p - W - 1] + k[1] * src[p - W] + k[2] * src[p - W + 1] + k[3] * src[p - 1] + k[4] * src[p] + k[5] * src[p + 1] + k[6] * src[p + W - 1] + k[7] * src[p + W] + k[8] * src[p + W + 1]; continue; }
      for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) if (x + i >= 0 && x + i < W && y + j >= 0 && y + j < H) out[o] += k[(j + 1) * 3 + i + 1] * src[p + j * W + i];
    }
  };
  const each = (x: Map3): Map3 => {
    const k = take(x.c * 9), b = take(x.c), n = x.h * x.w, d = new Float32Array(x.c * n);
    for (let c = 0; c < x.c; c++) three(x.d.subarray(c * n, (c + 1) * n), x.w, x.h, k.subarray(c * 9, c * 9 + 9), d.subarray(c * n, (c + 1) * n).fill(b[c]), 1);
    return { ...x, d };
  };
  const positive = (x: Map3) => { for (let i = 0; i < x.d.length; i++) if (x.d[i] < 0) x.d[i] = 0; return x; };
  const block = (x: Map3, c: number) => positive(each(mix(x, c)));
  const halve = (x: Map3): Map3 => {
    const W = x.w / 2, H = x.h / 2, d = new Float32Array(x.c * W * H);
    for (let c = 0, o = 0; c < x.c; c++) for (let y = 0; y < H; y++) for (let i = 0; i < W; i++, o++) { const p = (c * x.h + y * 2) * x.w + i * 2; d[o] = Math.max(x.d[p], x.d[p + 1], x.d[p + x.w], x.d[p + x.w + 1]); }
    return { c: x.c, h: H, w: W, d };
  };
  /** Adds the wider view, twice the size, to the closer one. */
  const join = (x: Map3, small: Map3): Map3 => {
    const d = x.d.slice();
    for (let c = 0, o = 0; c < x.c; c++) for (let y = 0; y < x.h; y++) for (let i = 0; i < x.w; i++, o++) d[o] += small.d[(c * small.h + (y >> 1)) * small.w + (i >> 1)];
    return { ...x, d };
  };

  // Blue, green, red: the order it was trained with.
  const seen = [2, 1, 0].map((from) => { const d = new Float32Array(w * h); for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) d[y * w + x] = rgba[(y * width + x) * 4 + from]; return d; });
  const k = take(16 * 27), b = take(16), n = (w * h) / 4, d = new Float32Array(16 * n);
  for (let o = 0; o < 16; o++) { const out = d.subarray(o * n, (o + 1) * n).fill(b[o]); seen.forEach((s, i) => three(s, w, h, k.subarray((o * 3 + i) * 9, (o * 3 + i) * 9 + 9), out, 2)); }
  let x = halve(block(positive({ c: 16, h: h / 2, w: w / 2, d }), 16));
  for (const c of [16, 32, 32, 64]) x = block(x, c);
  const near = block(block(halve(x), 64), 64), mid = block(block(halve(near), 64), 64), far = block(block(halve(mid), 64), 64);
  const p5 = block(far, 64), p4 = block(join(mid, p5), 64), p3 = block(join(near, p4), 64), levels = [p3, p4, p5];
  const heads = (c: number) => levels.map((l) => each(mix(l, c)));
  const kind = heads(1), box = heads(4), there = heads(1), marks = heads(10), part = (v: number) => 1 / (1 + Math.exp(-v));

  const found: Box[] = [];
  levels.forEach(({ w: W, h: H }, l) => {
    const size = 8 << l, n = W * H, B = box[l].d, M = marks[l].d;
    for (let p = 0; p < n; p++) {
      const score = Math.sqrt(part(kind[l].d[p]) * part(there[l].d[p]));
      if (score >= sure) found.push({ x: ((p % W) + B[p]) * size, y: (Math.floor(p / W) + B[n + p]) * size, w: Math.exp(B[2 * n + p]) * size, h: Math.exp(B[3 * n + p]) * size, score,
        points: [0, 1, 2, 3, 4].map((i) => ({ x: ((p % W) + M[2 * i * n + p]) * size, y: (Math.floor(p / W) + M[(2 * i + 1) * n + p]) * size })) });
    }
  });
  return once(found.filter((f) => f.x > 0 && f.y > 0 && f.x < width && f.y < height));
}

/** The same face is found several times. The surest one stays. */
function once(found: Box[]) {
  const kept: Box[] = [];
  for (const f of found.sort((a, b) => b.score - a.score)) {
    const twice = kept.some((g) => {
      const over = Math.max(0, Math.min(f.x + f.w / 2, g.x + g.w / 2) - Math.max(f.x - f.w / 2, g.x - g.w / 2)) * Math.max(0, Math.min(f.y + f.h / 2, g.y + g.h / 2) - Math.max(f.y - f.h / 2, g.y - g.h / 2));
      return over > 0.3 * (f.w * f.h + g.w * g.h - over);
    });
    if (!twice) kept.push(f);
  }
  return kept;
}

/** Looks twice: closely, and at half the size, where the blur and speckle of an old photo mostly go away. */
export function facesIn(weights: Float32Array, rgba: ArrayLike<number>, width: number, height: number): Box[] {
  const w = width >> 1, h = height >> 1, small = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) { const i = (y * 2 * width + x * 2) * 4 + c; small[(y * w + x) * 4 + c] = (rgba[i] + rgba[i + 4] + rgba[i + width * 4] + rgba[i + width * 4 + 4]) / 4; }
  return once([...look(weights, rgba, width, height), ...look(weights, small, w, h).map((f) => ({ ...f, x: f.x * 2, y: f.y * 2, w: f.w * 2, h: f.h * 2, points: f.points.map((p) => ({ x: p.x * 2, y: p.y * 2 })) }))]);
}
