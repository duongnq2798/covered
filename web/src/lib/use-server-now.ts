import { useEffect, useMemo, useState } from "react";

/**
 * The server's clock: the instant the snapshot named, plus the time that has passed on the device's monotonic clock
 * since. It is worked out while rendering, so the first frame after a snapshot is already right, and it ignores later
 * changes of the device's wall clock (an NTP step, the user editing it). `offsetMs` is serverNow minus Date.now() at
 * the snapshot; Date.now() is read once, to anchor, whenever the offset changes. A state counter makes it tick.
 */
export function useServerNow(offsetMs: number, tickMs = 1000): Date {
  const [, setTick] = useState(0);
  const anchor = useMemo(() => ({ serverMs: Date.now() + offsetMs, perfMs: performance.now() }), [offsetMs]);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), tickMs);
    return () => clearInterval(t);
  }, [tickMs]);
  return new Date(anchor.serverMs + (performance.now() - anchor.perfMs));
}
