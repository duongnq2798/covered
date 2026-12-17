import type { StatusReport } from "@shared/api";
import { useEffect, useState } from "react";
import { cx } from "../lib/format";
import { hasServer } from "../site";
import { Glyph } from "../ui/glyph";
import s from "./live-line.module.css";
import { useStatus } from "./use-status";

/** Clock skew up to this far ahead still reads "just now"; further ahead is not a time we can stand behind. */
export const SKEW_MS = 5 * 60_000;
const LIVE_WITHIN_S = 86_400;

/**
 * How long ago, in words. A time a little ahead (clock skew) reads "just now", never a negative number.
 * Null when the string is not a time, `now` is not a time, or the time is more than 5 min ahead: the caller leaves it out.
 */
export function agoText(iso: string, now: Date): string | null {
  const t = Date.parse(iso);
  const n = now.getTime();
  if (!Number.isFinite(t) || !Number.isFinite(n) || t - n > SKEW_MS) return null;
  const secs = Math.max(0, (n - t) / 1000);
  if (secs < 60) return "just now";
  if (secs < 3600) return `${Math.floor(secs / 60)} min ago`;
  if (secs < 86_400) return `${Math.floor(secs / 3600)} h ago`;
  const d = Math.floor(secs / 86_400);
  return `${d} ${d === 1 ? "day" : "days"} ago`;
}

/** Spec §3.0: "Live · last real call 4 min ago" within 24 h; older, a plain "Last real call 40 days ago" (never "Live"). Real value or nothing. */
export function liveLine(r: StatusReport, now: Date): { text: string; live: boolean } | null {
  const ago = r.lastRealCallAt ? agoText(r.lastRealCallAt, now) : null;
  if (!ago || !r.lastRealCallAt) return null;
  const live = (now.getTime() - Date.parse(r.lastRealCallAt)) / 1000 < LIVE_WITHIN_S;
  return { text: live ? `Live · last real call ${ago}` : `Last real call ${ago}`, live };
}

export function liveLineText(r: StatusReport, now: Date): string | null {
  return liveLine(r, now)?.text ?? null;
}

/** True once the page has painted and loaded: a macrotask after the window's `load`, so nothing here competes with the first paint. */
function useAfterLoad(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const go = () => { timer = setTimeout(() => setReady(true), 0); };
    if (document.readyState === "complete") go();
    else window.addEventListener("load", go, { once: true });
    return () => { window.removeEventListener("load", go); clearTimeout(timer); };
  }, []);
  return ready;
}

/**
 * Fetches in an effect only, and only after the page has loaded: the server markup and the first client render are both
 * empty, so hydration matches, and the request never lands between the first byte and the largest paint (it moved the
 * landing's Lighthouse LCP between 0.75 s and 1.4 s run to run).
 */
export function LiveLine({ fetchImpl }: { fetchImpl?: typeof fetch }) {
  const ready = useAfterLoad();
  return ready && hasServer() ? <LiveLineFetch fetchImpl={fetchImpl} /> : null;
}

function LiveLineFetch({ fetchImpl }: { fetchImpl?: typeof fetch }) {
  const { report } = useStatus(fetchImpl);
  const line = report ? liveLine(report, new Date()) : null;
  if (!line) return null;
  return (
    <p className={cx("voice-machine", s.line)}>
      {line.live ? <Glyph name="dot" size={12} /> : null}
      {line.text}
    </p>
  );
}
