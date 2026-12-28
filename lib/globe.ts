import { cellToBoundary, cellToLatLng, getHexagonEdgeLengthAvg, gridDiskDistances, latLngToCell, UNITS } from "h3-js";
import type { Place, Stay } from "./journeys";

export type View = { lng: number; lat: number; r: number }; // r: the globe's radius in pixels
export type Hex = { ring: [number, number][]; lng: number; lat: number; heat: number };
const RAD = Math.PI / 180;

/** Where a point lands relative to the globe's centre, in radii. z below 0 is the far side. */
export function spot(v: View, lng: number, lat: number) {
  const l = (lng - v.lng) * RAD, p = lat * RAD, q = v.lat * RAD;
  return { x: Math.cos(p) * Math.sin(l), y: -(Math.cos(q) * Math.sin(p) - Math.sin(q) * Math.cos(p) * Math.cos(l)), z: Math.sin(q) * Math.sin(p) + Math.cos(q) * Math.cos(p) * Math.cos(l) };
}

/** Points along the shortest way over the globe. */
export function arc(a: Place, b: Place, steps = 48): [number, number][] {
  return Array.from({ length: steps + 1 }, (_, i) => { const p = between(a, b, i / steps); return [p.lng, p.lat]; });
}

/** The view that shows all these places in a box of w by h pixels. */
export function fitTo(places: { lng: number; lat: number }[], w: number, h: number, maxR = 5200): View {
  // Start from the middle of the points as they sit on the globe, so a group either side of the Pacific isn't centred on Africa.
  const sum = (f: (lng: number, lat: number) => number) => places.reduce((t, p) => t + f(p.lng * RAD, p.lat * RAD), 0);
  const x = sum((g, a) => Math.cos(a) * Math.cos(g)), y = sum((g, a) => Math.cos(a) * Math.sin(g)), z = sum((_, a) => Math.sin(a));
  const v = { lng: Math.atan2(y, x) / RAD, lat: Math.atan2(z, Math.hypot(x, y)) / RAD, r: 1 };
  // The middle of the coordinates isn't the middle of what's seen, so nudge it a few times.
  for (let i = 0; i < 12; i++) {
    const s = places.map((p) => spot(v, p.lng, p.lat)), mid = (k: "x" | "y") => (Math.min(...s.map((q) => q[k])) + Math.max(...s.map((q) => q[k]))) / 2;
    v.lng += (mid("x") * 50) / Math.cos(v.lat * RAD);
    v.lat = Math.max(-75, Math.min(75, v.lat - mid("y") * 50));
  }
  const s = places.map((p) => spot(v, p.lng, p.lat)), half = (k: "x" | "y") => Math.max(0.0001, ...s.map((q) => Math.abs(q[k])));
  v.r = Math.min(maxR, w / 2 / half("x"), h / 2 / half("y"));
  return v;
}

/** Hexagons never get finer than what we know: a country stays wide however far you zoom in. */
const FINEST = { town: 6, county: 4, region: 3, country: 2 };
const EDGE_KM = [1, 2, 3, 4, 5, 6].map((res) => getHexagonEdgeLengthAvg(res, UNITS.km));
export const detailFor = (r: number) => Math.max(1, EDGE_KM.filter((km) => (km / 6371) * r >= 5.5).length);

const shapes = new Map<string, Omit<Hex, "heat">>();
function shape(cell: string) {
  let s = shapes.get(cell);
  if (!s) { const [lat, lng] = cellToLatLng(cell); shapes.set(cell, (s = { lat, lng, ring: cellToBoundary(cell, true) as [number, number][] })); }
  return s;
}
const SPREAD = [1, 0.5, 0.18];

/**
 * The heat at one level of detail. Each person counts once per hexagon however many records they left there,
 * and spills into the hexagons around it. `weigh` says how much a stay counts for now; 0 leaves it out.
 * `wide` holds the places we only know as a county, region or country, when the view is finer than that.
 */
export function heatmap(stays: Stay[], detail: number, weigh: (s: Stay) => number) {
  const fine = new Map<string, Map<string, number>>(), wide = new Map<string, Map<string, number>>();
  for (const s of stays) {
    const w = weigh(s);
    if (!w) continue;
    const res = Math.min(detail, FINEST[s.place.precision]), into = res < detail ? wide : fine;
    const cell = latLngToCell(s.place.lat, s.place.lng, res);
    const who = into.get(cell) ?? new Map<string, number>();
    who.set(s.person, Math.max(who.get(s.person) ?? 0, w));
    into.set(cell, who);
  }
  const total = (who: Map<string, number>) => [...who.values()].reduce((a, b) => a + b, 0);
  const heat = new Map<string, number>();
  for (const [cell, who] of fine) gridDiskDistances(cell, SPREAD.length - 1).forEach((ring, k) => ring.forEach((near) => heat.set(near, (heat.get(near) ?? 0) + total(who) * SPREAD[k])));
  const hexes = (m: Iterable<[string, number]>): Hex[] => [...m].map(([cell, n]) => ({ ...shape(cell), heat: n }));
  return { fine: hexes(heat), wide: hexes([...wide].map(([c, who]) => [c, total(who)] as [string, number])) };
}

/**
 * A flight from one view to another that pulls back to see the whole way and then comes in again, so
 * the ground never rushes past (van Wijk and Nuij, 2003). `along` is how far over the ground it has come,
 * 0 to 1, and `long` how much of a journey it is, for choosing how many seconds to give it.
 */
export function flight(a: View, b: View, width: number) {
  const RHO = Math.SQRT2, end = { lng: b.lng, lat: b.lat }, line = (t: number) => between(a, end, t);
  const u = Math.max(1e-6, distance(a, b)), w0 = width / a.r, w1 = width / b.r;
  const flat = u < 0.02 * Math.min(w0, w1);
  const k = (w: number, sign: number) => { const n = (w1 * w1 - w0 * w0 + sign * RHO ** 4 * u * u) / (2 * w * RHO ** 2 * u); return Math.asinh(-n); };
  const r0 = flat ? 0 : k(w0, 1), r1 = flat ? 0 : k(w1, -1), long = flat ? Math.abs(Math.log(w1 / w0)) / RHO : (r1 - r0) / RHO;
  return {
    long,
    at(t: number): { view: View; along: number } {
      if (t >= 1) return { view: { ...b }, along: 1 };
      if (flat) return { view: { ...line(t), r: a.r * (b.r / a.r) ** t }, along: t };
      const s = RHO * long * t + r0, along = Math.min(1, Math.max(0, (w0 / (RHO ** 2 * u)) * (Math.cosh(r0) * Math.tanh(s) - Math.sinh(r0))));
      return { view: { ...line(along), r: (width * Math.cosh(s)) / (w0 * Math.cosh(r0)) }, along };
    },
  };
}
type Point = { lng: number; lat: number };
const unit = (p: Point) => [Math.cos(p.lat * RAD) * Math.cos(p.lng * RAD), Math.cos(p.lat * RAD) * Math.sin(p.lng * RAD), Math.sin(p.lat * RAD)];
export const distance = (a: Point, b: Point) => { const u = unit(a), w = unit(b); return Math.acos(Math.max(-1, Math.min(1, u[0] * w[0] + u[1] * w[1] + u[2] * w[2]))); };
/** The point a share of the way along the shortest line over the globe. */
function between(a: Point, b: Point, t: number): Point {
  const u = unit(a), w = unit(b), d = distance(a, b);
  if (d < 1e-6) return { lng: b.lng, lat: b.lat };
  const m = Math.sin((1 - t) * d) / Math.sin(d), n = Math.sin(t * d) / Math.sin(d), [x, y, z] = u.map((c, i) => c * m + w[i] * n);
  return { lng: Math.atan2(y, x) / RAD, lat: Math.atan2(z, Math.hypot(x, y)) / RAD };
}
