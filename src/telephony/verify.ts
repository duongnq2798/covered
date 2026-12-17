import type { FastifyRequest } from "fastify";
import type { Config } from "../config.js";
import { isValidTwilioRequest } from "./signature.js";

/** X-Twilio-Signature over the public URL Twilio called (query string included) and the posted form. */
export function twilioRequestOk(config: Config, req: FastifyRequest): boolean {
  if (!config.VALIDATE_TWILIO_SIGNATURE) return true;
  const sig = req.headers["x-twilio-signature"];
  return isValidTwilioRequest(config.TWILIO_AUTH_TOKEN, typeof sig === "string" ? sig : undefined, `${config.baseUrl}${req.url}`, (req.body ?? {}) as Record<string, string>);
}
