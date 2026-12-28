#!/usr/bin/env node
// Builds the outlines the map draws: today's coasts, countries and states (lib/land.json and
// public/land.json), and the borders as they were, one file per year (public/borders).
//
//   node tools/borders.mjs                 the coasts, and the years the archive needs
//   node tools/borders.mjs 1815 1783       only these years, to add older ones
//   node tools/borders.mjs --build         the years the archive needs, if HISTORICAL_BORDERS=1. Every build runs this
//                                          and keeps the result in .next/cache until this file changes
//
// Historical outlines come from aourednik/historical-basemaps (GPL-3.0),
// so they are never committed here; coasts from world-atlas and
// us-atlas (ISC). They are stored with the app so the map still calls nobody. The historical files draw
// their own, rougher coasts, so only the inland borders are kept: the coast comes from one place.
// Downloads land outside the repository; only the finished files are written into it.
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { geoCentroid, geoDistance } from "d3-geo";
import { feature } from "topojson-client";

const run = promisify(execFile);
const SOURCE = "https://raw.githubusercontent.com/aourednik/historical-basemaps/2bc211ee968eef5706857a171e68c199ae47c80f/geojson";
const DEFAULT = [1880, 1900, 1914, 1920, 1930, 1938, 1945, 1960, 1994, 2010];
const at = (path) => new URL(`../${path}`, import.meta.url).pathname;
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
/** Degrees. FINE is about a kilometre, below what shows at the story's zoom. */
const FINE = 0.012, ROUGH = 0.15;

/** Drops points that lie within `tol` degrees of the line without them, as seen on the ground. */
function thin(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length), todo = [[0, pts.length - 1]];
  keep[0] = keep[pts.length - 1] = 1;
  while (todo.length) {
    const [a, b] = todo.pop();
    let far = 0, which = -1;
    for (let i = a + 1; i < b; i++) { const d = toSegment(pts[i], pts[a], pts[b]); if (d > far) { far = d; which = i; } }
    if (far > tol) { keep[which] = 1; todo.push([a, which], [which, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function toSegment(p, a, b) {
  const k = Math.cos((p[1] * Math.PI) / 180), x = (b[0] - a[0]) * k, y = b[1] - a[1], px = (p[0] - a[0]) * k, py = p[1] - a[1], n = x * x + y * y;
  const t = n ? Math.min(1, Math.max(0, (px * x + py * y) / n)) : 0;
  return Math.hypot(px - x * t, py - y * t);
}
/** Whole numbers, each the step from the one before: small, and quick to read back. */
const pack = (pts, scale) => { let x = 0, y = 0; return pts.flatMap(([a, b]) => { const u = Math.round(a * scale), v = Math.round(b * scale), out = [u - x, v - y]; x = u; y = v; return out; }); };
const polygonsOf = (g) => (g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : []);

/** Which polygons cover a point, found quickly by looking only at those whose box holds it. */
function cover(features, ownerOf = (f, i) => i) {
  const boxed = features.flatMap((f, i) => polygonsOf(f.geometry).map((whole) => {
    // Eurasia's outline crosses the 180th meridian. Let it run on past 180 rather than jump back across the world.
    const rings = whole.map((r) => { let x = r[0][0]; return r.map(([a, b]) => [(x += ((((a - x) % 360) + 540) % 360) - 180), b]); });
    const xs = rings[0].map((c) => c[0]), ys = rings[0].map((c) => c[1]), least = (l) => l.reduce((a, b) => Math.min(a, b)), most = (l) => l.reduce((a, b) => Math.max(a, b));
    // Edges by degree of latitude, so a point is only tested against the ones level with it.
    const rows = new Map();
    for (const r of rings) for (let i = 1; i < r.length; i++) { const a = r[i - 1], b = r[i]; for (let k = Math.floor(Math.min(a[1], b[1])); k <= Math.floor(Math.max(a[1], b[1])); k++) rows.has(k) ? rows.get(k).push([a, b]) : rows.set(k, [[a, b]]); }
    return { owner: ownerOf(f, i), rows, box: [least(xs), least(ys), most(xs), most(ys)] };
  }));
  const holds = (rows, x, y) => {
    let odd = false;
    for (const [a, b] of rows.get(Math.floor(y)) ?? []) if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) odd = !odd;
    return odd;
  };
  return (lng, y, not = -1) => [lng, lng - 360, lng + 360].some((x) => boxed.some((b) => b.owner !== not && x >= b.box[0] && x <= b.box[2] && y >= b.box[1] && y <= b.box[3] && holds(b.rows, x, y)));
}
/** Remembers points by square, to answer "is anything drawn near here?" */
function nearby(reach) {
  const cells = new Map(), key = (x, y) => `${Math.floor(x / reach)},${Math.floor(y / reach)}`;
  return {
    add: ([x, y]) => { const k = key(x, y); cells.has(k) ? cells.get(k).push([x, y]) : cells.set(k, [[x, y]]); },
    has: ([x, y]) => { for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) if (cells.get(key(x + i * reach, y + j * reach))?.some((p) => Math.hypot((p[0] - x) * Math.cos((y * Math.PI) / 180), p[1] - y) < reach)) return true; return false; },
  };
}
const STEP = 0.04;
/** The same line with a point at least every STEP degrees, so each part of it can be judged. */
const walk = (pts) => pts.flatMap((p, i) => { const q = pts[i + 1]; if (!q) return [p]; const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / STEP)); return Array.from({ length: n }, (_, k) => [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]); });

/** Coasts, countries and states at one level of detail. Shared borders are thinned once, so they still meet. */
function land(world, us, tol) {
  const slim = (topo, objects) => {
    const { scale: [sx, sy], translate: [tx, ty] } = topo.transform;
    const arcs = topo.arcs.map((arc) => { let x = 0, y = 0; return pack(thin(arc.map(([a, b]) => [(x += a) * sx + tx, (y += b) * sy + ty]), tol), 200); });
    return { arcs, objects };
  };
  const bare = (o) => o.geometries.map((g) => (g.type === "Polygon" ? [g.arcs] : g.type === "MultiPolygon" ? g.arcs : []));
  const w = slim(world, { countries: bare(world.objects.countries), land: bare(world.objects.land).flat() });
  // Only the lines between states: their outer edge is the country's own.
  const uses = us.arcs.map(() => 0);
  JSON.stringify(us.objects.states.geometries.map((g) => g.arcs)).match(/-?\d+/g).forEach((n) => uses[n < 0 ? ~n : +n]++);
  const s = slim(us, null).arcs.filter((_, i) => uses[i] > 1);
  return { scale: 200, arcs: w.arcs, ...w.objects, states: s };
}

function history(raw, lines, onLand) {
  const features = raw.features.filter((f) => f.geometry), ownerOf = (f) => f.properties.NAME || f, inOther = cover(features, ownerOf);
  const sureOf = (f) => Math.min(5, Math.max(1, Math.round(Number(f.properties.BORDERPRECISION ?? 3))));
  const drawn = nearby(0.07), loose = nearby(0.3), kept = [];
  /** Saves the parts of a line that pass, leaving out scraps too short to be a border. */
  const save = (pts, sure, pass, least) => {
    let part = [];
    const end = () => { if (part.length > 1 && part.length * STEP > least) kept.push({ sure, pts: part }); part = []; };
    for (const [i, p] of pts.entries()) pass(p, i) ? part.push(p) : end();
    end();
  };
  const inner = lines.features.filter((l) => l.properties.b >= 0 && ownerOf(raw.features[l.properties.a]) !== ownerOf(raw.features[l.properties.b])), outer = lines.features.filter((l) => !(l.properties.b >= 0));
  const partsOf = (l) => (l.geometry.type === "LineString" ? [l.geometry.coordinates] : l.geometry.coordinates).map(walk);
  // Where two countries share an edge exactly, it's a border.
  for (const l of inner) for (const pts of partsOf(l)) save(pts, Math.min(sureOf(raw.features[l.properties.a]), sureOf(raw.features[l.properties.b])), (p) => onLand(...p), 0.2);
  for (const k of kept) k.pts.forEach(drawn.add);
  // Elsewhere the two were drawn separately and don't quite meet. It's a border if there's another
  // country just across it over dry land, and it isn't the same border already drawn from the other side.
  const across = (p, x, y, own) => { for (const far of [0.08, 0.16, 0.24, 0.32]) { const q = [p[0] + x * far, p[1] + y * far]; if (!onLand(...q)) return false; if (inOther(...q, own)) return true; } return false; };
  for (const l of outer) {
    const own = ownerOf(raw.features[l.properties.a]), before = kept.length;
    for (const pts of partsOf(l)) save(pts, sureOf(raw.features[l.properties.a]), (p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
      return onLand(...p) && !drawn.has(p) && !loose.has(p) && (across(p, nx, ny, own) || across(p, -nx, -ny, own));
    }, 0.3);
    for (const k of kept.slice(before)) k.pts.forEach(loose.add);
  }
  // Close the small gaps this leaves where borders meet.
  const ends = kept.flatMap((k) => [[k, 0], [k, k.pts.length - 1]]).map(([k, i]) => {
    const p = k.pts[i];
    if (Math.hypot(k.pts[0][0] - k.pts.at(-1)[0], k.pts[0][1] - k.pts.at(-1)[1]) < 0.02) return null;
    let best = 0.4, to = null;
    for (const o of kept) if (o !== k) for (const q of o.pts) { if (Math.abs(q[1] - p[1]) > best) continue; const d = Math.hypot((q[0] - p[0]) * Math.cos((p[1] * Math.PI) / 180), q[1] - p[1]); if (d < best) { best = d; to = q; } }
    return to && best > 0.001 ? [k, i, to] : null;
  });
  for (const [k, i, to] of ends.filter(Boolean).reverse()) i ? k.pts.push(to) : k.pts.unshift(to);
  const countries = features.map((f) => {
    const middle = geoCentroid(f), all = polygonsOf(f.geometry).flat(2);
    // Rough shapes are enough here: they only answer "which country is this?"
    const rings = polygonsOf(f.geometry).map((p) => thin(p[0], ROUGH)).filter((r) => r.length > 3).map((r) => pack(r, 100));
    return { name: f.properties.NAME ?? "", at: middle.map((n) => +n.toFixed(2)), reach: +all.reduce((m, c) => Math.max(m, geoDistance(middle, c)), 0).toFixed(4), rings };
  }).filter((c) => c.name);
  return { scale: 200, lines: kept.map((k) => ({ sure: k.sure, pts: pack(thin(k.pts, FINE), 200) })), countries };
}

const forBuild = process.argv.includes("--build");
if (forBuild && process.env.HISTORICAL_BORDERS !== "1") process.exit(0);
// Working these out takes minutes on a small build machine. Vercel keeps .next/cache from one build to the next.
const saved = at(`.next/cache/borders-${createHash("sha256").update(readFileSync(new URL(import.meta.url))).digest("hex").slice(0, 16)}`);
if (forBuild && existsSync(join(saved, "SOURCE.md"))) {
  cpSync(saved, at("public/borders"), { recursive: true });
  console.log("Historical borders: used the ones from an earlier build.");
  process.exit(0);
}
const years = forBuild ? DEFAULT : process.argv.slice(2).map(Number).filter((y) => y > 0), wanted = years.length ? years : DEFAULT;
mkdirSync(at("public/borders"), { recursive: true });
const work = mkdtempSync(join(tmpdir(), "borders-"));
try {
  execFileSync("npm", ["install", "--prefix", work, "--no-audit", "--no-fund", "mapshaper@0.8", "world-atlas@2", "us-atlas@3"], { stdio: ["ignore", "ignore", "inherit"] });
  const world = read(join(work, "node_modules/world-atlas/countries-50m.json"));
  if (!years.length) {
    const us = read(join(work, "node_modules/us-atlas/states-10m.json"));
    writeFileSync(at("lib/land.json"), JSON.stringify(land(world, us, 0.12)));
    writeFileSync(at("public/land.json"), JSON.stringify(land(world, us, FINE)));
  }
  const covers = cover(feature(world, world.objects.land).features);
  await Promise.all(wanted.map(async (year) => {
    const raw = join(work, `${year}.geojson`), edges = join(work, `${year}-lines.json`);
    await run("curl", ["-sSLf", "--max-time", "300", "-o", raw, `${SOURCE}/world_${year}.geojson`]);
    // Never -clean: it resolves the source's overlapping claims by deleting countries.
    // Overlaps are what a contested border looks like, so they stay.
    await run(join(work, "node_modules/.bin/mapshaper"), [raw, "snap", "snap-interval=0.01", "-each", "n = this.id", "-lines", "each=a = A.n, b = B ? B.n : -1", "-o", "format=geojson", edges]);
  }));
  for (const year of wanted) {
    const built = JSON.stringify(history(read(join(work, `${year}.geojson`)), read(join(work, `${year}-lines.json`)), covers));
    writeFileSync(at(`public/borders/${year}.json`), built);
    console.log(`${year}: ${JSON.parse(built).countries.length} countries, ${JSON.parse(built).lines.length} lines, ${Math.round(built.length / 1024)}K`);
  }
  writeFileSync(at("public/borders/SOURCE.md"), `# Where these outlines come from

Derived from [historical-basemaps](https://github.com/aourednik/historical-basemaps) by
Aleš Ouředník, which is licensed GPL-3.0. Rebuild them with \`node tools/borders.mjs\`.

Each file holds one year. \`lines\` are the inland borders, with \`sure\`, the source's own 1-to-5
confidence in where the border ran: the map draws a low number more faintly, because a border nobody
is sure of shouldn't look certain. The source's coasts are left out, since the map has better ones.
\`countries\` are what each polity was called, where to write it, and a rough shape for telling which
country a point is in. Points are whole numbers, each the step from the one before: divide by \`scale\`
for degrees (100 for the rough shapes).

The outlines are stored here, not fetched from outside at run time, so nobody else learns where this
family lived.
`);
  if (forBuild) cpSync(at("public/borders"), saved, { recursive: true });
  console.log(`Wrote ${wanted.join(", ")}. Any new year also goes in YEARS in lib/borders.ts.`);
} finally { rmSync(work, { recursive: true, force: true }); }
