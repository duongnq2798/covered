import type { FastifyRequest } from "fastify";
import type { CampaignEvent } from "../shared/events.js";

/** Seven or more digits, with the separators people say or type: masked to "***" + the last two digits. */
const PHONE = /\+?\d[\d\s().-]{5,}\d/g;

export function maskPhonesInText(s: string): string {
  return s.replace(PHONE, (m) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(m)) return m; // a date, not a number someone dials
    const digits = m.replace(/\D/g, "");
    return digits.length < 7 ? m : `***${digits.slice(-2)}`;
  });
}

/** Keys that hold identifiers or times: never free text, so never masked (their digits are not phone numbers). */
const KEEP_KEY = /^(type|id|at)$|(Id|At|Until)$/;
const ISO_TIME = /^d{4}-d{2}-d{2}T[d:.]+(?:Z|[+-]d{2}:d{2})?$/;

function maskValue(v: unknown): unknown {
  if (typeof v === "string") return ISO_TIME.test(v) ? v : maskPhonesInText(v);
  if (Array.isArray(v)) return v.map(maskValue);
  if (v !== null && typeof v === "object") {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, KEEP_KEY.test(k) ? x : maskValue(x)]));
  }
  return v;
}

/**
 * The demo view of an event (spec §2.7): names stay, phone numbers are masked. Structural, not a field list: every string
 * in the event is masked except identifiers and times, so a free-text field added later is masked by default.
 */
export function maskEvent(e: CampaignEvent): CampaignEvent {
  return maskValue(e) as CampaignEvent;
}

/**
 * Request-log serializers for a route whose URL is a secret (an invite token): the log line names the route, never the URL.
 * Fastify logs `req.url`, so a route that carries a token in its path must set these (src/web/auth-routes.ts, src/web/static.ts).
 */
export const redactedUrlSerializers = (label: string) => ({
  req: (req: FastifyRequest) => ({ method: req.method, url: label, host: req.host, remoteAddress: req.ip }),
});
