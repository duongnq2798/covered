import type { CampaignEvent } from "@shared/events";
import { foldEvents } from "@shared/board-reducer";
import { DEMO_RUN_ID } from "@shared/recorded-run";
import { SOURCE_LABEL, type RunSource } from "../ui/source-label";
import { demoRun } from "../runs/demo-run";
import { replayTimeline } from "./timeline";

/**
 * `source` and `label` say what the events are (spec §3.7): the bundled recorded run carries its own, a logged campaign
 * takes both from its summary (the engine's `source`), so the page never says "Real calls" about a simulated run.
 */
export interface ReplayRun { campaignId: string; events: CampaignEvent[]; label: string; source: RunSource }
/** Why a load failed: network (nothing arrived), server (5xx), unusable (the body is not a replayable log), times (its clock values are not usable). */
export type LoadErrorCause = "network" | "server" | "unusable" | "times";
export type LoadResult = { kind: "ready"; run: ReplayRun } | { kind: "missing" } | { kind: "signed_out" } | { kind: "forbidden" } | { kind: "error"; cause: LoadErrorCause };

/** A replay never needs more than a shift's worth of time; a longer span means the log's times are wrong. */
export const MAX_REPLAY_SPAN_MS = 48 * 60 * 60 * 1000;
/**
 * A campaign logs tens to a few hundred events. The reducer (engine code) slows sharply with count, and every replayed
 * frame folds the log again, so a body past this is refused before it can freeze the tab (measured: 8k events fold in ~2 s).
 */
export const MAX_REPLAY_EVENTS = 5_000;
const EARLIEST_AT_MS = Date.parse("2020-01-01T00:00:00Z");

/** The response body is untrusted: only an `events` array of objects with an integer id, a string type and a readable string time passes. */
function eventsOf(body: unknown): { events: CampaignEvent[] } | { cause: LoadErrorCause } {
  if (typeof body !== "object" || body === null) return { cause: "unusable" };
  const events = (body as { events?: unknown }).events;
  if (!Array.isArray(events) || events.length > MAX_REPLAY_EVENTS) return { cause: "unusable" };
  let first = Infinity;
  let last = -Infinity;
  for (const e of events) {
    if (typeof e !== "object" || e === null) return { cause: "unusable" };
    const { id, type, at } = e as Record<string, unknown>;
    if (!Number.isInteger(id) || typeof type !== "string" || typeof at !== "string") return { cause: "unusable" };
    const ms = Date.parse(at);
    if (!Number.isFinite(ms)) return { cause: "unusable" };
    if (ms < first) first = ms;
    if (ms > last) last = ms;
  }
  if (events.length > 0 && (first < EARLIEST_AT_MS || last - first > MAX_REPLAY_SPAN_MS)) return { cause: "times" };
  return { events: events as CampaignEvent[] };
}

/** The summary's `source` is the only thing that says what a logged run is; anything else is refused rather than guessed. */
async function sourceOf(res: Response): Promise<RunSource | null> {
  try {
    const source = ((await res.json()) as { source?: unknown } | null)?.source;
    return source === "sim" || source === "live" ? source : null;
  } catch {
    return null;
  }
}

const RECORDED: LoadResult = { kind: "ready", run: { campaignId: DEMO_RUN_ID, events: demoRun.events, label: demoRun.label, source: demoRun.source } };

/**
 * The recorded run ships with the app: it is ready at once, with no request, so the replay draws it in its first render
 * (and it can be prerendered). Always the same object, so setting it again changes nothing. Null for any other id.
 */
export function recordedRun(campaignId: string): LoadResult | null {
  return campaignId === DEMO_RUN_ID ? RECORDED : null;
}

/** The recorded run is bundled (no server, no network); any other campaign comes from the event log. */
export async function loadReplayRun(campaignId: string, fetchImpl: typeof fetch = (...a) => fetch(...a)): Promise<LoadResult> {
  const recorded = recordedRun(campaignId);
  if (recorded) return recorded;
  const id = encodeURIComponent(campaignId);
  let res: Response;
  let summaryRes: Response;
  try {
    [res, summaryRes] = await Promise.all([fetchImpl(`/api/campaigns/${id}/events`), fetchImpl(`/api/campaigns/${id}`)]);
  } catch {
    return { kind: "error", cause: "network" };
  }
  // Not signed in is settled first; a session for another sandbox is told so plainly, never sent to sign in again.
  if (res.status === 401 || summaryRes.status === 401) return { kind: "signed_out" };
  if (res.status === 403 || summaryRes.status === 403) return { kind: "forbidden" };
  if (res.status === 404) return { kind: "missing" };
  if (res.status >= 500 || summaryRes.status >= 500) return { kind: "error", cause: "server" };
  if (!res.ok || !summaryRes.ok) return { kind: "error", cause: "unusable" };
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { kind: "error", cause: "unusable" };
  }
  const source = await sourceOf(summaryRes);
  if (!source) return { kind: "error", cause: "unusable" };
  const checked = eventsOf(body);
  if ("cause" in checked) return { kind: "error", cause: checked.cause };
  const { events } = checked;
  if (events.length === 0) return { kind: "missing" };
  // The browser folds the raw log itself (live Boards are folded on the server), so prove it folds before the page tries.
  try {
    foldEvents(events);
    replayTimeline(events);
  } catch {
    return { kind: "error", cause: "unusable" };
  }
  return { kind: "ready", run: { campaignId, events, label: SOURCE_LABEL[source], source } };
}
