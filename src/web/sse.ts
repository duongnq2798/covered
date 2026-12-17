import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ServerResponse } from "node:http";
import type { EventStore } from "../coordination/events.js";
import type { ApiError, StreamSnapshot } from "../shared/api.js";
import { foldEvents } from "../shared/board-reducer.js";
import type { CampaignEvent } from "../shared/events.js";
import { campaignEventsInScope, denial, notFound, type ReadGate } from "./campaigns.js";
import { RATE_LIMITED, type ConcurrencyCap } from "./rate-limit.js";
import { maskEvent } from "./redact.js";

export interface StreamDeps {
  events: EventStore;
  /** Only campaigns whose events all belong to this sandbox exist for the stream. */
  sandboxId: string;
  canApprove: (req: FastifyRequest) => boolean;
  gate?: ReadGate;
  streams?: ConcurrencyCap;
  /** Headers every stream response carries (HSTS over https: hijacked replies skip onSend hooks). */
  extraHeaders?: Record<string, string>;
  now?: () => Date;
  /** Comment lines that keep proxies from closing an idle stream. */
  heartbeatMs?: number;
  /** Catch-up read of the events table for events another connection or process wrote (ruling W16). */
  pollMs?: number;
  /** A client whose unsent output exceeds this is dropped; EventSource resumes through Last-Event-ID. Default 1 MiB. */
  maxBufferBytes?: number;
}

const MAX_POLL_FAILURES = 3;

export function sseMessage(o: { event: string; id?: number; data: unknown }): string {
  return `${o.id === undefined ? "" : `id: ${o.id}\n`}event: ${o.event}\ndata: ${JSON.stringify(o.data)}\n\n`;
}

/** EventSource sends Last-Event-ID as a header on reconnect; `?lastEventId=` serves clients that cannot set headers. */
export function parseLastEventId(header: unknown, query: unknown): number | null {
  for (const v of [header, query]) {
    if (typeof v !== "string" || !/^\d{1,15}$/.test(v)) continue;
    return Number(v);
  }
  return null;
}

export type ScopedStreamDeps = Omit<StreamDeps, "sandboxId"> & {
  path: string;
  /** The 404 body (default: the campaign's). A run says "No run with this id." */
  notFound?: () => ApiError;
  /** The campaign this id names and the one sandbox all its events must belong to; null for an unknown, malformed or out-of-scope id. */
  resolve: (id: string) => { campaignId: string; sandboxId: string } | null;
};

/** The Board's campaign stream: ids name campaigns of the server's one sandbox. */
export function registerCampaignStream(app: FastifyInstance, deps: StreamDeps): void {
  registerScopedStream(app, {
    ...deps, path: "/api/campaigns/:id/stream",
    resolve: (id) => (campaignEventsInScope(deps.events, deps.sandboxId, id) ? { campaignId: id, sandboxId: deps.sandboxId } : null),
  });
}

export function registerScopedStream(app: FastifyInstance, deps: ScopedStreamDeps): void {
  const now = deps.now ?? (() => new Date());
  const open = new Set<ServerResponse>();
  app.addHook("preClose", async () => { for (const res of open) res.end(); });

  app.get(deps.path, async (req, reply) => {
    const { id } = req.params as { id?: string };
    // Unknown, malformed and foreign-sandbox ids all answer alike, before any stream headers go out.
    const scope = typeof id === "string" ? deps.resolve(id) : null;
    if (!scope) return reply.code(404).send((deps.notFound ?? notFound)());
    const backlog = deps.events.forCampaign(scope.campaignId);
    const resumeAfter = parseLastEventId(req.headers["last-event-id"], (req.query as Record<string, unknown>).lastEventId);

    const d = denial(deps.gate, req);
    if (d) return reply.code(d.code).send(d.body);
    const release = deps.streams ? deps.streams.acquire(req.ip) : () => {};
    if (!release) return reply.code(429).send(RATE_LIMITED);
    const reader = deps.gate?.reader(req);
    const view = reader === "masked" ? maskEvent : (e: CampaignEvent) => e;
    // The gate is asked again before new events go out and on every heartbeat (spec §3.6): sign-out, idle or absolute
    // expiry, a disabled person or a changed sandbox kind ends the stream, and so does any change of view (masked or
    // full), so the client reconnects and is answered afresh. The re-check is not activity: it never extends an idle
    // session. A gate that throws fails closed.
    const viewHolds = (): boolean => {
      if (!deps.gate) return true;
      try { return deps.gate.reader(req, { touch: false }) === reader; } catch { return false; }
    };

    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
      "x-content-type-options": "nosniff",
      ...deps.extraHeaders,
    });
    res.write("retry: 2000\n\n");
    open.add(res);
    res.once("close", release);

    let sent = 0;
    const maxBuffer = deps.maxBufferBytes ?? 1024 * 1024;
    const send = (e: CampaignEvent) => {
      if (e.id <= sent || res.destroyed || res.writableEnded) return;
      sent = e.id;
      res.write(sseMessage({ event: "delta", id: e.id, data: view(e) }));
      if (res.writableLength > maxBuffer) res.destroy(); // too slow to follow: let it reconnect and resume
    };

    // Resume only from an id this campaign actually issued (a snapshot or delta id). An id ahead of the store, from another
    // campaign, or unknown gets a fresh snapshot. Known limit: an id from a rebuilt database that happens to match one of
    // this campaign's ids is trusted (closing it needs an epoch in the SSE id, which would change the client contract).
    if (resumeAfter !== null && backlog.some((e) => e.id === resumeAfter)) {
      sent = resumeAfter;
      for (const e of backlog) send(e);
    } else {
      const board = foldEvents(backlog.map(view));
      const snapshot: StreamSnapshot = { board, serverNow: now().toISOString(), canApprove: deps.canApprove(req), source: board.source };
      res.write(sseMessage({ event: "snapshot", id: board.lastEventId, data: snapshot }));
      sent = board.lastEventId;
    }

    // One catch-up path serves the listener and the poll. The listener is only a trigger: events another writer stored
    // below a just-published one must not be skipped, so everything after `sent` is read from the table, in id order.
    let failures = 0;
    const catchUp = () => {
      if (res.destroyed || res.writableEnded) return;
      try {
        const fresh = deps.events.forCampaign(scope.campaignId, sent);
        if (fresh.length > 0 && !viewHolds()) { res.end(); return; }
        for (const e of fresh) {
          if (e.sandboxId !== scope.sandboxId) { res.end(); return; } // never stream another sandbox's events
          send(e);
        }
        failures = 0;
      } catch (err) {
        if (++failures === 1) req.log.warn({ err }, "stream catch-up failed");
        if (failures >= MAX_POLL_FAILURES) res.end(); // the client reconnects and resumes
      }
    };
    // Subscribing in the same tick as the backlog read leaves no gap for this process's events.
    const unsubscribe = deps.events.subscribe(catchUp, { campaignId: scope.campaignId });
    const poll = setInterval(catchUp, deps.pollMs ?? 1000);
    const beat = setInterval(() => {
      if (res.destroyed || res.writableEnded) return;
      if (viewHolds()) res.write(": keep-alive\n\n");
      else res.end();
    }, deps.heartbeatMs ?? 15_000);
    res.on("close", () => {
      unsubscribe();
      clearInterval(poll);
      clearInterval(beat);
      open.delete(res);
    });
  });
}
