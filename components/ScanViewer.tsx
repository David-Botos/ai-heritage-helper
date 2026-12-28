"use client";
import { useT } from "@/components/Lang";
import { useEffect, useRef, useState } from "react";

/** Deep zoom for IIIF scans served by an archive, or private files via signed URLs. */
export function ScanViewer({ sources, label, height = "h-[62dvh]" }: { sources: ({ iiif: string } | { url: string })[]; label: string; height?: string }) {
  const t = useT();
  const el = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const osd = useRef<{ goToPage(page: number): unknown; destroy(): void; viewport?: { goHome(now?: boolean): unknown } } | null>(null);
  const [full, setFull] = useState(false);
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState(0);
  const key = JSON.stringify(sources);
  useEffect(() => {
    let gone = false;
    import("openseadragon").then(({ default: OSD }) => {
      if (gone || !el.current) return;
      const list = (JSON.parse(key) as typeof sources).map((s) => ("iiif" in s ? `${s.iiif}/info.json` : { type: "image", url: s.url }));
      // The WebGL drawer shows nothing for pictures from another origin, which all of ours are.
      const v = OSD({ element: el.current, drawer: "canvas", tileSources: list as unknown as string[], sequenceMode: list.length > 1, showNavigationControl: false, showSequenceControl: false, maxZoomPixelRatio: 3, gestureSettingsTouch: { pinchRotate: false } });
      v.addHandler("open-failed", () => setFailed(true));
      v.addHandler("page", (e) => setPage(e.page ?? 0));
      osd.current = v;
      setPage(0);
    }).catch(() => setFailed(true));
    return () => { gone = true; osd.current?.destroy(); osd.current = null; };
  }, [key]);
  // The page fills the window by itself. Where the browser allows it, real full screen also hides the address bar.
  useEffect(() => {
    if (!full) return;
    const box = frame.current!;
    box.requestFullscreen?.().catch(() => {});
    const left = () => { if (!document.fullscreenElement) setFull(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setFull(false); } };
    document.addEventListener("fullscreenchange", left);
    window.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("fullscreenchange", left);
      window.removeEventListener("keydown", esc, true);
      if (document.fullscreenElement === box) document.exitFullscreen().catch(() => {});
    };
  }, [full]);
  // Fit the page to its new space each time that space changes shape.
  useEffect(() => {
    const box = el.current;
    if (!box) return;
    let wait = 0;
    const watch = new ResizeObserver(() => { clearTimeout(wait); wait = window.setTimeout(() => osd.current?.viewport?.goHome(true), 250); });
    watch.observe(box);
    return () => { clearTimeout(wait); watch.disconnect(); };
  }, [failed]);
  if (failed) return <p className="grid h-60 place-items-center rounded-2xl bg-pine-deep p-6 text-center">{t("The scan didn’t load. Reload the page, or open it at the source if there’s a link below.")}</p>;
  const pill = "bg-pine-deep/90 text-paper", turn = "grid size-11 place-items-center rounded-full text-xl disabled:opacity-40";
  return (
    <div ref={frame} className={full ? "fixed inset-0 z-50 bg-black" : `relative overflow-hidden rounded-2xl bg-pine-deep ${height}`}>
      <div ref={el} data-own-arrows role="img" aria-label={label} className="size-full" />
      <button onClick={() => setFull(!full)} className="absolute right-2 top-[max(0.5rem,env(safe-area-inset-top))] min-h-11 rounded-full bg-paper px-4 font-semibold text-ink">{full ? t("Close") : t("Full screen")}</button>
      {sources.length > 1 && (
        <div className={`absolute inset-x-0 bottom-[max(0.5rem,env(safe-area-inset-bottom))] mx-auto flex w-fit items-center rounded-full ${pill}`}>
          <button className={turn} aria-label={t("Previous page")} disabled={page === 0} onClick={() => osd.current?.goToPage(page - 1)}>‹</button>
          <p aria-live="polite">{t("Page {n} of {total}", { n: page + 1, total: sources.length })}</p>
          <button className={turn} aria-label={t("Next page")} disabled={page === sources.length - 1} onClick={() => osd.current?.goToPage(page + 1)}>›</button>
        </div>
      )}
    </div>
  );
}
