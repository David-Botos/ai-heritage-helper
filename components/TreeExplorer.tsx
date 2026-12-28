"use client";
import { useT } from "@/components/Lang";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { Draggable } from "gsap/Draggable";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";
import { Flip } from "gsap/Flip";
import { InertiaPlugin } from "gsap/InertiaPlugin";
import NextLink from "next/link";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { boxOf, CARD, familiesIn, layoutTree, shortName, type Family, type Layout } from "@/lib/layout";
import type { FaceTurn, HelperQuestion, Link, Details, Partnership, Tie, TreePerson } from "@/lib/types";
import { AddButton } from "./AddMenu";
import { Face } from "./Face";
import { FindPerson } from "./FindPerson";
import { QuestionCard } from "./Helper";
import { Nav } from "./Nav";
import { PersonSheet } from "./PersonSheet";

gsap.registerPlugin(useGSAP, Draggable, InertiaPlugin, DrawSVGPlugin, Flip);
const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const TAPS = "[data-card],[data-ask],[data-siblings],[data-family],[data-tree]";
const MAX_ZOOM = 1.6;
/** The small buttons under a card. Further out they're drawn larger, so they still read and can be tapped. */
const UNDER = "absolute flex h-16 items-start pt-1.5 font-semibold text-ink group-data-[zoom=far]/tree:hidden group-data-[zoom=near]/tree:h-11";
const PILL = "whitespace-nowrap rounded-full bg-leaf px-2.5 py-1.5 text-[21px] leading-none group-data-[zoom=near]/tree:px-2 group-data-[zoom=near]/tree:text-sm";
/** Full names show near, short names further out, and family names over the whole tree. */
const levelAt = (scale: number) => (scale >= 0.7 ? "near" : scale >= 0.42 ? "mid" : "far");
/** Where someone left the tree, so coming back from another page puts them right there. A reload starts afresh. */
let left: { rootId: string; openId: string | null; open: ReadonlySet<string>; x: number; y: number; k: number; scroll: number } | null = null;
const birthYear = (p: TreePerson) => p.event_people.find((e) => e.event?.kind === "birth")?.event?.date_text?.replace(/^\d{1,2} \w+ (?=\d{4}$)/, "");

export function TreeExplorer({ people, links, partnerships, ties, details, homeId, mine, canEdit, leads, questions, faces }: { people: TreePerson[]; links: Link[]; partnerships: Partnership[]; ties: Tie[]; details: Promise<Details | null>; homeId: string; /** The start is whoever is signed in, not someone else until they’re linked to a person. */ mine: boolean; canEdit: boolean; leads: number; questions: HelperQuestion[]; faces: FaceTurn[] }) {
  const t = useT();
  const [rootId, setRootId] = useState(() => (left && people.some((p) => p.id === left!.rootId) ? left.rootId : homeId));
  const [openId, setOpenId] = useState<string | null>(() => left?.openId ?? null);
  const [asked, setAsked] = useState<{ what: string; child?: string } | null>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => left?.open ?? new Set());
  const layout = useMemo(() => layoutTree(people, links, partnerships, rootId, open), [people, links, partnerships, rootId, open]);
  const families = useMemo(() => familiesIn(layout), [layout]);
  const shown = useRef<{ layout: Layout; rootId: string }>({ layout, rootId });
  const toggled = useRef<string | null>(null);
  const view = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLElement>(null);
  const flip = useRef<Flip.FlipState | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const drag = useRef<Draggable | null>(null);
  const back = useRef(left);
  const intro = useRef<gsap.core.Timeline | null>(null);
  const tapped = useRef<(card: HTMLElement) => void>(() => {});
  const person = people.find((p) => p.id === openId);
  /** Whose tree this is, when it isn’t the one they started with. */
  const away = rootId === homeId ? undefined : people.find((p) => p.id === rootId);

  const zoom = () => Number(gsap.getProperty(canvas.current, "scaleX")) || 1;
  // Free panning: the tree may be dragged until only a card's width is still on screen.
  const bounds = (k = zoom()) => {
    const v = view.current!, m = CARD.w * Math.min(k, 1), l = shown.current.layout;
    return { minX: Math.min(m - l.width * k, 0), maxX: v.clientWidth - m, minY: Math.min(m - l.height * k, 0), maxY: v.clientHeight - m };
  };
  /** How much of the bottom the buttons take up, and a question if there is one. */
  const covered = () => view.current!.clientHeight - dock.current!.getBoundingClientRect().top + 12;
  /** The scale and centre that show a box between the bars at the top and bottom. */
  const fit = (box: Family["box"]) => {
    const v = view.current!, top = away ? 164 : 104, bottom = covered(), room = v.clientHeight - top - bottom;
    return { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2, atY: (top + room / 2) / v.clientHeight, k: Math.min(1, (v.clientWidth - 24) / (box.maxX - box.minX), room / (box.maxY - box.minY)) };
  };
  const whole = () => fit(boxOf(shown.current.layout.nodes));
  const zoomed = () => {
    const k = zoom();
    view.current!.dataset.zoom = levelAt(k);
    canvas.current!.style.setProperty("--unzoom", String(1 / k));
    drag.current?.update();
    if (levelAt(k) !== "far") return;
    // Names keep their size as the tree shrinks, so any that would overlap move up, with a stem down to their family.
    const placed: { x: number; y: number; w: number }[] = [];
    for (const el of canvas.current!.querySelectorAll<HTMLElement>("[data-family]")) {
      const x = parseFloat(el.style.left) * k, y = parseFloat(el.style.top) * k, w = el.offsetWidth, row = el.offsetHeight + 4;
      let lift = 0;
      while (placed.some((p) => Math.abs(p.x - x) < (p.w + w) / 2 + 4 && Math.abs(p.y - (y - lift)) < row)) lift += 4;
      placed.push({ x, y: y - lift, w });
      el.style.setProperty("--lift", `${lift}px`);
    }
  };
  const panTo = (x: number, y: number, atY: number, k = zoom(), instant = false) => {
    const b = bounds(k), v = view.current!, l = shown.current.layout;
    gsap.killTweensOf(canvas.current);
    gsap.to(canvas.current, {
      x: gsap.utils.clamp(b.minX, b.maxX, v.clientWidth / 2 - (x - l.minX) * k),
      y: gsap.utils.clamp(b.minY, b.maxY, v.clientHeight * atY - (y - l.minY) * k),
      scale: k, duration: instant || still() ? 0 : 0.7, ease: "power3.out", onUpdate: zoomed, onComplete: () => { zoomed(); drag.current?.applyBounds(bounds()); },
    });
    if (instant || still()) zoomed();
  };
  /** Where the tree opens: the couple and all their parents, just above the buttons. A question comes a moment later, so at first its room is only kept. */
  const start = (first = false) => {
    const v = view.current!, l = shown.current.layout, box = boxOf(l.nodes.filter((n) => n.gen < 2 && !n.key.includes("~"))), k = gsap.utils.clamp(0.42, 1, (v.clientWidth - 24) / (box.maxX - box.minX));
    const bottom = first ? Math.max(covered(), questions.length || faces.length ? 292 : 0) : covered();
    panTo((box.minX + box.maxX) / 2, 0, (v.clientHeight - bottom - (CARD.h / 2 + 40) * k) / v.clientHeight, k, first);
  };
  const show = (box: Family["box"]) => { const f = fit(box); panTo(f.x, f.y, f.atY, f.k); };
  /** Zoom so that the point (px, py) of the screen stays where it is. */
  const zoomAt = (px: number, py: number, to: number, smooth = false) => {
    const el = canvas.current!, k = zoom(), next = gsap.utils.clamp(Math.min(whole().k * 0.8, 0.6), MAX_ZOOM, to), b = bounds(next);
    const x = Number(gsap.getProperty(el, "x")), y = Number(gsap.getProperty(el, "y"));
    gsap.killTweensOf(el);
    const at = { x: gsap.utils.clamp(b.minX, b.maxX, px - ((px - x) * next) / k), y: gsap.utils.clamp(b.minY, b.maxY, py - ((py - y) * next) / k), scale: next };
    if (smooth && !still()) gsap.to(el, { ...at, duration: 0.35, ease: "power2.out", onUpdate: zoomed, onComplete: () => { drag.current?.applyBounds(bounds()); } });
    else { gsap.set(el, at); zoomed(); drag.current?.applyBounds(b); }
  };
  const step = (by: number) => { const v = view.current!; zoomAt(v.clientWidth / 2, v.clientHeight / 2, zoom() * by, true); };

  // Before the effects below: they put the canvas back as it was when the page closes.
  const now = useRef({ rootId, openId, open });
  useLayoutEffect(() => { now.current = { rootId, openId, open }; });
  useLayoutEffect(() => () => {
    const v = view.current!, k = zoom(), l = shown.current.layout, at = (axis: "x" | "y") => Number(gsap.getProperty(canvas.current, axis));
    left = { ...now.current, k, x: (v.clientWidth / 2 - at("x")) / k + l.minX, y: (v.clientHeight / 2 - at("y")) / k + l.minY, scroll: sheet.current?.scrollTop ?? 0 };
  }, []);

  // Siblings opening or closing: hold the tapped card still and slide everyone else to their new place.
  useGSAP(() => {
    const before = shown.current;
    shown.current = { layout, rootId };
    if (before.rootId !== rootId || before.layout === layout) return;
    const key = toggled.current;
    toggled.current = null;
    // New data can arrive while the tree is still growing. Leave that animation alone: cutting it off would leave cards hidden.
    const hold = key ?? rootId;
    if (key) intro.current?.progress(1);
    const spot = (l: Layout, k: string) => { const n = l.nodes.find((x) => x.key === k); return n && { x: n.x - l.minX, y: n.y - l.minY }; };
    const was = spot(before.layout, hold), now = spot(layout, hold);
    const shift = was && now ? { x: was.x - now.x, y: was.y - now.y } : { x: 0, y: 0 };
    const el = canvas.current!;
    if (!key && !shift.x && !shift.y) return;
    const k = zoom();
    gsap.killTweensOf(el);
    gsap.set(el, { x: `+=${shift.x * k}`, y: `+=${shift.y * k}` });
    drag.current?.update();
    drag.current?.applyBounds(bounds());
    if (!key) return;
    if (!still()) {
      const ease = "power3.inOut", duration = 0.55;
      for (const card of el.querySelectorAll<HTMLElement>("[data-key]")) {
        const old = spot(before.layout, card.dataset.key!), to = spot(layout, card.dataset.key!)!;
        if (old) gsap.fromTo(card, { x: old.x - to.x - shift.x, y: old.y - to.y - shift.y }, { x: 0, y: 0, duration, ease, clearProps: "transform", overwrite: true });
        else gsap.fromTo(card, { x: now ? now.x - to.x : 0, autoAlpha: 0 }, { x: 0, autoAlpha: 1, duration, ease, clearProps: "transform,opacity,visibility" });
      }
      gsap.fromTo(el.querySelector("svg"), { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.35, delay: 0.35, clearProps: "opacity,visibility" });
    }
    // Bring the nearest sibling into view next to the card, and whoever they married. That may take a small step back.
    const me = layout.nodes.find((n) => n.key === key);
    if (me && open.has(key)) {
      const out = me.side === "left" ? -1 : 1, step = CARD.w + CARD.gapX;
      const cards = layout.nodes.some((n) => n.inLaw && n.y === me.y && Math.abs(n.x - me.x - out * 2 * step) < 1) ? 3 : 2;
      const to = Math.min(k, Math.max(0.7, (view.current!.clientWidth - 24) / (cards * step - CARD.gapX)));
      const high = view.current!.clientHeight, y = Number(gsap.getProperty(el, "y")) + (me.y - layout.minY) * k;
      // The button under a husband or wife has to clear the zoom buttons.
      const clear = cards === 3 ? high - 190 - (CARD.h / 2 + 44) * to : y;
      panTo(me.x + (out * (cards - 1) * step) / 2, me.y, Math.min(y, clear) / high, to);
    }
  }, { dependencies: [layout] });

  useGSAP(() => {
    const was = back.current;
    if (was) {
      panTo(was.x, was.y, 0.5, was.k, true);
      if (openId) opener.current = view.current!.querySelector<HTMLElement>(`[data-card="${openId}"]`);
    } else start(true);
    [drag.current] = Draggable.create(canvas.current, { type: "x,y", trigger: view.current, inertia: !still(), bounds: bounds(), edgeResistance: 0.8, minimumMovement: 15, allowContextMenu: true, zIndexBoost: false,
      // Cards have no onClick of their own: Draggable cancels native taps on Android. It reports taps and mouse clicks here.
      onClick(this: Draggable) {
        const card = (this.pointerEvent?.target as Element | null)?.closest?.<HTMLElement>(TAPS);
        if (card) tapped.current(card);
      },
    });
    if (!still() && !was) {
      const tl = gsap.timeline({ defaults: { ease: "power2.out" }, onComplete: () => {
        // A finished line keeps a dash of its old length, which would leave a gap if the line grows later.
        for (const line of canvas.current?.querySelectorAll<SVGPathElement>("[data-branch]") ?? []) { line.style.strokeDasharray = ""; line.style.strokeDashoffset = ""; }
      } });
      const last = Math.max(...layout.nodes.map((n) => n.gen));
      for (let g = 0; g <= last; g++) {
        if (g) tl.from(`[data-branch="${g}"]`, { drawSVG: "0%", duration: 0.55, stagger: 0.06, ease: "power1.inOut" }, g === 1 ? ">-0.1" : ">-0.25");
        tl.from(`[data-gen="${g}"]`, { scale: 0.8, autoAlpha: 0, duration: 0.4, stagger: 0.05, clearProps: "opacity,visibility" }, ">-0.2");
        if (!g && layout.pair.length > 1) tl.from('[data-branch="0"]', { drawSVG: "50% 50%", duration: 0.25 }, ">-0.1");
      }
      // The tree keeps gaining generations, so the whole thing gets a fixed time to grow.
      if (tl.duration() > 2.2) tl.duration(2.2);
      intro.current = tl;
    }
    // Two fingers zoom around the point between them. Dragging pauses until both are lifted.
    const v = view.current!, box = v.getBoundingClientRect();
    let pinch: { gap: number; x: number; y: number } | null = null;
    const read = (t: TouchList) => ({ gap: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY), x: (t[0].clientX + t[1].clientX) / 2 - box.left, y: (t[0].clientY + t[1].clientY) / 2 - box.top });
    const down = (e: TouchEvent) => { if (e.touches.length === 2) { drag.current?.disable(); gsap.killTweensOf(canvas.current); pinch = read(e.touches); } };
    const move = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const now = read(e.touches);
      gsap.set(canvas.current, { x: `+=${now.x - pinch.x}`, y: `+=${now.y - pinch.y}` });
      zoomAt(now.x, now.y, (zoom() * now.gap) / Math.max(pinch.gap, 1));
      pinch = now;
    };
    const up = (e: TouchEvent) => { if (pinch && !e.touches.length) { pinch = null; drag.current?.applyBounds(bounds()); drag.current?.enable(); drag.current?.update(); } };
    const wheel = (e: WheelEvent) => { e.preventDefault(); zoomAt(e.clientX - box.left, e.clientY - box.top, zoom() * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))); };
    v.addEventListener("touchstart", down, { capture: true, passive: true });
    v.addEventListener("touchmove", move, { passive: false });
    v.addEventListener("touchend", up);
    v.addEventListener("touchcancel", up);
    v.addEventListener("wheel", wheel, { passive: false });
    const resize = () => { drag.current?.applyBounds(bounds()); };
    window.addEventListener("resize", resize);
    return () => { 
      window.removeEventListener("resize", resize);
      v.removeEventListener("touchstart", down, { capture: true });
      v.removeEventListener("touchmove", move);
      v.removeEventListener("touchend", up);
      v.removeEventListener("touchcancel", up);
      v.removeEventListener("wheel", wheel);
      intro.current = null;
      drag.current?.kill();
    };
  }, { scope: view, dependencies: [rootId], revertOnUpdate: true });

  useGSAP(() => {
    const was = back.current;
    back.current = null;
    if (!openId || !sheet.current) return;
    sheet.current.scrollTop = was?.scroll ?? 0;
    if (!still() && !was) {
      gsap.from(sheet.current, { yPercent: 30, autoAlpha: 0, duration: 0.35, ease: "power3.out" });
      if (flip.current) Flip.from(flip.current, { targets: sheet.current.querySelector("[data-flip-id]"), duration: 0.5, ease: "power3.inOut", scale: true });
    }
    flip.current = null;
    sheet.current.focus({ preventScroll: true });
  }, { dependencies: [openId] });

  const pick = (id: string) => {
    const node = layout.nodes.find((n) => n.person?.id === id);
    // Over the whole tree the cards are tiny, so the first tap moves in and the next one opens.
    if (node && !openId && levelAt(zoom()) === "far") return panTo(node.x, node.y, 0.45, 0.8);
    const card = view.current?.querySelector<HTMLElement>(`[data-card="${id}"]`);
    if (!openId) { opener.current = card ?? null; if (card) flip.current = Flip.getState(card); }
    if (node) panTo(node.x, node.y, 0.2);
    setAsked(null);
    setOpenId(id);
  };
  /** From the list of names: always opens them, also when the tree is far out or isn't drawing them. */
  const find = (id: string) => {
    const node = layout.nodes.find((n) => n.person?.id === id);
    opener.current = view.current?.querySelector<HTMLElement>(`[data-card="${id}"]`) ?? null;
    if (node) panTo(node.x, node.y, 0.2, Math.max(zoom(), 0.8));
    setAsked(null);
    setOpenId(id);
  };
  const toggle = (key: string) => {
    toggled.current = key;
    setAsked(null);
    setOpen((was) => new Set(was.has(key) ? [] : [key])); // one family at a time
  };
  useEffect(() => { tapped.current = (card) => {
    const { card: id, siblings, ask, family, tree } = card.dataset;
    const kin = families.find((f) => f.name === family);
    if (kin) show(kin.box);
    else if (id) pick(id);
    else if (siblings) toggle(siblings);
    else if (tree) reroot(tree);
    else setAsked(ask ? { what: ask, child: layout.nodes.find((n) => `${n.key}/?` === card.dataset.key)?.person?.id } : null);
  }; });
  const close = () => { setOpenId(null); opener.current?.focus({ preventScroll: true }); };
  const reroot = (id: string) => { setOpenId(null); setOpen(new Set()); setRootId(id); };

  useEffect(() => {
    if (!openId) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  });

  return (
    <main className="relative h-dvh overflow-hidden">
      <h1 className="sr-only">{t("Family tree")}</h1>
      <div ref={view} data-zoom="near" className="group/tree absolute inset-0 touch-none overflow-hidden">
        <div ref={canvas} onKeyDown={(e) => {
            // After a drag, Draggable swallows the click a key press makes, so keys are handled here.
            const card = (e.target as Element).closest<HTMLElement>(TAPS);
            if (!card || (e.key !== "Enter" && e.key !== " ")) return;
            e.preventDefault();
            if (!e.repeat) tapped.current(card);
          }} className="absolute left-0 top-0 origin-top-left will-change-transform" style={{ width: layout.width, height: layout.height }}>
          <svg aria-hidden className="absolute inset-0" width={layout.width} height={layout.height} viewBox={`${layout.minX} ${layout.minY} ${layout.width} ${layout.height}`} fill="none">
            {layout.branches.map((b) => (
              <path key={b.key} data-branch={b.gen} d={b.d} strokeLinecap="round" strokeWidth={b.sibling ? 3 : Math.max(3, 11 - b.gen * 2.5)} className={b.grade === "unknown" ? "stroke-moss" : "stroke-leaf"} opacity={b.grade === "possible" || b.grade === "unresolved" ? 0.5 : 1} />
            ))}
          </svg>
          {layout.nodes.map((n) => {
            const style = { left: n.x - layout.minX - CARD.w / 2, top: n.y - layout.minY - CARD.h / 2, width: CARD.w, height: CARD.h };
            const focus = (e: React.FocusEvent) => { if (e.currentTarget.matches(":focus-visible")) panTo(n.x, n.y, 0.5); };
            return n.person ? (
              <Fragment key={n.key}>
              <button data-key={n.key} data-gen={n.gen} data-card={n.person.id} aria-label={[n.person.display_name, birthYear(n.person) && t("born {year}", { year: t.date(birthYear(n.person)!) })].filter(Boolean).join(", ")} data-flip-id={`person-${n.person.id}`} onFocus={focus} style={style}
                className={`absolute flex flex-col rounded-2xl px-3 ${n.person.portrait ? "justify-end pb-2" : "justify-center"} text-left text-ink ${layout.pair.includes(n.key) ? "bg-coral" : "bg-paper"}`}>
                <Face src={n.person.portrait} size={60} className="absolute -top-11 left-2.5 ring-4 ring-pine" />
                <span className="hidden font-bold leading-tight group-data-[zoom=near]/tree:inline">{n.person.display_name}</span>
                {birthYear(n.person) && <span className="hidden text-sm group-data-[zoom=near]/tree:inline">{t("Born {year}", { year: t.date(birthYear(n.person)!) })}</span>}
                <span className="-mx-1.5 text-[25px] font-bold leading-[1.05] group-data-[zoom=near]/tree:hidden">{shortName(n.person).map((w) => <span key={w} className="block truncate">{w}</span>)}</span>
              </button>
              {n.siblings > 0 && (
                <button data-key={n.key} data-gen={n.gen} data-siblings={n.key} aria-expanded={open.has(n.key)} onFocus={focus}
                  aria-label={open.has(n.key) ? t("Hide the brothers and sisters of {name}", { name: n.person.display_name }) : t("Show the brothers and sisters of {name}: {n}", { name: n.person.display_name, n: n.siblings })}
                  style={{ top: style.top + CARD.h, width: CARD.w, left: n.side === "left" ? style.left - 8 : style.left + 8 }}
                  className={`${UNDER} ${n.side === "left" ? "" : "justify-end"}`}><span className={PILL}>{open.has(n.key) ? t("Hide") : n.siblings === 1 ? t("1 sibling") : t("{n} siblings", { n: n.siblings })}</span></button>
              )}
              {n.inLaw && (
                <button data-key={n.key} data-gen={n.gen} data-tree={n.person.id} onFocus={focus} style={{ top: style.top + CARD.h, left: style.left, width: CARD.w }}
                  className={`${UNDER} justify-center`}><span className={`${PILL} max-w-full truncate`}>{t("{name}’s tree", { name: shortName(n.person)[0] })}</span></button>
              )}
              </Fragment>
            ) : (
              <button key={n.key} data-key={n.key} data-gen={n.gen} data-ask={n.ask} onFocus={focus} style={style}
                className="absolute flex items-center rounded-2xl border-2 border-dashed border-leaf/70 bg-pine px-3 text-left leading-tight text-leaf">{t.phrase(n.ask!)}?</button>
            );
          })}
          {families.map((f, i) => (
            <button key={f.name} data-family={f.name} tabIndex={-1} aria-hidden className="absolute hidden origin-bottom rounded-full bg-leaf px-3 py-1.5 font-bold leading-none text-ink group-data-[zoom=far]/tree:block"
              style={{ zIndex: families.length - i, left: f.top.x - layout.minX, top: f.top.y - layout.minY - CARD.h / 2, transform: "translate(-50%, -100%) scale(var(--unzoom, 1)) translateY(calc(var(--lift, 0px) * -1))" }}>{f.name}<span className="absolute left-1/2 top-full -ml-px w-0.5 bg-leaf" style={{ height: "var(--lift, 0px)" }} /></button>
          ))}
        </div>
      </div>
      <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col items-start gap-2 p-4 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="pointer-events-auto"><Nav at="tree" leads={leads} /></div>
        {away && (
          <div className="pointer-events-auto flex w-full max-w-md items-center justify-between gap-3 rounded-full bg-pine-deep p-1 pl-5">
            <p role="status" className="min-w-0 truncate font-semibold">{t("{name}’s tree", { name: away.display_name })}</p>
            <button type="button" onClick={() => reroot(homeId)} className="min-h-11 shrink-0 rounded-full bg-coral px-4 font-bold text-ink">← {mine ? t("Your tree") : t("Main tree")}</button>
          </div>
        )}
      </div>
      <div ref={dock} className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-end gap-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="flex w-full items-center justify-between px-4">
          {canEdit ? <AddButton people={people} className="pointer-events-auto flex min-h-12 items-center gap-2 rounded-full bg-leaf px-5 font-semibold text-ink" /> : <span />}
          <div className="pointer-events-auto flex rounded-full bg-pine-deep px-1 text-2xl font-semibold leading-none">
            <button onClick={() => step(1 / 1.5)} aria-label={t("Zoom out")} className="grid size-12 place-items-center rounded-full">−</button>
            <button onClick={() => step(1.5)} aria-label={t("Zoom in")} className="grid size-12 place-items-center rounded-full">+</button>
          </div>
        </div>
        {!person && !asked && <QuestionCard questions={questions} faces={faces} />}
        <div className="pointer-events-auto flex w-full gap-2 pl-4">
        <FindPerson people={people} links={links} partnerships={partnerships} ties={ties} onPick={find} className="flex min-h-12 shrink-0 items-center gap-2 rounded-full bg-leaf px-4 font-semibold text-ink" />
        <nav aria-label={t("Jump to")} className="flex min-w-0 flex-1 gap-2 overflow-x-auto overscroll-x-contain rounded-l-full pr-4 [scrollbar-width:none]">
          {[
            { name: t("Start"), go: () => start() },
            { name: t("Whole tree"), go: () => show(boxOf(layout.nodes)) },
            ...(layout.pair.length > 1 ? layout.pair.map((id) => ({ name: t("{name}’s side", { name: people.find((p) => p.id === id)!.display_name.split(" ")[0] }), go: () => show(boxOf(layout.nodes.filter((n) => n.key.startsWith(id)))) })) : []),
            ...families.map((f) => ({ name: f.name, go: () => show(f.box) })),
          ].map((c) => <button key={c.name} onClick={c.go} className="min-h-12 shrink-0 rounded-full bg-pine-deep px-4 font-semibold last:mr-auto">{c.name}</button>)}
        </nav>
        </div>
      </div>
      {asked && !person && (
        <div role="status" className="absolute inset-x-4 bottom-[calc(max(1rem,env(safe-area-inset-bottom))+4rem)] mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl bg-paper p-4 text-ink">
          <div><p>{t.rich("{what}: not known yet. A name, a town or a rough decade is enough to start looking.", { what: <strong>{t.phrase(asked.what)}</strong> })}</p>
            {canEdit && asked.child && <NextLink href={`/people/${asked.child}?edit=parent`} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{t("Add a parent")}</NextLink>}</div>
          <button onClick={() => setAsked(null)} aria-label={t("Dismiss")} className="grid size-11 shrink-0 place-items-center rounded-full bg-ink text-xl text-paper">×</button>
        </div>
      )}
      {person && (
        <section ref={sheet} tabIndex={-1} role="dialog" aria-labelledby="sheet-name"
          className="absolute inset-x-0 bottom-0 max-h-[68dvh] overflow-y-auto overscroll-contain rounded-t-3xl bg-paper p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] outline-none md:inset-y-4 md:left-auto md:right-4 md:max-h-none md:w-105 md:rounded-3xl">
          <PersonSheet person={person} people={people} links={links} partnerships={partnerships} ties={ties} details={details} canEdit={canEdit} isRoot={person.id === rootId} onPick={pick} onRoot={reroot} onClose={close} />
        </section>
      )}
    </main>
  );
}
