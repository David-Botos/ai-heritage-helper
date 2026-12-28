"use client";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useRef, type ReactNode } from "react";

gsap.registerPlugin(useGSAP, ScrollTrigger);

/** A life line that grows as you scroll through it. Fully drawn when motion is reduced. */
export function Timeline({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useGSAP(() => {
    gsap.matchMedia().add("(prefers-reduced-motion: no-preference)", () => {
      gsap.from("[data-line]", { scaleY: 0, ease: "none", scrollTrigger: { trigger: root.current, start: "top 80%", end: "bottom 65%", scrub: 0.4 } });
    });
  }, { scope: root });
  return (
    <div ref={root} className="relative mt-4 pl-7">
      <span aria-hidden className="absolute inset-y-2 left-1.5 w-1 rounded-full bg-moss" />
      <span aria-hidden data-line className="absolute inset-y-2 left-1.5 w-1 origin-top rounded-full bg-leaf" />
      <ol className="space-y-6">{children}</ol>
    </div>
  );
}
