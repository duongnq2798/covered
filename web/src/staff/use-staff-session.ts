import type { SignedIn } from "@shared/auth-api";
import { useCallback, useEffect, useState } from "react";

export type StaffSessionState =
  | { kind: "checking" } | { kind: "off" } | { kind: "signed_out" } | { kind: "signed_in"; session: SignedIn } | { kind: "unreachable" };

/** One stable function: a default parameter would be a new function every render and restart the effect below forever. */
export const browserFetch: typeof fetch = (...a) => fetch(...a);

/** Runs `fn` once the browser has painted the current frame (a frame, then a task); returns a cancel. */
export function afterFirstPaint(fn: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  if (typeof requestAnimationFrame !== "function") {
    timer = setTimeout(fn, 0);
    return () => clearTimeout(timer);
  }
  const frame = requestAnimationFrame(() => { timer = setTimeout(fn, 0); });
  return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
}

/** Who is signed in, from GET /api/auth/session. "off": this server runs no sign-in (404), so nothing is offered. */
export function useStaffSession(fetchImpl: typeof fetch = browserFetch) {
  const [state, set] = useState<StaffSessionState>({ kind: "checking" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let gone = false;
    const check = async () => {
      try {
        const res = await fetchImpl("/api/auth/session", { credentials: "same-origin" });
        if (res.status === 404) {
          if (!gone) set({ kind: "off" });
          return;
        }
        const body = (await res.json().catch(() => null)) as { session?: SignedIn | null } | null;
        if (gone) return;
        if (!res.ok || !body || body.session === undefined) return set({ kind: "unreachable" });
        set(body.session ? { kind: "signed_in", session: body.session } : { kind: "signed_out" });
      } catch {
        if (!gone) set({ kind: "unreachable" });
      }
    };
    // Lighthouse: the request went out with the page's own and delayed its first content. The chip keeps its width while it
    // checks, so it waits for the first paint.
    const cancel = afterFirstPaint(() => void check());
    return () => { gone = true; cancel(); };
  }, [fetchImpl, attempt]);
  const reload = useCallback(() => { set({ kind: "checking" }); setAttempt((n) => n + 1); }, []);
  return { state, set, reload };
}
