"use client";
import { useT } from "@/components/Lang";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { bordersHeld, holds, loadBorders, snapshotFor, YEARS } from "@/lib/borders";
import { arc, detailFor, distance, fitTo, flight, heatmap, spot, type Hex, type View } from "@/lib/globe";
import { stepsOf, type Journeys, type Move, type Place, type Stay, type Step } from "@/lib/journeys";
import rawLand from "@/lib/land.json";
import { cameraFor, readLand, trace, traceLand, type RawLand } from "@/lib/outline";
import type { T } from "@/lib/i18n";
import { Nav } from "./Nav";

/** A rough coast comes with the page, so there's a globe at once. The detailed one follows. */
let land = readLand(rawLand as RawLand), detailed: Promise<void> | null = null;
const loadLand = () => (detailed ??= fetch("/land.json?v=1").then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))).then((raw: RawLand) => { land = readLand(raw); }).catch(() => {}));

const C = { sea: "#0a2a21", land: "#1b4a3a", line: "#0f3a2e", paper: "#f4f8ec", coral: "#ff8463" };
/** A border nobody is sure of shouldn't look certain: the source grades each one 1 to 5. */
const borderInk = (sure: number) => `rgba(169,214,160,${0.28 + 0.07 * Math.min(5, Math.max(1, sure))})`;
/** One hue, from quiet to bright. */
const HEAT = [[62, 118, 92], [110, 168, 122], [169, 214, 160], [244, 248, 236]];
const heatColor = (t: number, alpha: number) => {
  const at = Math.min(0.999, Math.max(0, t)) * (HEAT.length - 1), i = Math.floor(at);
  return `rgba(${HEAT[i].map((c, k) => Math.round(c + (HEAT[i + 1][k] - c) * (at - i))).join(",")},${alpha})`;
};
const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const short = (p: Place) => p.name.split(/,| \(/)[0];
/** What the buttons cover: the menu at the top, and the borders button above the panel at the bottom. */
const TOP = 96, ABOVE_DOCK = 60;
/** How long a page of the story stays up: time for the line to draw, then an unhurried read. */
const DRAW_MS = 2600, holdFor = (t: T, s: Step) => 7000 + [s.why, s.world, noteOf(t, s)].join(" ").split(/\s+/).length * 290;
const MIN_R = 120, MAX_R = 16000;
/** How close to go to one end of a journey: near enough for its borders, but no nearer than we know the place. */
const CLOSE = { town: 4600, county: 4200, region: 3200, country: 2400 };
const closest = (places: Place[]) => Math.min(...places.map((p) => CLOSE[p.precision]));
/** How long to look at the start of a journey before setting off. */
const LOOK_MS = 1000;
/** Is this family part of the chosen one? A husband's or wife's family counts for the family at home too. */
const within = (name: string | null, f: string, joined: Journeys["joined"]) => !name || f === name || joined[f] === name;
const firstName = (name: string) => name.match(/“(.+?)”/)?.[1] ?? name.split(" ")[0];
const list = (t: T, names: string[]) => new Intl.ListFormat(t.lang).format(names);
const whoOf = (t: T, m: Pick<Move, "people">) => (m.people.length === 1 ? m.people[0].name : list(t, m.people.map((p) => firstName(p.name))));
const whenOf = (t: T, m: Pick<Move, "date">) => { const d = m.date && t.date(m.date); return d ? d[0].toUpperCase() + d.slice(1) : t("Date not known"); };
const routeOf = (t: T, s: Step) => `${list(t, [...new Set(s.moves.map((m) => short(m.from)))])} → ${short(s.to)}`;
const noteOf = (t: T, s: Step) => [
  s.foundLater ? t("Next found in {place}, {date}.", { place: short(s.to), date: t.date(s.foundLater) }) : "",
  s.moves.every((m) => m.handedDown) ? t("The steps in between aren’t known yet.") : "",
  s.unsure ? t("Possible, needs checking.") : "",
].filter(Boolean).join(" ");

type Panel = { kind: "place"; place: Place } | { kind: "list" } | null;

export function FamilyMap({ journeys, leads }: { journeys: Journeys; leads: number }) {
  const t = useT();
  const { today, first, homes, ends, families, joined } = journeys;
  const end = today;
  const [family, setFamily] = useState<string | null>(null);
  const [time, setTime] = useState(end);
  const [playing, setPlaying] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [page, setPage] = useState<number | null>(null); // the page of the story that's open
  const canvas = useRef<HTMLCanvasElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const view = useRef<View>({ lng: -50, lat: 48, r: 190 });
  const story = useRef<HTMLDivElement>(null);
  const covered = useRef(220); // how much of the screen the dock covers
  const drawing = useRef(0);
  const progress = useRef(1);
  const flying = useRef(0);
  const following = useRef(false); // is the view travelling with the line? A touch lets go of it
  const frame = useRef(0);
  const paint = useRef<() => void>(() => {});
  const heats = useRef(new Map<string, { fine: Hex[]; wide: Hex[]; top: number }>());
  const face = useRef(""); // the typeface, looked up once
  const [bordersOn, setBordersOn] = useState(true);

  const moves = useMemo(() => journeys.moves.filter((m) => m.families.some((f) => within(family, f, joined))), [journeys, family, joined]);
  const stays = useMemo(() => {
    // A move out of a family's last known home still ends somewhere, so its last stop counts for that family too.
    const next = new Set(moves.filter((m) => m.handedDown).flatMap((m) => m.people.map((p) => `${p.id}@${m.to.id}`)));
    return journeys.stays.filter((s) => within(family, s.family, joined) || next.has(`${s.person}@${s.place.id}`));
  }, [journeys, family, moves, joined]);
  const places = useMemo(() => [...new Map([...stays.map((s) => s.place), ...moves.flatMap((m) => [m.from, m.to])].map((p) => [p.id, p])).values()], [stays, moves]);
  const crowd = useMemo(() => { const n = new Map<string, Set<string>>(); for (const s of stays) n.set(s.place.id, (n.get(s.place.id) ?? new Set()).add(s.person)); return n; }, [stays]);
  const lines = useMemo(() => new Map(journeys.moves.map((m) => [m.key, arc(m.from, m.to)])), [journeys]);
  const steps = useMemo(() => stepsOf(moves), [moves]);
  const step = page === null ? null : steps[page] ?? null;
  const showAll = !step && time >= end, year = step ? step.when + 0.1 : time;
  // Borders as they stood in the year being shown. "All years" means today's.
  const borderYear = bordersOn ? snapshotFor(showAll ? YEARS[YEARS.length - 1] : year) : null;

  // People are often first recorded somewhere a year or more after they went. They count as there from when
  // their line arrives, and everyone on the open page from when it opens, so no line ends at an empty place.
  const since = useMemo(() => {
    const arrived = new Map<Stay, number>();
    for (const m of moves) for (const p of m.people) {
      const first = stays.filter((s) => s.person === p.id && s.place.id === m.to.id && s.when >= m.when && !s.burial).sort((a, b) => a.when - b.when)[0];
      if (first) arrived.set(first, step?.moves.includes(m) ? Math.min(step.when, m.when) : m.when);
    }
    return (s: Stay) => arrived.get(s) ?? s.when;
  }, [moves, stays, step]);
  // Zooming passes through several sizes of hexagon, so each is worked out once and kept.
  useEffect(() => { heats.current.clear(); }, [stays]);
  /** What a picture needs to know about the places, which doesn't change as the globe moves. */
  const shown = useMemo(() => {
    const past = step ? new Set(steps.slice(0, page!).flatMap((s) => s.moves)) : null, mine = new Set(step?.moves.flatMap((m) => [m.from.id, m.to.id])), home = new Set(homes.map((h) => h.id));
    // Every line that's drawn starts and ends at a marker.
    const touched = new Set([...moves.filter((m) => (past ? past.has(m) : m.when <= year)).flatMap((m) => [m.from.id, m.to.id]), ...mine]);
    for (const s of stays) if (s.when <= year) touched.add(s.place.id);
    // With as many names as fit. This journey first, then home, then the busiest.
    const rank = (p: Place) => (home.has(p.id) ? 1000 : 0) + (mine.has(p.id) ? 2000 : 0) + (crowd.get(p.id)?.size ?? 0);
    return { past, home, pins: places.filter((p) => showAll || touched.has(p.id)).sort((a, b) => rank(b) - rank(a)) };
  }, [step, steps, page, homes, moves, stays, places, crowd, year, showAll]);

  const redraw = useCallback(() => { cancelAnimationFrame(frame.current); frame.current = requestAnimationFrame(() => paint.current()); }, []);
  // Outlines are fetched once per year and kept. The globe draws without them until they land.
  useEffect(() => { if (borderYear !== null && !bordersHeld(borderYear)) loadBorders(borderYear).then(() => redraw()); }, [borderYear, redraw]);
  // The next page's borders too, so they're there when it's turned. And the detailed coast, once the page is up.
  useEffect(() => { const next = steps[(page ?? -1) + 1]; if (bordersOn && next) loadBorders(snapshotFor(next.when + 0.1)); }, [steps, page, bordersOn]);
  useEffect(() => { loadLand().then(() => redraw()); }, [redraw]);
  /** The part of the screen that isn't covered by buttons. */
  const room = () => {
    const el = canvas.current!, below = covered.current + ABOVE_DOCK;
    return { w: el.clientWidth, h: el.clientHeight, cx: el.clientWidth / 2, cy: TOP + (el.clientHeight - TOP - below) / 2, tall: el.clientHeight - TOP - below };
  };
  // A globe shows one side at a time. When home is among the places, face home and leave the far side to a spin.
  const facing = (all: Place[]) => { const home = homes.find((h) => all.some((p) => p.id === h.id)); return home ? all.filter((p) => spot({ ...home, r: 1 }, p.lng, p.lat).z > -0.1) : all; };
  const fitted = (all: Place[], maxR?: number) => { const el = canvas.current!; return fitTo(all, el.clientWidth - 96, Math.max(80, el.clientHeight - TOP - (dock.current?.offsetHeight ?? 220) - ABOVE_DOCK - 36), maxR); };
  const flyTo = (to: View, slow = 900) => {
    cancelAnimationFrame(flying.current);
    following.current = false;
    const way = flight(view.current, to, canvas.current!.clientWidth), dockFrom = covered.current, dockTo = dock.current?.offsetHeight ?? 220, start = performance.now(), ms = still() ? 0 : slow;
    const step = (now: number) => {
      const t = ms ? Math.min(1, Math.max(0, (now - start) / ms)) : 1, e = t * t * (3 - 2 * t);
      covered.current = dockFrom + (dockTo - dockFrom) * e;
      view.current = way.at(e).view;
      redraw();
      if (t < 1) flying.current = requestAnimationFrame(step);
    };
    flying.current = requestAnimationFrame(step);
  };
  const zoomBy = (k: number) => flyTo({ ...view.current, r: Math.min(MAX_R, Math.max(MIN_R, view.current.r * k)) });

  useEffect(() => { paint.current = () => {
    const el = canvas.current, ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5), { w, h, cx, cy } = room(), v = view.current;
    if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const at = (lng: number, lat: number) => { const s = spot(v, lng, lat); return { x: cx + s.x * v.r, y: cy + s.y * v.r, z: s.z }; };
    const onScreen = (p: { x: number; y: number; z: number }, pad = 60) => p.z > 0 && p.x > -pad && p.y > -pad && p.x < w + pad && p.y < h + pad;

    // Sea and land
    ctx.beginPath(); ctx.arc(cx, cy, v.r, 0, Math.PI * 2); ctx.fillStyle = C.sea; ctx.fill();
    const cam = cameraFor(v, cx, cy, w, h), borders = borderYear === null ? undefined : bordersHeld(borderYear);
    ctx.beginPath(); traceLand(ctx, cam, land.fill); ctx.fillStyle = C.land; ctx.fill("evenodd");
    ctx.lineJoin = "round"; ctx.lineCap = "butt"; ctx.strokeStyle = C.line; ctx.lineWidth = v.r > 500 ? 1.2 : 0.5;
    // Today's borders would only confuse the old ones, so they're drawn when the old ones aren't.
    ctx.beginPath(); trace(ctx, cam, land.coast); trace(ctx, cam, land.states); if (!borders) trace(ctx, cam, land.countries); ctx.stroke();
    ctx.lineWidth = v.r > 900 ? 1.4 : 0.8;
    for (const { sure, pieces } of borders?.lines ?? []) {
      ctx.beginPath(); trace(ctx, cam, pieces);
      ctx.strokeStyle = borderInk(sure);
      if (sure <= 2) ctx.setLineDash([4, 5]);
      ctx.stroke(); ctx.setLineDash([]);
    }

    // Heat
    const detail = detailFor(v.r), key = `${year}|${page}|${detail}`;
    const heatOf = (key: string, work: () => { fine: Hex[]; wide: Hex[]; top: number }) => {
      let found = heats.current.get(key);
      if (!found) { if (heats.current.size > 60) heats.current.clear(); heats.current.set(key, (found = work())); }
      return found;
    };
    const full = heatOf(`all|${detail}`, () => { const all = heatmap(stays, detail, () => 1); return { ...all, top: Math.max(1, ...all.fine.map((x) => x.heat)) }; });
    const { fine, wide, top } = showAll ? full : heatOf(key, () => {
      // Bright where someone is now, faint where they used to be.
      const now = new Map<string, Stay>();
      for (const s of stays) if (since(s) <= year && !s.burial && (ends[s.person] ?? Infinity) >= year && !(since(now.get(s.person) ?? s) > since(s))) now.set(s.person, s);
      return { ...heatmap(stays, detail, (s) => (since(s) > year ? 0 : now.get(s.person)?.place.id === s.place.id ? 1 : 0.18)), top: Math.max(1, full.top * 0.6) };
    });
    const hexagon = (x: Hex) => {
      const mid = at(x.lng, x.lat);
      if (!onScreen(mid, v.r * 0.06 + 60)) return false;
      ctx.beginPath();
      x.ring.forEach(([lng, lat], i) => {
        const p = at(lng, lat), px = mid.x + (p.x - mid.x) * 0.93, py = mid.y + (p.y - mid.y) * 0.93;
        if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      });
      ctx.closePath();
      return true;
    };
    for (const x of wide) if (hexagon(x)) {
      ctx.fillStyle = heatColor(0.6, 0.1 + 0.12 * Math.min(1, x.heat / 4)); ctx.fill();
      ctx.strokeStyle = heatColor(0.6, 0.55); ctx.lineWidth = 1.25; ctx.setLineDash([5, 5]); ctx.stroke(); ctx.setLineDash([]);
    }
    for (const x of fine) { const t = Math.sqrt(x.heat / top); if (hexagon(x)) { ctx.fillStyle = heatColor(t, 0.3 + 0.65 * t); ctx.fill(); } }

    // Journeys bend to the left of travel, so going there and coming back don't cover each other.
    const drawn = new Set<string>();
    const route = (m: Move, done: number, alpha: number, width: number) => {
      const pts = lines.get(m.key)!.map(([lng, lat]) => at(lng, lat)), a = pts[0], b = pts.at(-1)!;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 6) return;
      const bend = Math.min(len * 0.16, 70), nx = (b.y - a.y) / len, ny = -(b.x - a.x) / len, last = done * (pts.length - 1);
      const bent = (i: number) => { const lo = Math.floor(i), hi = Math.min(pts.length - 1, lo + 1), f = i - lo, up = Math.sin((i / (pts.length - 1)) * Math.PI) * bend; return { x: pts[lo].x + (pts[hi].x - pts[lo].x) * f + nx * up, y: pts[lo].y + (pts[hi].y - pts[lo].y) * f + ny * up, z: pts[lo].z }; };
      if (!done) return;
      ctx.globalAlpha = alpha; ctx.strokeStyle = ctx.fillStyle = C.coral; ctx.lineWidth = width; ctx.lineCap = "round";
      if (m.unsure || m.handedDown) ctx.setLineDash([2, 6]);
      ctx.beginPath();
      let pen = false;
      for (let i = 0; i <= last + 0.999; i++) { const p = bent(Math.min(i, last)); if (p.z < 0) { pen = false; continue; } if (pen) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); pen = true; }
      ctx.stroke(); ctx.setLineDash([]);
      const tip = bent(last);
      if (done < 1 && tip.z > 0) { ctx.beginPath(); ctx.arc(tip.x, tip.y, 4.5, 0, 7); ctx.fill(); }
      if (done === 1 && len > 44) {
        const i = (pts.length - 1) * 0.6, p = bent(i), q = bent(i + 1), turn = Math.atan2(q.y - p.y, q.x - p.x), s = 3 + width * 1.6;
        if (p.z > 0) { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(turn); ctx.beginPath(); ctx.moveTo(s, 0); ctx.lineTo(-s * 0.7, s * 0.75); ctx.lineTo(-s * 0.7, -s * 0.75); ctx.closePath(); ctx.fill(); ctx.restore(); }
      }
      ctx.globalAlpha = 1;
    };
    const { past, home, pins: ranked } = shown;
    for (const m of moves) {
      if (past ? !past.has(m) : !showAll && m.when > year) continue;
      const pair = `${m.from.id}>${m.to.id}`;
      if (!drawn.has(pair)) route(m, 1, past ? 0.28 : 0.85, past ? 1.5 : 1.75);
      drawn.add(pair);
    }
    for (const m of step?.moves ?? []) route(m, progress.current, 1, 3.25);

    // Places, and as many of their names as fit
    const boxes: [number, number, number, number][] = [];
    const font = (face.current ||= getComputedStyle(document.body).fontFamily);
    ctx.font = `600 13px ${font}`; ctx.textBaseline = "middle"; ctx.textAlign = "left";
    const pins = ranked.map((p) => ({ p, q: at(p.lng, p.lat), vague: p.precision === "region" || p.precision === "country" })).filter(({ q }) => onScreen(q, 0));
    for (const { p, q, vague } of [...pins].reverse()) {
      if (home.has(p.id)) { ctx.beginPath(); ctx.arc(q.x, q.y, 6.5, 0, 7); ctx.fillStyle = C.coral; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = C.paper; ctx.stroke(); }
      else if (vague) { ctx.beginPath(); ctx.arc(q.x, q.y, 5, 0, 7); ctx.fillStyle = C.sea; ctx.fill(); ctx.lineWidth = 1.75; ctx.strokeStyle = C.paper; ctx.stroke(); }
      else { ctx.beginPath(); ctx.arc(q.x, q.y, 2.75, 0, 7); ctx.fillStyle = C.paper; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = C.sea; ctx.stroke(); }
    }
    for (const { p, q } of pins) {
      const text = short(p), tw = ctx.measureText(text).width;
      for (const [dx, dy] of [[10, 0], [-tw - 10, 0], [-tw / 2, -15], [-tw / 2, 15]]) {
        const box: [number, number, number, number] = [q.x + dx - 3, q.y + dy - 9, q.x + dx + tw + 3, q.y + dy + 9];
        if (box[0] < 4 || box[2] > w - 4 || boxes.some((o) => box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1])) continue;
        boxes.push(box);
        ctx.lineWidth = 4; ctx.lineJoin = "round"; ctx.strokeStyle = C.sea; ctx.strokeText(text, box[0] + 3, q.y + dy);
        ctx.fillStyle = C.paper; ctx.fillText(text, box[0] + 3, q.y + dy);
        break;
      }
    }

    // Countries' names, once one is wide enough on screen to carry it, in the room that's left.
    if (borders && v.r > 320) {
      ctx.textAlign = "center"; ctx.font = `600 ${v.r > 2600 ? 13 : 11}px ${font}`;
      let named = false;
      const roomFor = (x: number, y: number, half: number, shifts: number[]) => shifts.map((dy) => [x - half, y + dy - 8, x + half, y + dy + 8] as [number, number, number, number]).find((b) => !boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]));
      for (const c of borders.countries) {
        if (c.reach * v.r < 46) break;
        const p = at(c.middle[0], c.middle[1]);
        if (!onScreen(p, -10)) continue;
        const text = c.name.toUpperCase(), half = ctx.measureText(text).width / 2 + 4;
        const clear = roomFor(p.x, p.y, half, [0, 18, -18]);
        if (!clear) continue;
        named = true; boxes.push(clear);
        ctx.fillStyle = `rgba(244,248,236,${Math.min(0.5, 0.22 + (c.reach * v.r) / 2200)})`;
        ctx.fillText(text, p.x, clear[1] + 8);
      }
      // Zoomed inside a country, its middle is off screen. Say where you are anyway.
      if (!named) {
        const under = borders.countries.findLast((c) => holds(c, v.lng, v.lat));
        const text = under?.name.toUpperCase() ?? "", clear = text && roomFor(cx, TOP + 14, ctx.measureText(text).width / 2 + 4, [0, 18, 36, 54, 72]);
        if (clear) { ctx.fillStyle = "rgba(244,248,236,0.5)"; ctx.fillText(text, cx, clear[1] + 8); }
      }
    }
  }; redraw(); });

  // Start with everything in view, and keep the drawing sharp when the phone turns.
  useEffect(() => {
    covered.current = dock.current?.offsetHeight ?? 220;
    if (places.length) view.current = fitted(facing(places));
    const resize = new ResizeObserver(redraw);
    resize.observe(canvas.current!);
    document.fonts.ready.then(redraw);
    return () => { resize.disconnect(); cancelAnimationFrame(frame.current); cancelAnimationFrame(flying.current); cancelAnimationFrame(drawing.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // One finger turns the globe, two zoom it, and a tap opens the nearest place.
  const tap = useRef<(x: number, y: number) => void>(() => {});
  useEffect(() => { tap.current = (x, y) => {
    const { cx, cy } = room(), v = view.current;
    const near = places.map((p) => { const s = spot(v, p.lng, p.lat); return { p, d: s.z > 0 ? Math.hypot(cx + s.x * v.r - x, cy + s.y * v.r - y) : Infinity }; }).sort((a, b) => a.d - b.d);
    if (!near[0] || near[0].d > 30) { setPanel(null); return; }
    // Several places under one finger: move in until they come apart.
    const close = near.filter((n) => n.d < 22).map((n) => n.p), spread = close.length > 1 ? fitted(close) : null;
    if (spread && spread.r > v.r * 1.6 && v.r < 3000) return flyTo(spread);
    openPanel({ kind: "place", place: near[0].p });
  }; });
  useEffect(() => {
    const el = canvas.current!, touches = new Map<number, { x: number; y: number }>();
    let travelled = 0;
    const pan = (dx: number, dy: number) => {
      const v = view.current;
      v.lng -= (dx / v.r / Math.max(0.25, Math.cos((v.lat * Math.PI) / 180))) * 57.3;
      v.lat = Math.max(-80, Math.min(80, v.lat + (dy / v.r) * 57.3));
    };
    const zoom = (k: number, x: number, y: number) => {
      const v = view.current, r = Math.min(MAX_R, Math.max(MIN_R, v.r * k)), { cx, cy } = room();
      k = r / v.r; v.r = r;
      if (Math.hypot(x - cx, y - cy) < r * 0.9) pan(-(x - cx) * (k - 1), -(y - cy) * (k - 1));
    };
    const spotOf = (e: PointerEvent | WheelEvent) => { const b = el.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
    const down = (e: PointerEvent) => { el.setPointerCapture(e.pointerId); if (!touches.size) travelled = 0; else travelled = 99; touches.set(e.pointerId, spotOf(e)); cancelAnimationFrame(flying.current); following.current = false; };
    const move = (e: PointerEvent) => {
      const was = touches.get(e.pointerId);
      if (!was) return;
      const now = spotOf(e), other = [...touches].find(([id]) => id !== e.pointerId)?.[1];
      travelled += Math.hypot(now.x - was.x, now.y - was.y);
      if (travelled > 8) {
        if (other) {
          pan((now.x - was.x) / 2, (now.y - was.y) / 2);
          zoom(Math.hypot(now.x - other.x, now.y - other.y) / Math.max(20, Math.hypot(was.x - other.x, was.y - other.y)), (now.x + other.x) / 2, (now.y + other.y) / 2);
        } else pan(now.x - was.x, now.y - was.y);
        redraw();
      }
      touches.set(e.pointerId, now);
    };
    const up = (e: PointerEvent) => { const p = touches.get(e.pointerId); touches.delete(e.pointerId); if (e.type === "pointerup" && p && travelled <= 8) tap.current(p.x, p.y); };
    const wheel = (e: WheelEvent) => { e.preventDefault(); cancelAnimationFrame(flying.current); following.current = false; const p = spotOf(e); zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), p.x, p.y); redraw(); };
    el.addEventListener("pointerdown", down); el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up); el.addEventListener("wheel", wheel, { passive: false });
    return () => { el.removeEventListener("pointerdown", down); el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); el.removeEventListener("wheel", wheel); };
  }, [redraw]);

  // Opening a page. A long journey starts close to where they left, follows the line, and ends close to where
  // they went. A short one fits on screen whole, so the view stays put while its line is drawn.
  useEffect(() => {
    cancelAnimationFrame(drawing.current);
    if (!step) return;
    const from = step.moves.map((m) => m.from), to = step.moves.map((m) => m.to), whole = fitted([...from, ...to], 2600);
    const leave = fitted(from, closest(from)), arrive = fitted(to, closest(to)), far = whole.r < Math.min(leave.r, arrive.r) * 0.6;
    if (still()) { progress.current = 1; flyTo(whole); return; }
    progress.current = 0;
    // The farther the view has to come, the longer it takes.
    const near = far ? leave : whole, wide = canvas.current!.clientWidth, come = Math.min(1900, Math.max(700, flight(view.current, near, wide).long * 420));
    flyTo(near, come);
    const way = far ? flight(leave, arrive, wide) : null, ms = way ? Math.min(4600, Math.max(2600, way.long * 950)) : DRAW_MS, start = performance.now() + (way ? come + LOOK_MS : come / 2);
    let off = false;
    const draw = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / ms)), e = t * t * (3 - 2 * t);
      if (way && t > 0) {
        // Set off only if nobody has moved the map since it arrived. The line goes on either way.
        if (!off) { off = true; following.current = distance(view.current, leave) < 1e-4 && Math.abs(view.current.r / leave.r - 1) < 1e-3; }
        const { view: v, along } = way.at(e);
        progress.current = along;
        if (following.current) view.current = v;
      } else progress.current = e;
      redraw();
      if (t < 1) drawing.current = requestAnimationFrame(draw);
    };
    drawing.current = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(drawing.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // Playing turns the pages by itself, and keeps the phone's screen on while it does.
  useEffect(() => {
    if (!playing || !step) return;
    const id = setTimeout(() => (page! + 1 < steps.length ? setPage(page! + 1) : finish()), holdFor(t, step));
    const down = setTimeout(() => story.current?.scrollTo({ top: story.current.scrollHeight, behavior: still() ? "auto" : "smooth" }), holdFor(t, step) * 0.55); // the end of a long story, for hands-free reading
    return () => { clearTimeout(id); clearTimeout(down); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, step]);
  useEffect(() => {
    if (!playing || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | undefined, over = false;
    navigator.wakeLock.request("screen").then((l) => { if (over) l.release(); else lock = l; }, () => {});
    return () => { over = true; lock?.release(); };
  }, [playing]);

  const openPanel = (next: Panel) => { opener.current ??= document.activeElement as HTMLElement | null; setPlaying(false); setPanel(next); };
  const close = () => { setPanel(null); opener.current?.focus({ preventScroll: true }); opener.current = null; };
  useEffect(() => {
    if (!panel) return;
    sheet.current?.scrollTo(0, 0);
    sheet.current?.focus({ preventScroll: true });
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [panel]);

  const finish = () => {
    setPlaying(false); setPage(null); setTime(end);
    // The dock changes size when the story closes, so measure after that.
    requestAnimationFrame(() => requestAnimationFrame(() => { if (canvas.current && places.length) flyTo(fitted(facing(places)), 1400); }));
  };
  const play = () => {
    if (step) return setPlaying(!playing);
    const next = showAll ? 0 : steps.findIndex((s) => s.when > time);
    setPanel(null); setPage(Math.max(0, next)); setPlaying(true);
  };
  const turn = (by: number) => {
    setPlaying(false);
    if (page! + by >= steps.length) finish(); else setPage(Math.max(0, page! + by));
  };
  const choose = (name: string | null) => {
    setFamily(name); setPage(null); setPanel(null); setPlaying(false); setTime(end);
    const of = name ? journeys.stays.filter((s) => within(name, s.family, joined)).map((s) => s.place).concat(journeys.moves.filter((m) => m.families.some((f) => within(name, f, joined))).flatMap((m) => [m.from, m.to])) : journeys.stays.map((s) => s.place);
    if (of.length) flyTo(fitted(facing(of)));
  };

  const label = showAll ? t("All years") : String(Math.floor(time));
  const heading = family ? t("The {name} family", { name: family }) : t("Where the family came from");
  const hidden = facing(places).length < places.length;
  const summary = places.length <= 1 ? t("Only {place} is known so far.", { place: places[0]?.name ?? t("nowhere") }) : steps.length ? `${steps.length === 1 ? t("1 move between {places} places.", { places: places.length }) : t("{n} moves between {places} places.", { n: steps.length, places: places.length })} ${hidden ? t("Spin the globe to see them all, or press play for the story.") : t("Press play for the story.")}` : t("{places} places, and no moves between them known yet.", { places: places.length });
  const here = panel?.kind === "place" ? stays.filter((s) => s.place.id === panel.place.id) : [];

  return (
    <main className="relative h-dvh overflow-hidden">
      <h1 className="sr-only">{t("Map of where the family came from")}</h1>
      <canvas ref={canvas} role="img" aria-label={t("Globe with hexagons showing where the family lived, lines showing their moves, and the countries’ borders as they were in that year. The List button gives the same moves as text.")} className="absolute inset-0 size-full touch-none" />
      <div className="pointer-events-none absolute inset-x-0 top-0 flex p-4 pt-[max(1rem,env(safe-area-inset-top))]"><div className="pointer-events-auto rounded-full ring-1 ring-moss"><Nav at="map" leads={leads} /></div></div>

      <div ref={dock} className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="mx-4 md:mx-auto md:w-full md:max-w-xl">
          {step ? (
            // One height for every page, so the buttons and the globe stay put.
            <article aria-live={playing ? "off" : "polite"} className="pointer-events-auto relative flex h-[min(20rem,38dvh)] flex-col overflow-hidden rounded-2xl bg-paper text-ink">
              {playing && <span key={step.key} aria-hidden className="absolute left-0 top-0 h-1 w-full origin-left bg-coral motion-reduce:hidden" style={{ animation: `page-time ${holdFor(t, step)}ms linear both` }} />}
              <header className="flex items-start gap-3 p-4 pb-2">
                <div className="min-w-0 flex-1 leading-snug">
                  <p className="text-sm font-semibold text-fern">{whenOf(t, step)} · {whoOf(t, step)}</p>
                  <h2 className="text-xl font-bold leading-tight text-balance">{routeOf(t, step)}</h2>
                </div>
                <button onClick={finish} aria-label={t("Close the story")} className="-mr-1 -mt-1 grid size-11 shrink-0 place-items-center rounded-full bg-ink text-xl text-paper">×</button>
              </header>
              <div key={step.key} ref={story} tabIndex={0} aria-label={t("The story of this move")} className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-4 pb-6 [mask-image:linear-gradient(to_bottom,#000_calc(100%-1.5rem),transparent)]">
                <p className="font-read leading-snug">{step.why ?? t("No record we’ve found says why yet.")}</p>
                {step.world && <p className="leading-snug"><span className="font-bold">{t("At the time:")} </span>{step.world}</p>}
                {noteOf(t, step) && <p className="text-sm text-fern">{noteOf(t, step)}</p>}
              </div>
            </article>
          ) : (
            <div className="pointer-events-auto flex min-h-24 items-center gap-3 rounded-2xl bg-paper p-3 pl-4 text-ink">
              <div className="min-w-0 flex-1 leading-snug"><p className="font-bold">{heading}</p><p className="text-sm text-fern">{showAll ? summary : t("As far as we know in {year}. Press play for the story from here.", { year: label })}</p></div>
              {steps.length > 0 && <button onClick={() => openPanel({ kind: "list" })} className="min-h-11 shrink-0 rounded-full bg-ink px-4 font-semibold text-paper">{t("List")}</button>}
            </div>
          )}
        </div>
        {steps.length > 0 && (
          <div className="pointer-events-auto mx-4 flex items-center gap-2 rounded-full bg-pine-deep p-1 ring-1 ring-moss md:mx-auto md:w-full md:max-w-xl">
            <button onClick={play} aria-label={playing ? t("Pause") : t("Play the story")} className="grid size-12 shrink-0 place-items-center rounded-full bg-coral text-ink">
              <svg aria-hidden viewBox="0 0 20 20" className="size-5 fill-current">{playing ? <path d="M4 3h4v14H4zM12 3h4v14h-4z" /> : <path d="M5 2.5v15L17.5 10z" />}</svg>
            </button>
            {step ? <>
              <span className="flex-1 text-center font-semibold tabular-nums">{t("{n} of {total}", { n: page! + 1, total: steps.length })}</span>
              <button onClick={() => turn(-1)} disabled={page === 0} className="min-h-12 rounded-full px-5 font-semibold ring-1 ring-inset ring-moss disabled:opacity-40">{t("Back")}</button>
              <button onClick={() => turn(1)} className="min-h-12 rounded-full bg-leaf px-5 font-semibold text-ink">{page! + 1 < steps.length ? t("Next") : t("Finish")}</button>
            </> : <>
              <input type="range" min={first} max={end} step={1} value={time} aria-label={t("Year")} aria-valuetext={label} className="ml-1 h-11 min-w-0 flex-1 accent-coral" onChange={(e) => setTime(Number(e.target.value))} />
              <span className="w-22 shrink-0 whitespace-nowrap pr-3 text-right font-semibold tabular-nums">{label}</span>
            </>}
          </div>
        )}
        {!step && <nav aria-label={t("Families")} className="pointer-events-auto flex w-full gap-2 overflow-x-auto overscroll-x-contain px-4 [scrollbar-width:none]">
          {[null, ...families].map((f) => <button key={f ?? "all"} onClick={() => choose(f)} aria-pressed={family === f} className={`min-h-12 shrink-0 rounded-full px-4 font-semibold first:ml-auto last:mr-auto ${family === f ? "bg-leaf text-ink" : "bg-pine-deep ring-1 ring-inset ring-moss"}`}>{f ?? t("Everyone")}</button>)}
        </nav>}
        <div className="pointer-events-auto absolute bottom-full right-4 mb-2 flex flex-col items-end gap-2">
          <button onClick={() => setBordersOn(!bordersOn)} aria-pressed={bordersOn}
            className={`flex min-h-11 items-center rounded-full px-4 text-sm font-semibold ring-1 ring-inset ring-moss ${bordersOn ? "bg-pine-deep" : "bg-pine-deep/70 text-leaf/70"}`}>
            {borderYear === null ? t("Borders off") : t("Borders of {year}", { year: borderYear })}
          </button>
        </div>
        {!step && <div className="pointer-events-auto absolute bottom-full right-4 mb-14 flex flex-col rounded-full bg-pine-deep p-1 text-2xl font-semibold leading-none ring-1 ring-moss">
          <button onClick={() => zoomBy(1.8)} aria-label={t("Zoom in")} className="grid size-11 place-items-center rounded-full">+</button>
          <button onClick={() => zoomBy(1 / 1.8)} aria-label={t("Zoom out")} className="grid size-11 place-items-center rounded-full">−</button>
        </div>}
      </div>

      {panel && (
        <section ref={sheet} tabIndex={-1} role="dialog" aria-labelledby="map-sheet"
          className="absolute inset-x-0 bottom-0 max-h-[68dvh] overflow-y-auto overscroll-contain rounded-t-3xl bg-paper p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-ink outline-none md:inset-y-4 md:left-auto md:right-4 md:max-h-none md:w-105 md:rounded-3xl">
          <header className="flex items-start justify-between gap-3 rounded-2xl bg-leaf p-5">
            <div>
              <h2 id="map-sheet" className="text-2xl font-bold leading-tight text-balance">{panel.kind === "place" ? panel.place.name : heading}</h2>
              {panel.kind === "place" && panel.place.precision !== "town" && <p className="mt-1">{t(panel.place.precision === "region" ? "We only know the area, not the town." : panel.place.precision === "county" ? "We only know the county, not the town." : "We only know the country, not the town.")}</p>}
              {panel.kind === "list" && <p className="mt-1">{t("Tap a move to open its story.")}</p>}
            </div>
            <button onClick={close} aria-label={t("Close")} className="grid size-11 shrink-0 place-items-center rounded-full bg-ink text-xl text-paper">×</button>
          </header>
          {panel.kind === "place" ? (
            <ul className="mt-2 divide-y divide-moss/25">{[...new Map(here.map((s) => [s.person, s])).values()].map((p) => (
              <li key={p.person} className="py-3">
                <Link href={`/people/${p.person}`} className="inline-flex min-h-11 items-center text-lg font-semibold underline decoration-1 underline-offset-4">{p.name}</Link>
                {here.filter((s) => s.person === p.person).map((s, i) => <p key={i} className="leading-snug"><span className="inline-block first-letter:uppercase">{s.what}</span>{s.date && `, ${t.date(s.date)}`}{s.unsure && <span className="text-fern"> ({t("possible, needs checking")})</span>}</p>)}
              </li>
            ))}</ul>
          ) : (
            <ol className="mt-2 divide-y divide-moss/25">{steps.map((m, i) => (
              <li key={m.key}><button onClick={() => { setPanel(null); opener.current = null; setPage(i); }} className="block w-full py-3 text-left leading-snug">
                <span className="block text-sm font-semibold text-fern">{whenOf(t, m)} · {whoOf(t, m)}</span>
                <span className="block text-lg font-bold">{routeOf(t, m)}</span>
                {noteOf(t, m) && <span className="block text-sm text-fern">{noteOf(t, m)}</span>}
              </button></li>
            ))}</ol>
          )}
        </section>
      )}
    </main>
  );
}
