import { useLayoutEffect, useState } from "react";
import { DURATION } from "../motion";

/**
 * The Snap (spec §3.1) plays once, for a booking that arrives while someone is watching. `liveFillId` is the stream's
 * liveFillId: it stays set while later events land, so the timer is keyed to the booking alone. A layout effect turns
 * it on before the first paint of the covered Board.
 */
export function useSnap(liveFillId: number | null): boolean {
  const [snapping, setSnapping] = useState(false);
  useLayoutEffect(() => {
    if (liveFillId === null) {
      setSnapping(false);
      return;
    }
    setSnapping(true);
    const t = setTimeout(() => setSnapping(false), DURATION.snap);
    return () => clearTimeout(t);
  }, [liveFillId]);
  return snapping;
}
