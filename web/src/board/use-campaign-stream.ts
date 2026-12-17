import { useEffect, useState } from "react";
import { applyStreamMessage, INITIAL_VIEW, parseStreamMessage, type StreamView } from "./stream";

export interface EventSourceLike {
  readyState: number;
  onerror: ((e: Event) => void) | null;
  /** Fires on the first connection and on every automatic reconnect. */
  onopen: ((e: Event) => void) | null;
  addEventListener(type: string, fn: (e: MessageEvent) => void): void;
  close(): void;
}

export interface StreamDeps {
  EventSource: new (url: string) => EventSourceLike;
  fetch: typeof fetch;
}

const CLOSED = 2;
/** After this long without a first snapshot while the browser is still retrying, the page says so instead of staying a skeleton. */
export const UNREACHABLE_AFTER_MS = 10_000;
const browserDeps = (): StreamDeps => ({ EventSource: globalThis.EventSource, fetch: (...a) => globalThis.fetch(...a) });

/**
 * One EventSource per Board. The browser reconnects by itself and sends Last-Event-ID, so the server replies
 * with only the missing deltas (Task 5); a fresh snapshot replaces the board when the server cannot resume.
 * `base`: where the stream lives (a Try it run streams from /api/try/runs, with the same frames).
 * `unreachable`: no first snapshot yet and the browser is still retrying after UNREACHABLE_AFTER_MS.
 */
export function useCampaignStream(campaignId: string, deps?: StreamDeps, base = "/api/campaigns"): StreamView & { retry: () => void; unreachable: boolean } {
  // The view belongs to one campaign id: a state for another id is never returned, not even for one commit.
  const [state, setState] = useState({ id: campaignId, view: INITIAL_VIEW });
  const [slow, setSlow] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const update = (f: (v: StreamView) => StreamView) => setState((s) => (s.id === campaignId ? { id: campaignId, view: f(s.view) } : s));
    setState((s) => (s.id === campaignId && s.view === INITIAL_VIEW ? s : { id: campaignId, view: INITIAL_VIEW }));
    setSlow(false);
    const d = deps ?? browserDeps();
    const id = encodeURIComponent(campaignId);
    const source = new d.EventSource(`${base}/${id}/stream`);
    let gone = false;
    const slowTimer = setTimeout(() => { if (!gone && source.readyState === 0) setSlow(true); }, UNREACHABLE_AFTER_MS);
    for (const type of ["snapshot", "delta"]) {
      source.addEventListener(type, (e) => {
        if (gone) return;
        const msg = parseStreamMessage(type, String(e.data));
        if (msg) update((v) => applyStreamMessage(v, msg, Date.now()));
      });
    }
    // A reconnect that resumes with no new deltas sends nothing else, so the connection itself says "live" again.
    source.onopen = () => {
      if (!gone) update((v) => (v.board && v.status === "reconnecting" ? { ...v, status: "live" } : v));
    };
    source.onerror = () => {
      if (gone) return;
      if (source.readyState !== CLOSED) {
        update((v) => ({ ...v, status: v.board ? "reconnecting" : "connecting" }));
        return;
      }
      // The browser gave up (the server answered something other than a stream): ask once why (not signed in, not this agency's, gone).
      d.fetch(`${base}/${id}`).then(
        (r) => { if (!gone) update((v) => ({ ...v, status: r.status === 401 ? "signed_out" : r.status === 403 ? "forbidden" : r.status === 404 ? "missing" : "error" })); },
        () => { if (!gone) update((v) => ({ ...v, status: "error" })); },
      );
    };
    return () => {
      gone = true;
      clearTimeout(slowTimer);
      source.close();
    };
    // deps is a test seam: it never changes during a page's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId, base, attempt]);

  const view = state.id === campaignId ? state.view : INITIAL_VIEW;
  return {
    ...view,
    unreachable: slow && !view.board,
    retry: () => {
      setState({ id: campaignId, view: INITIAL_VIEW });
      setAttempt((a) => a + 1);
    },
  };
}
