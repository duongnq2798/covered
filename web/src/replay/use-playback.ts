import { useCallback, useEffect, useRef, useState } from "react";

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Real-time playback of a recorded run. The position is the monotone clock (performance.now, immune to the device's
 * wall clock being changed) since the last anchor (play or seek), so a busy or hidden tab skips frames, never seconds,
 * and returning to the tab jumps to where the story would be (or stops at the end). Timers live only while playing and
 * are cleared on pause, at the end and on unmount. Under prefers-reduced-motion nothing starts by itself, whatever
 * `autoplay` says; an explicit press still plays.
 */
export function usePlayback({ durationMs, tickMs = 100, autoplay = false, initialMs = 0 }: { durationMs: number; tickMs?: number; autoplay?: boolean; initialMs?: number }) {
  const clamp = (ms: number) => Math.min(durationMs, Math.max(0, ms));
  const [positionMs, setPosition] = useState(() => clamp(initialMs));
  const [playing, setPlaying] = useState(() => autoplay && !prefersReducedMotion() && clamp(initialMs) < durationMs);
  const durationRef = useRef(durationMs);
  durationRef.current = durationMs;
  const posRef = useRef(positionMs);
  const anchor = useRef({ wall: performance.now(), pos: positionMs });
  const playingRef = useRef(playing);
  playingRef.current = playing;

  /** Exactly where the story is now, never behind the last tick and never outside [0, duration]. */
  const current = useCallback(() => {
    const p = anchor.current.pos + (performance.now() - anchor.current.wall);
    return Math.min(durationRef.current, Math.max(0, p));
  }, []);
  const commit = useCallback((p: number) => {
    posRef.current = p;
    anchor.current = { wall: performance.now(), pos: p };
    setPosition(p);
  }, []);

  useEffect(() => {
    if (!playing) return;
    anchor.current = { wall: performance.now(), pos: posRef.current };
    const tick = () => {
      const p = current();
      posRef.current = p;
      setPosition(p);
      if (p >= durationRef.current) setPlaying(false);
    };
    const timer = setInterval(tick, tickMs);
    const onVisible = () => { if (document.visibilityState !== "hidden") tick(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [playing, tickMs, current]);

  const seek = useCallback((ms: number) => {
    const p = Math.min(durationRef.current, Math.max(0, Number.isFinite(ms) ? ms : 0));
    commit(p);
    if (p >= durationRef.current) setPlaying(false);
  }, [commit]);
  const play = useCallback(() => {
    if (playingRef.current) {
      commit(current()); // already playing: re-anchor at the exact moment
      return;
    }
    commit(posRef.current >= durationRef.current ? 0 : posRef.current);
    setPlaying(true);
  }, [commit, current]);
  const pause = useCallback(() => {
    if (playingRef.current) commit(current()); // the exact moment, not the last tick
    setPlaying(false);
  }, [commit, current]);
  const toggle = useCallback(() => (playing ? pause() : play()), [playing, pause, play]);

  return { positionMs, playing, ended: positionMs >= durationMs, play, pause, toggle, seek };
}
