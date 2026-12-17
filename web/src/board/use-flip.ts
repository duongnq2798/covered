import { useLayoutEffect, useRef, type RefObject } from "react";
import { DURATION, EASING } from "../motion";

/**
 * The winner's row rises to the top (spec §3.5). FLIP: remember where each row was, and when the order changes during a
 * live fill (`active`, useSnap's window), slide each row from its old place with transform only. A reload or a snapshot
 * is never active, so it never animates (Review Focus 4). Reduced motion: no slide; the rows simply are in order (the
 * covered row and the stamp crossfade in CSS instead).
 *
 * useSnap raises `active` in a layout effect, so in the live wiring the order changes in render N and `active` turns
 * true in render N+1. The rects from before a reorder that was not yet active are therefore kept for exactly one more
 * run, and an activation in that run consumes them. Anything older is dropped, so a stale reorder is never replayed.
 * The slides it starts are cancelled before every re-measure and on unmount: a rerun mid-slide never reads an in-flight
 * transform and never stacks a second slide. They use composite "add", so the CSS settle on the same row still shows.
 */
export function useFlip(list: RefObject<HTMLElement | null>, keys: readonly string[], active: boolean): void {
  const last = useRef(new Map<string, number>());
  const lastOrder = useRef<string | null>(null);
  const pending = useRef<Map<string, number> | null>(null);
  const pendingAt = useRef(0);
  const commits = useRef(0);
  const running = useRef<Animation[]>([]);
  const order = keys.join("\u0000");
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    for (const a of running.current) a.cancel();
    running.current = [];
    const rows = [...el.querySelectorAll<HTMLElement>(":scope > [data-key]")];
    const next = new Map(rows.map((r) => [r.dataset.key!, r.getBoundingClientRect().top]));
    const reordered = lastOrder.current !== null && lastOrder.current !== order;
    const from = reordered ? last.current : pending.current;
    const still = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (active && !still && from) {
      for (const r of rows) {
        const before = from.get(r.dataset.key!);
        const after = next.get(r.dataset.key!)!;
        if (before === undefined || Math.abs(before - after) < 1) continue;
        running.current.push(r.animate(
          [{ transform: `translateY(${before - after}px)` }, { transform: "none" }],
          { duration: DURATION.slow, easing: EASING.outExpo, composite: "add" },
        ));
      }
    }
    pending.current = reordered && !active ? last.current : null;
    pendingAt.current = commits.current;
    lastOrder.current = order;
    last.current = next;
  }, [order, active, list]);
  // Runs after the effect above on every commit: a kept reorder survives the one commit that follows it, then is dropped.
  useLayoutEffect(() => {
    commits.current += 1;
    if (pending.current && pendingAt.current < commits.current - 1) pending.current = null;
  });
  useLayoutEffect(() => () => { for (const a of running.current) a.cancel(); running.current = []; }, []);
}
