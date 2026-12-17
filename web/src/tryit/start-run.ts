import type { TryPhoneStart, TryRefusalBody, TryRefusalReason, TryRunCreated } from "@shared/api";
import { paths } from "@shared/routes";
import { navigate } from "../router";
import { REFUSAL_COPY } from "./words";

export type StartResult =
  | { kind: "started"; runId: string }
  | { kind: "refused"; reason: TryRefusalReason; message: string }
  | { kind: "error" };

const REASONS = new Set<string>(Object.keys(REFUSAL_COPY));

/** The write key lives in this tab's sessionStorage only: never localStorage, never the URL. */
export function readWriteKey(runId: string): string | null {
  try { return sessionStorage.getItem(`try:${runId}`); } catch { return null; }
}

export async function startRun(fetchImpl: typeof fetch = (...a) => fetch(...a), phone?: TryPhoneStart): Promise<StartResult> {
  try {
    const res = await fetchImpl("/api/try/runs", phone
      ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone }) }
      : { method: "POST" });
    if (res.status === 201) {
      const body = (await res.json()) as TryRunCreated;
      if (typeof body.runId !== "string" || typeof body.writeKey !== "string") return { kind: "error" };
      try { sessionStorage.setItem(`try:${body.runId}`, body.writeKey); } catch { return { kind: "error" }; }
      navigate(paths.tryRun(body.runId));
      return { kind: "started", runId: body.runId };
    }
    if (res.status === 400 || res.status === 403 || res.status === 429 || res.status === 503) {
      const body = (await res.json()) as Partial<TryRefusalBody>;
      if (body.error && REASONS.has(body.error)) {
        return { kind: "refused", reason: body.error, message: typeof body.message === "string" && body.message.trim() ? body.message : REFUSAL_COPY[body.error] };
      }
    }
    return { kind: "error" };
  } catch {
    return { kind: "error" };
  }
}
