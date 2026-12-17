import type { StatusReport } from "@shared/api";
import { useEffect, useState } from "react";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

/**
 * The status JSON is untrusted: a body of the wrong shape is a failure, never a value shown as fact.
 * `lastRealCallAt` is only checked to be a string: an unreadable time is shown as "Time not readable" and left out of
 * the live line, so one bad field does not blank the whole page.
 */
export function parseStatus(body: unknown): StatusReport | null {
  if (!isObj(body) || !isObj(body.spendToday)) return null;
  const sp = body.spendToday;
  const ok =
    typeof body.version === "string" &&
    (body.lastRealCallAt === null || typeof body.lastRealCallAt === "string") &&
    body.lastSelfCheck === null &&
    (body.latencyP50Ms24h === null || isNum(body.latencyP50Ms24h)) &&
    typeof body.latencyTurns24h === "number" && Number.isInteger(body.latencyTurns24h) && body.latencyTurns24h >= 0 &&
    typeof body.spendMetered === "boolean" &&
    typeof sp.day === "string" && isNum(sp.twilioUsd) && isNum(sp.llmUsd) && isNum(sp.totalUsd) && (sp.ceilingUsd === null || isNum(sp.ceilingUsd));
  return ok ? (body as unknown as StatusReport) : null;
}

/** Why the status could not be shown: the page words its error by this. */
export type StatusFailure = "network" | "http" | "shape";

export function useStatus(fetchImpl: typeof fetch = (...a) => fetch(...a)) {
  const [report, setReport] = useState<StatusReport | null>(null);
  const [failure, setFailure] = useState<StatusFailure | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let gone = false;
    setFailure(null);
    const fail = (f: StatusFailure) => { if (!gone) setFailure(f); };
    fetchImpl("/api/status").then(
      async (r) => {
        if (!r.ok) return fail("http");
        let body: unknown;
        try { body = await r.json(); } catch { return fail("shape"); }
        const parsed = parseStatus(body);
        if (!parsed) return fail("shape");
        if (!gone) setReport(parsed);
      },
      () => fail("network"),
    );
    return () => { gone = true; };
    // fetchImpl is a test seam: it never changes during a page's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);
  return { report, failed: failure !== null, failure, retry: () => setAttempt((a) => a + 1) };
}
