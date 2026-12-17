import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { EventStore } from "../coordination/events.js";
import type { Repo } from "../domain/repo.js";
import type { ApiError, CampaignEventsResponse, CampaignListResponse, CampaignSummary } from "../shared/api.js";
import { foldEvents, type BoardState } from "../shared/board-reducer.js";
import type { CampaignEvent } from "../shared/events.js";
import { CAMPAIGN_ID } from "../shared/routes.js";
import { maskEvent } from "./redact.js";
import type { SessionRead } from "./staff-auth.js";

export const isCampaignId = (id: unknown): id is string => typeof id === "string" && CAMPAIGN_ID.test(id);
/**
 * The campaign's events, or null when the id is malformed, unknown, or any of its events belongs to another sandbox.
 * Every per-campaign route (read, stream, approve) uses this one check, so they all agree on what exists.
 */
export function campaignEventsInScope(store: EventStore, sandboxId: string, id: unknown): CampaignEvent[] | null {
  if (!isCampaignId(id)) return null;
  const events = store.forCampaign(id);
  return events.length > 0 && events.every((e) => e.sandboxId === sandboxId) ? events : null;
}
export type Reader = "full" | "masked" | "denied";
export interface ReadGate { reader(req: FastifyRequest, o?: SessionRead): Reader; signedIn(req: FastifyRequest): boolean }
export const SIGN_IN: ApiError = { error: "sign_in_required", message: "Sign in to see this agency's calls." };
export const NOT_YOURS: ApiError = { error: "forbidden", message: "This account cannot see this agency's calls." };
/** 401 when nobody is signed in, 403 when someone of another sandbox is; null when the read may go ahead. */
export function denial(gate: ReadGate | undefined, req: FastifyRequest): { code: 401 | 403; body: ApiError } | null {
  if (!gate || gate.reader(req) !== "denied") return null;
  return gate.signedIn(req) ? { code: 403, body: NOT_YOURS } : { code: 401, body: SIGN_IN };
}
export const notFound = (): ApiError => ({ error: "not_found", message: "No campaign with this id." });

/** Null when the fold has no campaign yet: an id or sandbox is never made up. */
export function summarize(b: BoardState): CampaignSummary | null {
  if (b.campaignId === null || b.sandboxId === null) return null;
  return {
    campaignId: b.campaignId, sandboxId: b.sandboxId, shiftId: b.shift?.shiftId ?? null, status: b.status,
    clientName: b.shift?.clientName ?? null, calloutFirstName: b.callout?.firstName ?? null, openedAt: b.openedAt,
    closedAt: b.closedAt, timeToFillMs: b.receipt?.timeToFillMs ?? null, lastEventId: b.lastEventId,
    source: b.source,
  };
}

function limitOf(raw: unknown): number {
  const n = Number.parseInt(String(raw ?? ""), 10);
  return Number.isFinite(n) ? Math.min(50, Math.max(1, n)) : 20;
}

/**
 * Read-only views of the engine's event log. Every answer is a fold of stored events: nothing is cached or invented.
 * Plan 2a scopes every per-campaign read to the server's configured sandbox: a campaign of another sandbox answers
 * exactly like an unknown id (404 not_found), so its existence is not revealed. The list, detail, events and stream routes (and Task 12's
 * approve route) all use `campaignEventsInScope`.
 */
export function registerCampaignRoutes(app: FastifyInstance, deps: { repo: Repo; events: EventStore; sandboxId: string; gate?: ReadGate }): void {
  const inScope = (id: unknown) => campaignEventsInScope(deps.events, deps.sandboxId, id);

  app.get("/api/campaigns", async (req, reply): Promise<CampaignListResponse | FastifyReply> => {
    const d = denial(deps.gate, req);
    if (d) return reply.code(d.code).send(d.body);
    const ids = deps.repo.recentCampaignIds(deps.sandboxId, limitOf((req.query as Record<string, unknown>).limit));
    const campaigns = ids.map((id) => inScope(id)).map((events) => (events ? summarize(foldEvents(events)) : null)).filter((c): c is CampaignSummary => c !== null);
    return { campaigns };
  });

  app.get("/api/campaigns/:id", async (req, reply) => {
    const d = denial(deps.gate, req);
    if (d) return reply.code(d.code).send(d.body);
    const events = inScope((req.params as { id?: string }).id);
    const summary = events ? summarize(foldEvents(events)) : null;
    return summary ?? reply.code(404).send(notFound());
  });

  app.get("/api/campaigns/:id/events", async (req, reply) => {
    const d = denial(deps.gate, req);
    if (d) return reply.code(d.code).send(d.body);
    const id = (req.params as { id?: string }).id;
    const events = inScope(id);
    if (!events) return reply.code(404).send(notFound());
    return { campaignId: id as string, events: deps.gate?.reader(req) === "masked" ? events.map(maskEvent) : events } satisfies CampaignEventsResponse;
  });
}
