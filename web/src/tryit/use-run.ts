import type { TryReceipt, TryRunStatus } from "@shared/api";
import type { Lane } from "@shared/board-reducer";
import { useCallback, useEffect, useRef, useState } from "react";
import type { StreamStatus } from "../board/stream";
import { readWriteKey } from "./start-run";

/**
 * The server's refusals of a message (src/web/try-routes.ts), its rate limit (429 `rate_limited`) and a missing or wrong
 * write key (401 `key_required`), plus `network`: Covered could not be reached.
 */
export type SayRefusalReason = "empty" | "too_long" | "too_many" | "not_open" | "ended" | "spend_cap" | "rate_limited" | "key_required" | "network";

/** TRY_MESSAGE_MAX_CHARS' default: the server measures the trimmed text in code points, and so does this. */
export const MAX_CHARS = 300;
export const charCount = (text: string): number => [...text.trim()].length;

const SERVER_REASONS = new Set<string>(["empty", "too_long", "too_many", "not_open", "ended", "spend_cap", "rate_limited", "key_required"]);
const defaultFetch: typeof fetch = (...a) => globalThis.fetch(...a);
const runUrl = (runId: string, rest = "") => `/api/try/runs/${encodeURIComponent(runId)}${rest}`;

function parseStatus(x: unknown): TryRunStatus | null {
  if (typeof x !== "object" || x === null) return null;
  const v = x as Record<string, unknown>;
  const reasons = ["finished", "time_limit", "spend_cap", "dropped"];
  return {
    mode: v.mode === "phone" ? "phone" : "text",
    endedAt: typeof v.endedAt === "string" ? v.endedAt : null,
    endReason: typeof v.endReason === "string" && reasons.includes(v.endReason) ? (v.endReason as TryRunStatus["endReason"]) : null,
    messagesLeft: typeof v.messagesLeft === "number" && Number.isFinite(v.messagesLeft) ? v.messagesLeft : 0,
    // No number, no minutes: the page then words the limit without one, never a guess.
    maxMinutes: typeof v.maxMinutes === "number" && Number.isInteger(v.maxMinutes) && v.maxMinutes > 0 ? v.maxMinutes : 0,
  };
}

/**
 * The judge's side of a run. Every write carries this tab's write key (sessionStorage only); without one the tab
 * only watches. `status` is read on mount, again whenever `watch` changes (the campaign's status, Minh's lane), and after
 * each message sent.
 */
export function useRun(runId: string, fetchImpl: typeof fetch = defaultFetch, watch = "") {
  const [key] = useState(() => readWriteKey(runId));
  const [status, setStatus] = useState<TryRunStatus | null>(null);
  const [sent, setSent] = useState(0); // a message spent: messagesLeft is read again

  useEffect(() => {
    let gone = false;
    fetchImpl(runUrl(runId, "/status")).then(async (r) => {
      if (!r.ok) return;
      const s = parseStatus(await r.json());
      if (!gone && s) setStatus(s);
    }).catch(() => { /* the next change asks again */ });
    return () => { gone = true; };
    // fetchImpl is a test seam: it never changes during a page's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId, watch, sent]);

  const post = useCallback((path: string, body?: unknown) => fetchImpl(runUrl(runId, path), {
    method: "POST",
    headers: { "x-try-key": key ?? "", ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }), [fetchImpl, runId, key]);

  /** True once Minh's phone is picked up here (or already was): the stream catches up a moment later. */
  const answer = useCallback(async (): Promise<boolean> => {
    if (!key) return false;
    try {
      const r = await post("/answer");
      if (r.status === 204) return true;
      if (r.status === 409) {
        const body = (await r.json().catch(() => null)) as { error?: unknown } | null;
        return body?.error === "already_answered";
      }
      return false;
    } catch { return false; }
  }, [key, post]);

  const say = useCallback(async (text: string): Promise<SayRefusalReason | null> => {
    if (!key) return "not_open";
    const said = text.trim();
    if (!said) return "empty";
    if (charCount(said) > MAX_CHARS) return "too_long"; // refused here, before any request
    try {
      const r = await post("/say", { text: said });
      if (r.status === 204) { setSent((n) => n + 1); return null; }
      const body = (await r.json().catch(() => null)) as { error?: unknown } | null;
      return typeof body?.error === "string" && SERVER_REASONS.has(body.error) ? (body.error as SayRefusalReason) : "network";
    } catch { return "network"; }
  }, [key, post]);

  const hangUp = useCallback(async (): Promise<void> => {
    if (!key) return;
    await post("/hang-up").catch(() => { /* the stream says whether the call ended */ });
  }, [key, post]);

  return { answer, say, hangUp, canSpeak: key !== null, status };
}

export type ChatLine = { speaker: "agent" | "person"; text: string; at: string };
const keyOf = (l: ChatLine) => `${l.at}\u0000${l.speaker}\u0000${l.text}`;

/** `seed` first, in its order, then every line of `rest` it lacks, in theirs: never a repeat, never a drop. */
export function mergeLines(seed: readonly ChatLine[], rest: readonly ChatLine[]): ChatLine[] {
  const seen = new Set<string>();
  const out: ChatLine[] = [];
  for (const l of [...seed, ...rest]) {
    const k = keyOf(l);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ speaker: l.speaker, text: l.text, at: l.at });
  }
  return out;
}

const isLine = (x: unknown): x is ChatLine => {
  const v = x as Record<string, unknown> | null;
  return typeof v === "object" && v !== null && (v.speaker === "agent" || v.speaker === "person") && typeof v.text === "string" && typeof v.at === "string";
};

/** Counts the stream's reconnects: each time it is live again after "reconnecting". */
export function useReconnects(status: StreamStatus): number {
  const [n, setN] = useState(0);
  const last = useRef(status);
  useEffect(() => {
    if (last.current === "reconnecting" && status === "live") setN((x) => x + 1);
    last.current = status;
  }, [status]);
  return n;
}

/**
 * Minh's whole call. The Board keeps only a lane's last three turns, so the chat is seeded from the receipt's transcript
 * (on mount and on each reconnect, `epoch`) and every new turn on the lane is merged in, keyed by time, speaker and text.
 * A lane that has moved on past lines this chat never saw (three new turns between two renders) asks the receipt again.
 */
export function useTranscript(runId: string, minh: Lane | null, fetchImpl: typeof fetch = defaultFetch, epoch = 0): ChatLine[] {
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [reseed, setReseed] = useState(0);

  useEffect(() => {
    let gone = false;
    fetchImpl(runUrl(runId, "/receipt")).then(async (r) => {
      if (!r.ok) return;
      const body = (await r.json()) as Partial<TryReceipt> | null;
      const seed = Array.isArray(body?.transcript) ? body.transcript.filter(isLine) : [];
      if (!gone) setLines((now) => mergeLines(seed, now));
    }).catch(() => { /* the lane's own turns still show */ });
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId, epoch, reseed]);

  const turns = minh?.turns;
  useEffect(() => {
    if (!turns || turns.length === 0) return;
    const known = new Set(lines.map(keyOf));
    const fresh = turns.filter((t) => !known.has(keyOf(t)));
    if (fresh.length === 0) return;
    if (lines.length > 0 && turns.length >= 3 && fresh.length === turns.length) setReseed((x) => x + 1); // lines may have been skipped
    setLines((now) => mergeLines(now, turns));
  }, [turns, lines]);

  return lines;
}
