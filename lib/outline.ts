import { geoContains } from "d3-geo";
import type { View } from "./globe";

/**
 * Coasts and borders, ready to draw many times a second. Every point is turned into a spot on a unit
 * sphere once, along with how much the line would suffer without it. Drawing is then a few
 * multiplications per point, and points too small to see at this zoom are passed over.
 */
type Piece = { xyz: Float32Array; weight: Float32Array; mid: Vec; reach: number };
type Vec = [number, number, number];
type Ring = { pieces: { p: Piece; back: boolean }[]; mid: Vec; reach: number; rough: [number, number][] };
export type Land = { fill: Ring[]; coast: Piece[]; countries: Piece[]; states: Piece[] };
export type RawLand = { scale: number; arcs: number[][]; countries: number[][][][]; land: number[][][]; states: number[][] };

const RAD = Math.PI / 180, PIECE = 48;
const vec = (lng: number, lat: number): Vec => { const c = Math.cos(lat * RAD); return [c * Math.cos(lng * RAD), c * Math.sin(lng * RAD), Math.sin(lat * RAD)]; };
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const angle = (a: Vec, b: Vec) => Math.acos(Math.min(1, Math.max(-1, dot(a, b))));

/** Reads back points saved as steps from one to the next. */
export function unpack(steps: number[], scale: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0, x = 0, y = 0; i < steps.length; i += 2) out.push([(x += steps[i]) / scale, (y += steps[i + 1]) / scale]);
  return out;
}

/** How far each point stands out from the line without it (Douglas–Peucker), in globe radii. The ends always stay. */
function weigh(p: Float32Array) {
  const n = p.length / 3, w = new Float32Array(n), todo: [number, number, number][] = [[0, n - 1, Infinity]];
  w[0] = w[n - 1] = Infinity;
  while (todo.length) {
    const [a, b, most] = todo.pop()!;
    if (b - a < 2) continue;
    const ax = p[a * 3], ay = p[a * 3 + 1], az = p[a * 3 + 2], dx = p[b * 3] - ax, dy = p[b * 3 + 1] - ay, dz = p[b * 3 + 2] - az, len = dx * dx + dy * dy + dz * dz;
    let far = -1, at = a + 1;
    for (let i = a + 1; i < b; i++) {
      const x = p[i * 3] - ax, y = p[i * 3 + 1] - ay, z = p[i * 3 + 2] - az, t = len ? Math.min(1, Math.max(0, (x * dx + y * dy + z * dz) / len)) : 0;
      const d = (x - dx * t) ** 2 + (y - dy * t) ** 2 + (z - dz * t) ** 2;
      if (d > far) { far = d; at = i; }
    }
    w[at] = Math.min(most, Math.sqrt(far));
    todo.push([a, at, w[at]], [at, b, w[at]]);
  }
  return w;
}

/** Cuts a line into short pieces, so the ones off screen can be skipped. */
export function piecesOf(line: [number, number][]): Piece[] {
  // A long straight stretch, such as the 49th parallel, still has to bend with the globe.
  const flat: number[] = [];
  line.forEach(([lng, lat], i) => {
    if (i) {
      const [a, b] = line[i - 1], turn = ((lng - a + 540) % 360) - 180, n = Math.ceil(Math.max(Math.abs(turn), Math.abs(lat - b)) / 2);
      for (let k = 1; k < n; k++) flat.push(...vec(a + (turn * k) / n, b + ((lat - b) * k) / n));
    }
    flat.push(...vec(lng, lat));
  });
  const all = new Float32Array(flat), weight = weigh(all), n = weight.length, out: Piece[] = [];
  for (let from = 0; from < n - 1; from += PIECE) {
    const to = Math.min(n - 1, from + PIECE), xyz = all.subarray(from * 3, (to + 1) * 3), w = weight.slice(from, to + 1);
    w[0] = w[w.length - 1] = Infinity;
    out.push({ xyz, weight: w, ...capOf(xyz) });
  }
  return out;
}
/** The middle of some points, and the angle to the farthest of them. */
function capOf(xyz: Float32Array): { mid: Vec; reach: number } {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < xyz.length; i += 3) { x += xyz[i]; y += xyz[i + 1]; z += xyz[i + 2]; }
  const l = Math.hypot(x, y, z) || 1, mid: Vec = [x / l, y / l, z / l];
  let least = 1;
  for (let i = 0; i < xyz.length; i += 3) least = Math.min(least, xyz[i] * mid[0] + xyz[i + 1] * mid[1] + xyz[i + 2] * mid[2]);
  return { mid, reach: Math.acos(Math.max(-1, least)) };
}

export function readLand(raw: RawLand): Land {
  const lines = raw.arcs.map((a) => unpack(a, raw.scale)), arcs = lines.map(piecesOf);
  const id = (n: number) => (n < 0 ? ~n : n), uses = arcs.map(() => 0);
  for (const n of raw.countries.flat(3)) uses[id(n)]++;
  const fill = raw.land.flatMap((rings) => rings.map((ring, i): Ring => {
    const pieces = ring.flatMap((n) => (n < 0 ? arcs[~n].map((p) => ({ p, back: true })).reverse() : arcs[n].map((p) => ({ p, back: false }))));
    const xyz = new Float32Array(pieces.reduce((t, { p }) => t + p.xyz.length, 0));
    let at = 0;
    for (const { p } of pieces) { xyz.set(p.xyz, at); at += p.xyz.length; }
    const whole = ring.flatMap((n) => (n < 0 ? [...lines[~n]].reverse() : lines[n]).slice(0, -1)), every = Math.max(1, Math.floor(whole.length / 400));
    const rough = whole.filter((_, k) => k % every === 0);
    // The library reads a ring's direction as which side is inside. A hole runs the other way.
    if (i) rough.reverse();
    return { pieces, ...capOf(xyz), rough: [...rough, rough[0]] };
  }));
  return { fill, coast: arcs.flatMap((a, i) => (uses[i] === 1 ? a : [])), countries: arcs.flatMap((a, i) => (uses[i] > 1 ? a : [])), states: raw.states.flatMap((s) => piecesOf(unpack(s, raw.scale))) };
}

/** Where the globe is and which way it faces, worked out once per picture. */
export type Camera = { e: Vec; d: Vec; z: Vec; r: number; cx: number; cy: number; w: number; h: number; anti: [number, number] };
export function cameraFor(v: View, cx: number, cy: number, w: number, h: number): Camera {
  const L = v.lng * RAD, q = v.lat * RAD, sL = Math.sin(L), cL = Math.cos(L), sq = Math.sin(q), cq = Math.cos(q);
  return { e: [-sL, cL, 0], d: [sq * cL, sq * sL, -cq], z: [cq * cL, cq * sL, sq], r: v.r, cx, cy, w, h, anti: [v.lng + 180, -v.lat] };
}
/** Off the screen altogether. On screen, points are never farther apart than on the globe. */
const away = (c: Camera, mid: Vec, reach: number) => {
  const x = c.cx + c.r * dot(c.e, mid), y = c.cy + c.r * dot(c.d, mid), pad = reach * c.r + 4;
  return x < -pad || y < -pad || x > c.w + pad || y > c.h + pad;
};
/** Pixels a line may be off by before anyone could tell. */
const SLOP = 0.35;

/** Adds the visible parts of some lines to the path. */
export function trace(ctx: CanvasRenderingContext2D, c: Camera, pieces: Piece[]) {
  const { e, d, z, r, cx, cy } = c, least = SLOP / r;
  for (const p of pieces) {
    if (p.reach * r < 0.4 || dot(z, p.mid) < -Math.sin(Math.min(Math.PI / 2, p.reach)) || away(c, p.mid, p.reach)) continue;
    const { xyz, weight } = p;
    let pen = false;
    for (let i = 0, k = 0; i < weight.length; i++, k += 3) {
      if (weight[i] < least) continue;
      const a = xyz[k], b = xyz[k + 1], g = xyz[k + 2];
      if (a * z[0] + b * z[1] + g * z[2] < 0) { pen = false; continue; }
      const x = cx + r * (a * e[0] + b * e[1]), y = cy + r * (a * d[0] + b * d[1] + g * d[2]);
      if (pen) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      pen = true;
    }
  }
}

/**
 * Adds the land to the path, to be filled with the "evenodd" rule. What's behind the globe is pushed out to
 * its edge, straight away from the middle. That turns inside out when the land holds the exact far side
 * of the globe, so then the whole disc is added as well, which turns it back.
 */
export function traceLand(ctx: CanvasRenderingContext2D, c: Camera, rings: Ring[]) {
  const { e, d, z, r, cx, cy } = c, least = SLOP / r;
  for (const ring of rings) {
    const off = angle(z, ring.mid);
    if (off - ring.reach > Math.PI / 2 || ring.reach * r < 0.5) continue;
    const behind = off + ring.reach > Math.PI / 2;
    if (!behind && away(c, ring.mid, ring.reach)) continue;
    let pen = false, edge = NaN;
    const point = (p: Piece, i: number) => {
      const k = i * 3, a = p.xyz[k], b = p.xyz[k + 1], g = p.xyz[k + 2];
      const x = a * e[0] + b * e[1], y = a * d[0] + b * d[1] + g * d[2];
      if (a * z[0] + b * z[1] + g * z[2] >= 0) {
        edge = NaN;
        if (pen) ctx.lineTo(cx + r * x, cy + r * y); else ctx.moveTo(cx + r * x, cy + r * y);
      } else {
        const to = Math.atan2(y, x);
        if (!pen) ctx.moveTo(cx + r * Math.cos(to), cy + r * Math.sin(to));
        else if (Number.isNaN(edge)) ctx.lineTo(cx + r * Math.cos(to), cy + r * Math.sin(to));
        else {
          // Along the edge, not across the disc.
          let turn = to - edge;
          if (turn > Math.PI) turn -= 2 * Math.PI; else if (turn < -Math.PI) turn += 2 * Math.PI;
          if (Math.abs(turn) < 0.02) ctx.lineTo(cx + r * Math.cos(to), cy + r * Math.sin(to));
          else ctx.arc(cx, cy, r, edge, edge + turn, turn < 0);
        }
        edge = to;
      }
      pen = true;
    };
    for (const { p, back } of ring.pieces) {
      const n = p.weight.length;
      // Off screen, a straight line from end to end stays off screen too.
      if (away(c, p.mid, p.reach) && angle(z, p.mid) + p.reach < Math.PI / 2) { point(p, back ? n - 1 : 0); point(p, back ? 0 : n - 1); continue; }
      if (back) { for (let i = n - 1; i >= 0; i--) if (p.weight[i] >= least) point(p, i); } else for (let i = 0; i < n; i++) if (p.weight[i] >= least) point(p, i);
    }
    ctx.closePath();
    if (behind && Math.PI - off < ring.reach && geoContains({ type: "Polygon", coordinates: [ring.rough] }, c.anti)) { ctx.moveTo(cx + r, cy); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.closePath(); }
  }
}
