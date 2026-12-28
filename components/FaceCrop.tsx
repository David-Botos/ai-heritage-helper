"use client";
import { useState } from "react";
import type { Spot } from "@/lib/faces";

export type View = { x: number; y: number; zoom: number };
/** A picture's width and height as parts of the circle's, so the circle is always full. */
export const shape = (size: { w: number; h: number } | null) => (size ? { across: size.w / Math.min(size.w, size.h), down: size.h / Math.min(size.w, size.h) } : { across: 1, down: 1 });
export const MOST = 10;
const between = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));
/** Keeps the picture over the whole circle. */
export function held(v: View, size: { w: number; h: number } | null): View {
  const { across, down } = shape(size), zoom = between(v.zoom, 1, MOST), edgeX = 0.5 / (across * zoom), edgeY = 0.5 / (down * zoom);
  return { zoom, x: between(v.x, edgeX, 1 - edgeX), y: between(v.y, edgeY, 1 - edgeY) };
}
/** The whole head in the circle, with a little room around it. */
export const aim = (f: Spot, size: { w: number; h: number }): View => held({ x: f.x, y: f.y - f.h * 0.06, zoom: 1 / (1.9 * f.h * shape(size).down) }, size);
export const placed = (v: View, size: { w: number; h: number }) => {
  const { across, down } = shape(size);
  return { width: `${across * v.zoom * 100}%`, height: `${down * v.zoom * 100}%`, left: `${(0.5 - v.x * across * v.zoom) * 100}%`, top: `${(0.5 - v.y * down * v.zoom) * 100}%` };
};

/** One face from a picture, in a circle. */
export function FaceCrop({ src, spot, className }: { src: string; spot: Spot; className: string }) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const measure = (el: HTMLImageElement | null) => { if (el?.complete && el.naturalWidth && !size) setSize({ w: el.naturalWidth, h: el.naturalHeight }); };
  return (
    <span className={`relative block shrink-0 overflow-hidden rounded-full bg-moss ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img ref={measure} src={src} alt="" draggable={false} onLoad={(e) => measure(e.currentTarget)} className="pointer-events-none absolute max-w-none" style={size ? placed(aim(spot, size), size) : { opacity: 0 }} />
    </span>
  );
}
