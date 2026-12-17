import type { FastifyInstance } from "fastify";
import { ConcurrencyCap, RATE_LIMITED, TokenBuckets } from "./rate-limit.js";

export interface ProtectionLimits { postsPerMinute: number; approvalsPerMinute: number; streamsPerIp: number; streamsTotal: number }
export const DEFAULT_LIMITS: ProtectionLimits = { postsPerMinute: 30, approvalsPerMinute: 6, streamsPerIp: 4, streamsTotal: 64 };

/** Spec §2.7: per-IP budget on every /api POST, HSTS on every response over https. Returns the caps the routes apply. */
export function registerProtection(app: FastifyInstance, o: { baseUrl: string; limits?: Partial<ProtectionLimits> }) {
  const l = { ...DEFAULT_LIMITS, ...o.limits };
  const posts = new TokenBuckets({ capacity: l.postsPerMinute, refillPerSec: l.postsPerMinute / 60 });
  const approvals = new TokenBuckets({ capacity: l.approvalsPerMinute, refillPerSec: l.approvalsPerMinute / 60 });
  const streams = new ConcurrencyCap({ perKey: l.streamsPerIp, total: l.streamsTotal });
  app.addHook("onRequest", async (req, reply) => {
    if (req.method === "POST" && req.url.startsWith("/api/") && !posts.take(req.ip)) return reply.code(429).send(RATE_LIMITED);
  });
  const hsts = o.baseUrl.startsWith("https://");
  if (hsts) {
    app.addHook("onSend", async (_req, reply, payload) => {
      reply.header("strict-transport-security", "max-age=31536000; includeSubDomains");
      return payload;
    });
  }
  return { streams, approvals, hsts };
}
