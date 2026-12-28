"use client";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/components/Lang";
import { dropTake, keepPart, startTake, takeFile } from "@/lib/takes";
import { SAVE } from "./Fields";

// The first can still be opened if it was cut off halfway. iPhones only write the others.
const TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
// A new file starts before one gets too big to send: see FILE_LIMIT in lib/upload.ts.
const BIG = 40 * 1024 * 1024;
const clock = (s: number) => [...(s >= 3600 ? [Math.floor(s / 3600)] : []), Math.floor(s / 60) % 60, s % 60].map((n, i) => (i ? String(n).padStart(2, "0") : n)).join(":");
export type Taken = { id: string; file: File };
export type Phase = "ready" | "asking" | "recording" | "taken";

/** Records in the page, for as long as they like. Nothing is sent until they press save. `name` is what the file will be called. */
export function Recorder({ name, busy, status, blocked, onSave, onPhase }: { name: string; busy: boolean; status: string; /** Why it can’t be saved yet. */ blocked?: string; onSave: (takes: Taken[]) => void; onPhase: (phase: Phase) => void }) {
  const t = useT();
  const [phase, setPhase] = useState<Phase>("ready");
  const [seconds, setSeconds] = useState(0);
  const [takes, setTakes] = useState<(Taken & { url: string })[]>([]);
  const [cut, setCut] = useState(false);
  const [error, setError] = useState("");
  const stop = useRef<(() => void) | null>(null), gone = useRef(false);

  useEffect(() => { onPhase(phase); }, [phase, onPhase]);
  useEffect(() => { gone.current = false; return () => { gone.current = true; stop.current?.(); }; }, []);
  useEffect(() => () => takes.forEach((x) => URL.revokeObjectURL(x.url)), [takes]);
  useEffect(() => {
    if (phase !== "recording") return;
    const from = Date.now(), tick = setInterval(() => setSeconds(Math.floor((Date.now() - from) / 1000)), 500);
    return () => clearInterval(tick);
  }, [phase]);

  async function start() {
    for (const x of takes) void dropTake(x.id).catch(() => {});
    setError(""); setTakes([]); setSeconds(0); setCut(false); setPhase("asking");
    let mic: MediaStream;
    try {
      // A phone’s noise filter is made for calls and mutes whoever sits further away. Noise is taken out later instead.
      mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
    } catch {
      setPhase("ready");
      return setError(t("The microphone isn’t on for this page. Allow it in your browser’s settings, or use your phone’s own recorder and add the file below."));
    }
    let lock: WakeLockSentinel | null = null, ended = false, current: MediaRecorder | null = null;
    const made: Taken[] = [];
    // A phone that goes to sleep may stop recording. The lock is lost whenever they look at another app.
    const awake = async () => { if (!ended && document.visibilityState === "visible") lock = await navigator.wakeLock?.request("screen").catch(() => null) ?? null; };
    const finish = () => {
      mic.getTracks().forEach((x) => x.stop());
      document.removeEventListener("visibilitychange", awake);
      void lock?.release().catch(() => {});
      stop.current = null;
      if (gone.current) return;
      if (made.length) { setTakes(made.map((x) => ({ ...x, url: URL.createObjectURL(x.file) }))); setPhase("taken"); }
      else { setPhase("ready"); setError(t("Nothing was recorded. Try again.")); }
    };
    if (gone.current) { ended = true; return finish(); }
    const next = () => {
      const r = current = new MediaRecorder(mic, { mimeType: TYPES.find((x) => MediaRecorder.isTypeSupported(x)), audioBitsPerSecond: 48000 });
      const id = crypto.randomUUID(), parts: Blob[] = [];
      let size = 0, type = "audio/webm", begun: Promise<unknown> | null = null;
      r.ondataavailable = (e) => {
        if (!e.data.size) return;
        type = (r.mimeType || e.data.type || type).split(";")[0];
        parts.push(e.data); size += e.data.size;
        // Kept in memory as well, so a full phone doesn’t stop the talk.
        begun ??= startTake({ id, name, type, at: Date.now() });
        begun = begun.then(() => keepPart(id, e.data)).catch(() => {});
        if (size > BIG && r.state === "recording" && !ended) r.stop();
      };
      // Also runs when a phone call takes the microphone, so what was said until then is kept.
      r.onstop = () => {
        if (parts.length) made.push({ id, file: takeFile(name, type, parts) });
        if (!ended && size > BIG && mic.active) { try { return next(); } catch {} }
        ended = true;
        finish();
      };
      r.start(3000);
    };
    try {
      next();
      stop.current = () => { ended = true; if (current?.state === "recording") current.stop(); };
      mic.getAudioTracks()[0]?.addEventListener("mute", () => setCut(true));
      setPhase("recording");
      document.addEventListener("visibilitychange", awake);
      await awake();
    } catch {
      ended = true; mic.getTracks().forEach((x) => x.stop());
      setPhase("ready");
      setError(t("This browser can’t record. Use your phone’s own recorder and add the file below."));
    }
  }

  return (
    <div>
      {phase === "recording" ? <>
        <div className="flex items-center gap-4">
          <p className="flex items-center gap-3 text-3xl font-bold tabular-nums"><span aria-hidden className="size-4 animate-pulse rounded-full bg-[#c0392b] motion-reduce:animate-none" />{clock(seconds)}</p>
          <button type="button" onClick={() => stop.current?.()} className={SAVE}>{t("Stop")}</button>
        </div>
        <p className="mt-2 text-sm text-fern">{t("Leave this page open and the screen on. Pauses are fine.")}</p>
        {cut && <p role="alert" className="mt-1 font-semibold text-[#9c2f12]">{t("The microphone was cut off for a moment, perhaps by a call or another app. What was said before is kept.")}</p>}
      </> : phase === "taken" ? <>
        {takes.map((x) => <audio key={x.id} controls src={x.url} aria-label={t("Your recording")} className="mb-2 w-full" />)}
        <button type="button" disabled={busy || !!blocked} onClick={() => onSave(takes)} className={SAVE}>{busy ? status || t("Saving…") : t("Save this recording")}</button>
        {blocked && <p className="mt-2 font-semibold">{blocked}</p>}
        {!busy && <button type="button" onClick={() => { if (seconds < 60 || window.confirm(t("This throws away what you just recorded. Record again?"))) void start(); }} className="mt-1 min-h-11 w-full font-semibold underline underline-offset-4">{t("Record it again")}</button>}
      </> : (
        <button type="button" disabled={phase === "asking" || busy} onClick={() => void start()} className="flex min-h-16 w-full items-center justify-center gap-3 rounded-full bg-coral px-5 text-xl font-bold text-ink disabled:opacity-60"><span aria-hidden className="size-4 rounded-full bg-[#c0392b]" />{t("Record")}</button>
      )}
      <p role="alert" className="mt-2 font-semibold text-[#9c2f12] empty:hidden">{error}</p>
    </div>
  );
}
