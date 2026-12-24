import { isSupportedCountry } from "libphonenumber-js/max";
import { z } from "zod";

const bool = (def: "true" | "false") =>
  z.enum(["true", "false"]).default(def).transform((v) => v === "true");

/** Personas are role-play filler: a lightweight model (voice guidance), never LLM_MODEL. */
export const DEFAULT_PERSONA_MODEL = "claude-haiku-5-5";

/** True when Intl accepts the zone (every agency time computation goes through it). */
/** An optional E.164 phone; the error names the setting, never the value. */
const demoPhone = (name: string) => z.string().regex(/^\+[1-9]\d{6,14}$/, `${name} must be E.164, e.g. +15550100`).optional();

function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** The local-development base URL: while PUBLIC_BASE_URL is still this, no public origin is known. */
export const DEFAULT_BASE_URL = "http://localhost:8080";

/** Local development only: a fixed secret so the CLI and the server agree without setup. Production refuses it. */
export const DEV_SESSION_SECRET = "covered-dev-session-secret-not-for-production";

const Env = z.object({
  NODE_ENV: z.string().optional(),
  PORT: z.coerce.number().int().positive().default(8080),
  PUBLIC_BASE_URL: z.url().default(DEFAULT_BASE_URL),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  DB_PATH: z.string().default("./data/covered.db"),
  TWILIO_ACCOUNT_SID: z.string().default(""),
  TWILIO_AUTH_TOKEN: z.string().default(""),
  TWILIO_PHONE_NUMBER: z.string().default(""),
  VALIDATE_TWILIO_SIGNATURE: bool("true"),
  ANTHROPIC_API_KEY: z.string().optional(),
  LLM_MODEL: z.string().default("claude-opus-5-5"),
  LLM_EFFORT: z.enum(["low", "medium", "high"]).default("low"),
  LLM_FALLBACKS: bool("false"),
  /** Model that speaks AI-played caregivers in `sim:campaign --llm`; unset means DEFAULT_PERSONA_MODEL. */
  PERSONA_MODEL: z.string().optional(),
  AGENCY_NAME: z.string().default("Northfield Home Care"),
  AGENCY_TZ: z.string().default("America/New_York").refine(isTimeZone, {
    error: (iss) => `AGENCY_TZ must be an IANA time zone such as America/New_York; "${String(iss.input)}" is not one this runtime knows`,
  }),
  DEMO_SANDBOX_ID: z.string().default("demo"),
  /** The demo caller Lan's saved language; vi-VN makes her calls (call-out and callback) Vietnamese. Unset means en-US. */
  DEMO_CALLER_LANGUAGE: z.enum(["en-US", "vi-VN"]).optional(),
  DEMO_CALLER_PHONE: z.string().regex(/^\+[1-9]\d{6,14}$/, "DEMO_CALLER_PHONE must be E.164, e.g. +15550100").optional(),
  // The owner's own phones on the other demo people, for a live run (db/demo-phones.ts). Unset: the fictional number.
  DEMO_PHONE_MINH: demoPhone("DEMO_PHONE_MINH"),
  DEMO_PHONE_ROSA: demoPhone("DEMO_PHONE_ROSA"),
  DEMO_PHONE_GRACE: demoPhone("DEMO_PHONE_GRACE"),
  DEMO_PHONE_DANA: demoPhone("DEMO_PHONE_DANA"),
  DEMO_PHONE_SOFIA: demoPhone("DEMO_PHONE_SOFIA"),
  TTS_PROVIDER: z.enum(["ElevenLabs", "Google", "Amazon"]).default("ElevenLabs"),
  TTS_VOICE: z.string().optional(),
  /** Google voice for Vietnamese calls (a person whose saved language is vi-*); unset means vi-VN-Chirp3-HD-Kore. */
  TTS_VOICE_VI: z.string().regex(/^vi-VN-/, "TTS_VOICE_VI must be a Google vi-VN voice, e.g. vi-VN-Chirp3-HD-Kore").optional(),
  /**
   * twilio: real outbound calls through TwilioDialer; fake: FakeDialer + AI-played caregivers. Default fake, even with
   * TWILIO_ACCOUNT_SID set (the inbound line needs it): paid outbound calls are an explicit opt-in, never a side effect of a deploy.
   */
  TELEPHONY: z.enum(["twilio", "fake"]).optional(),
  /** Model for live voice turns (spec §2.9); unset means LLM_MODEL. Changing it is the owner's call. */
  VOICE_MODEL: z.string().min(1).optional(),
  MAX_LIVE_LEGS: z.coerce.number().int().min(1).max(50).default(6),
  DAILY_SPEND_CEILING_USD: z.coerce.number().min(0).default(5),
  CAMPAIGN_SPEND_CAP_USD: z.coerce.number().min(0).default(1),
  // Try it (spec 2026-12-12 §5): limits on the public, no-login runs. Defaults are the spec's.
  TRY_RUNS_PER_IP_PER_DAY: z.coerce.number().int().min(0).default(3),
  TRY_RUNS_AT_ONCE: z.coerce.number().int().min(0).default(5),
  TRY_RUN_MAX_MINUTES: z.coerce.number().min(1).default(5),
  TRY_MESSAGE_MAX_CHARS: z.coerce.number().int().min(1).default(300),
  TRY_MESSAGES_PER_RUN: z.coerce.number().int().min(1).default(20),
  TRY_RUN_LLM_CAP_USD: z.coerce.number().min(0).default(0.75),
  // Try it phone mode (spec 2026-12-13 §5, §6): off unless TELEPHONY=twilio and the code is set.
  TRY_PHONE_ACCESS_CODE: z.string().min(12, "TRY_PHONE_ACCESS_CODE must be at least 12 characters").optional(),
  // A second code of digits only, short enough to press on a phone. Beside the access code, never instead of it.
  TRY_PHONE_KEYPAD_CODE: z.string().regex(/^\d{8,12}$/, "TRY_PHONE_KEYPAD_CODE must be 8 to 12 digits").optional(),
  TRY_PHONE_COUNTRIES: z.string().default("US,CA")
    .transform((s) => s.split(",").map((x) => x.trim().toUpperCase()).filter(Boolean))
    .refine((list) => list.length > 0 && list.every((c) => isSupportedCountry(c)), { message: "TRY_PHONE_COUNTRIES must be ISO 3166 region codes, e.g. US,CA" }),
  TRY_PHONE_CODE_TRIES_PER_IP_PER_DAY: z.coerce.number().int().min(0).default(5),
  TRY_PHONE_CALLS_PER_NUMBER_PER_DAY: z.coerce.number().int().min(0).default(2),
  TRY_PHONE_CALLS_PER_DAY: z.coerce.number().int().min(0).default(10),
  // Prices (spec ruling 13), read 2026-12-10. Twilio, https://www.twilio.com/en-us/voice/pricing/us: outbound $0.0140/min
  // + ConversationRelay $0.07/min = $0.084/min ; inbound $0.0085 + $0.07 = $0.0785/min, used for a judge who calls in;
  // AMD $0.0075 per call. Anthropic, https://platform.claude.com/docs/en/about-claude/pricing: Opus 5.5 $4 in / $20 out per MTok.
  TWILIO_PRICE_PER_MIN_USD: z.coerce.number().min(0).default(0.084),
  TWILIO_INBOUND_PRICE_PER_MIN_USD: z.coerce.number().min(0).default(0.0785),
  TWILIO_AMD_PRICE_USD: z.coerce.number().min(0).default(0.0075),
  LLM_PRICE_IN_PER_MTOK: z.coerce.number().min(0).default(4),
  LLM_PRICE_OUT_PER_MTOK: z.coerce.number().min(0).default(20),
  /** Signs staff sessions and invite links (stored only as HMACs under it). Required in production. */
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 characters").optional(),
});

export type Config = z.infer<typeof Env> & { wsUrl: string; baseUrl: string; telephony: "twilio" | "fake"; voiceModel: string; sessionSecret: string };

/**
 * Non-fatal configuration problems to log at startup. A missing TWILIO_AUTH_TOKEN with validation on is a warning,
 * not a failure, because the simulator and scripts load the same config without Twilio credentials; the server
 * still rejects every Twilio request in that state (fail closed). Messages never include secret values.
 */
export function configWarnings(config: Config): string[] {
  const out: string[] = [];
  if (config.VALIDATE_TWILIO_SIGNATURE && !config.TWILIO_AUTH_TOKEN) {
    out.push("VALIDATE_TWILIO_SIGNATURE is on but TWILIO_AUTH_TOKEN is empty: every Twilio webhook and relay connection will be rejected with 403. Set TWILIO_AUTH_TOKEN in .env.");
  }
  if (config.NODE_ENV === "production" && config.baseUrl === DEFAULT_BASE_URL) {
    out.push("NODE_ENV is production but PUBLIC_BASE_URL is still the local default: the approve route's Origin check has no public origin and falls back to the Host header only. Set PUBLIC_BASE_URL to the public https address.");
  }
  if (!config.SESSION_SECRET) {
    out.push("SESSION_SECRET is not set: staff sign-in uses a fixed development secret. Set SESSION_SECRET before anyone real signs in.");
  }
  return out;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const cleaned = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v !== ""));
  const parsed = Env.parse(cleaned);
  const baseUrl = parsed.PUBLIC_BASE_URL.replace(/\/+$/, "");
  const wsUrl = baseUrl.replace(/^http/, "ws") + "/relay";
  if (parsed.NODE_ENV === "production" && (!parsed.SESSION_SECRET || parsed.SESSION_SECRET === DEV_SESSION_SECRET)) {
    throw new Error("SESSION_SECRET is required in production: set a random value of at least 32 characters (for example `openssl rand -base64 48`).");
  }
  return {
    ...parsed, baseUrl, wsUrl,
    telephony: parsed.TELEPHONY ?? "fake",
    voiceModel: parsed.VOICE_MODEL ?? parsed.LLM_MODEL,
    sessionSecret: parsed.SESSION_SECRET ?? DEV_SESSION_SECRET,
  };
}

/** What stops real calls from working; empty when TELEPHONY=twilio can start. Names settings, never their values. */
export function liveConfigProblems(config: Config): string[] {
  const out: string[] = [];
  if (!config.baseUrl.startsWith("https://")) out.push("PUBLIC_BASE_URL must be https for real calls: Twilio fetches TwiML and opens the relay WebSocket (wss) from it.");
  if (!config.TWILIO_ACCOUNT_SID) out.push("TWILIO_ACCOUNT_SID is empty.");
  if (!config.TWILIO_AUTH_TOKEN) out.push("TWILIO_AUTH_TOKEN is empty: every Twilio webhook would be rejected.");
  if (!/^\+[1-9]\d{6,14}$/.test(config.TWILIO_PHONE_NUMBER)) out.push("TWILIO_PHONE_NUMBER must be the Twilio number in E.164, e.g. +15550001111.");
  if (!config.VALIDATE_TWILIO_SIGNATURE) out.push("VALIDATE_TWILIO_SIGNATURE must stay true for real calls.");
  return out;
}
