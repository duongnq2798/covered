import type { FastifyInstance } from "fastify";
import twilio from "twilio";
import { loadConfig, type Config } from "../../src/config.js";

export const TOKEN = "test-auth-token";
export const BASE = "https://h.example";

/** A config for offline "real call" tests: https base URL, signature checks on, a fake account; nothing reaches Twilio. */
export function liveTestConfig(extra: Record<string, string> = {}): Config {
  return loadConfig({
    PUBLIC_BASE_URL: BASE, TWILIO_ACCOUNT_SID: "ACtest", TWILIO_AUTH_TOKEN: TOKEN, TWILIO_PHONE_NUMBER: "+15550001111",
    TELEPHONY: "twilio", ...extra,
  });
}

/** POSTs a form exactly as Twilio would: signed with the auth token over the full public URL (query included) and params. */
export function signedPost(app: FastifyInstance, path: string, params: Record<string, string>) {
  const signature = twilio.getExpectedTwilioSignature(TOKEN, `${BASE}${path}`, params);
  return app.inject({
    method: "POST", url: path, payload: new URLSearchParams(params).toString(),
    headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": signature },
  });
}

const q = (key: string) => (key.startsWith("fu:") ? `followup=${key.slice(3)}` : `attempt=${encodeURIComponent(key)}`);

/** Plays Twilio's side of an outbound leg against the server: TwiML fetch, status callbacks, async AMD. */
export class TwilioDriver {
  constructor(private readonly app: FastifyInstance) {}
  outbound(key: string, sid: string, to: string) {
    return signedPost(this.app, `/twiml/outbound?${q(key)}`, { CallSid: sid, AccountSid: "ACtest", From: "+15550001111", To: to, CallStatus: "in-progress", Direction: "outbound-api" });
  }
  status(key: string, sid: string, status: string, extra: Record<string, string> = {}) {
    return signedPost(this.app, `/twilio/status?${q(key)}`, { CallSid: sid, AccountSid: "ACtest", CallStatus: status, ...extra });
  }
  amd(key: string, sid: string, answeredBy: string) {
    return signedPost(this.app, `/twilio/amd?${q(key)}`, { CallSid: sid, AccountSid: "ACtest", AnsweredBy: answeredBy });
  }
}
