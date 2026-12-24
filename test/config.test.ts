import { describe, expect, it } from "vitest";
import { configWarnings, DEV_SESSION_SECRET, liveConfigProblems, loadConfig } from "../src/config.js";

/** A test-only SESSION_SECRET (no real secret), so the other warnings can be asserted exactly (and production can load). */
const S = { SESSION_SECRET: "test-session-secret-".padEnd(40, "x") };

describe("loadConfig", () => {
  it("derives the wss relay URL from PUBLIC_BASE_URL", () => {
    const c = loadConfig({ PUBLIC_BASE_URL: "https://abc.ngrok-free.app/" });
    expect(c.wsUrl).toBe("wss://abc.ngrok-free.app/relay");
  });

  it("applies safe defaults", () => {
    const c = loadConfig({});
    expect(c.PORT).toBe(8080);
    expect(c.LLM_MODEL).toBe("claude-opus-5-5");
    expect(c.LLM_EFFORT).toBe("low");
    expect(c.VALIDATE_TWILIO_SIGNATURE).toBe(true);
    expect(c.AGENCY_TZ).toBe("America/New_York");
  });

  it("parses boolean flags", () => {
    const c = loadConfig({ VALIDATE_TWILIO_SIGNATURE: "false", LLM_FALLBACKS: "true" });
    expect(c.VALIDATE_TWILIO_SIGNATURE).toBe(false);
    expect(c.LLM_FALLBACKS).toBe(true);
  });

  it("rejects an invalid effort level", () => {
    expect(() => loadConfig({ LLM_EFFORT: "turbo" })).toThrow();
  });

  it("accepts an E.164 phone for each demo person and rejects anything else, naming the setting", () => {
    for (const key of ["DEMO_PHONE_MINH", "DEMO_PHONE_ROSA", "DEMO_PHONE_GRACE", "DEMO_PHONE_DANA", "DEMO_PHONE_SOFIA"] as const) {
      expect(loadConfig({ [key]: "+84900000002" })[key]).toBe("+84900000002");
      expect(loadConfig({})[key]).toBeUndefined();
      expect(() => loadConfig({ [key]: "0900 000 002" })).toThrow(new RegExp(`${key} must be E\\.164`));
    }
  });

  it("accepts an E.164 DEMO_CALLER_PHONE and rejects anything else", () => {
    expect(loadConfig({ DEMO_CALLER_PHONE: "+15550100" }).DEMO_CALLER_PHONE).toBe("+15550100");
    expect(loadConfig({ DEMO_CALLER_PHONE: "+84900000000" }).DEMO_CALLER_PHONE).toBe("+84900000000");
    expect(loadConfig({}).DEMO_CALLER_PHONE).toBeUndefined();
    for (const bad of ["84900000000", "+0900000000", "+1 555 0100", "+12345", "+1234567890123456", "client:demo"]) {
      expect(() => loadConfig({ DEMO_CALLER_PHONE: bad })).toThrow();
    }
  });

  it("validates AGENCY_TZ as an IANA time zone and fails fast with a clear message", () => {
    expect(loadConfig({ AGENCY_TZ: "Asia/Ho_Chi_Minh" }).AGENCY_TZ).toBe("Asia/Ho_Chi_Minh");
    expect(loadConfig({ AGENCY_TZ: "UTC" }).AGENCY_TZ).toBe("UTC");
    for (const bad of ["Mars/Olympus_Mons", "New York", "EST5EDT!"]) {
      expect(() => loadConfig({ AGENCY_TZ: bad }), bad).toThrow(/AGENCY_TZ must be an IANA time zone/);
    }
  });

  it("warns when signature validation is on but TWILIO_AUTH_TOKEN is empty, without echoing secrets", () => {
    expect(configWarnings(loadConfig({ ...S }))).toEqual([expect.stringMatching(/TWILIO_AUTH_TOKEN is empty/)]);
    expect(configWarnings(loadConfig({ ...S, TWILIO_AUTH_TOKEN: "test_token_value" }))).toEqual([]);
    expect(configWarnings(loadConfig({ ...S, VALIDATE_TWILIO_SIGNATURE: "false" }))).toEqual([]);
    const all = configWarnings(loadConfig({ ANTHROPIC_API_KEY: "test-key-value" })).join(" ");
    expect(all).not.toContain("test-key-value");
  });
});

describe("production origin warning", () => {
  it("warns in production while PUBLIC_BASE_URL is still the local default, because the Origin check would fall back to Host", () => {
    const warnings = configWarnings(loadConfig({ ...S, NODE_ENV: "production", TWILIO_AUTH_TOKEN: "test_token_value" }));
    expect(warnings).toEqual([expect.stringMatching(/PUBLIC_BASE_URL.*Origin.*Host/)]);
    expect(warnings.join(" ")).not.toContain("test_token_value");
    expect(configWarnings(loadConfig({ ...S, NODE_ENV: "production", TWILIO_AUTH_TOKEN: "t", PUBLIC_BASE_URL: "https://covered.example" }))).toEqual([]);
    expect(configWarnings(loadConfig({ ...S, NODE_ENV: "development", TWILIO_AUTH_TOKEN: "t" }))).toEqual([]);
    expect(configWarnings(loadConfig({ ...S, TWILIO_AUTH_TOKEN: "t" }))).toEqual([]);
  });
});

describe("persona model", () => {
  it("PERSONA_MODEL is optional and the persona default is a lightweight model, not LLM_MODEL", async () => {
    const { DEFAULT_PERSONA_MODEL } = await import("../src/config.js");
    expect(loadConfig({}).PERSONA_MODEL).toBeUndefined();
    expect(loadConfig({ PERSONA_MODEL: "claude-test-persona" }).PERSONA_MODEL).toBe("claude-test-persona");
    expect(DEFAULT_PERSONA_MODEL).toBe("claude-haiku-5-5");
  });
});

describe("Plan 2b settings", () => {
  it("defaults to fake telephony, even with a Twilio account (real calls are an explicit opt-in), and keeps LLM_MODEL", () => {
    expect(loadConfig({}).telephony).toBe("fake");
    // The deployed inbound line already has a SID: a deploy must never start paid outbound calls on its own.
    expect(loadConfig({ TWILIO_ACCOUNT_SID: "ACx" }).telephony).toBe("fake");
    expect(loadConfig({ TWILIO_ACCOUNT_SID: "ACx", TELEPHONY: "twilio" }).telephony).toBe("twilio");
    expect(loadConfig({ TWILIO_ACCOUNT_SID: "ACx", TELEPHONY: "fake" }).telephony).toBe("fake");
    expect(loadConfig({}).LLM_MODEL).toBe("claude-opus-5-5");
    expect(loadConfig({}).voiceModel).toBe("claude-opus-5-5");
    expect(loadConfig({ VOICE_MODEL: "claude-haiku-5-5" }).voiceModel).toBe("claude-haiku-5-5");
  });
  it("carries dated price defaults and spend limits", () => {
    const c = loadConfig({});
    expect([c.TWILIO_PRICE_PER_MIN_USD, c.TWILIO_AMD_PRICE_USD, c.LLM_PRICE_IN_PER_MTOK, c.LLM_PRICE_OUT_PER_MTOK]).toEqual([0.084, 0.0075, 4, 20]);
    expect([c.MAX_LIVE_LEGS, c.DAILY_SPEND_CEILING_USD, c.CAMPAIGN_SPEND_CAP_USD]).toEqual([6, 5, 1]);
  });
  it("names what is missing for real calls, without echoing secret values", () => {
    const problems = liveConfigProblems(loadConfig({ TWILIO_ACCOUNT_SID: "ACx", TWILIO_AUTH_TOKEN: "secret-token-value" }));
    expect(problems.join(" ")).toMatch(/PUBLIC_BASE_URL must be https/);
    expect(problems.join(" ")).toMatch(/TWILIO_PHONE_NUMBER/);
    expect(problems.join(" ")).not.toContain("secret-token-value");
    expect(liveConfigProblems(loadConfig({ TWILIO_ACCOUNT_SID: "ACx", TWILIO_AUTH_TOKEN: "t", TWILIO_PHONE_NUMBER: "+15550001111", PUBLIC_BASE_URL: "https://covered.example" }))).toEqual([]);
  });
});

describe("SESSION_SECRET", () => {
  it("uses the dev secret locally and warns, never in production", () => {
    const dev = loadConfig({});
    expect(dev.sessionSecret).toBe(DEV_SESSION_SECRET);
    expect(configWarnings(dev).join(" ")).toMatch(/SESSION_SECRET/);
    expect(() => loadConfig({ NODE_ENV: "production", PUBLIC_BASE_URL: "https://covered.example" })).toThrow(/SESSION_SECRET/);
    expect(() => loadConfig({ NODE_ENV: "production", PUBLIC_BASE_URL: "https://covered.example", SESSION_SECRET: DEV_SESSION_SECRET })).toThrow(/SESSION_SECRET/);
    expect(() => loadConfig({ SESSION_SECRET: "short" })).toThrow();
    expect(loadConfig({ SESSION_SECRET: "k".repeat(32) }).sessionSecret).toBe("k".repeat(32));
  });
});

describe("TRY_PHONE_* settings", () => {
  it("defaults: code unset, US and CA, limits 5 / 2 / 10", () => {
    const c = loadConfig({});
    expect(c.TRY_PHONE_ACCESS_CODE).toBeUndefined();
    expect(c.TRY_PHONE_COUNTRIES).toEqual(["US", "CA"]);
    expect([c.TRY_PHONE_CODE_TRIES_PER_IP_PER_DAY, c.TRY_PHONE_CALLS_PER_NUMBER_PER_DAY, c.TRY_PHONE_CALLS_PER_DAY]).toEqual([5, 2, 10]);
  });
  it("countries are trimmed and upper-cased; an unknown code refuses to start and names the setting", () => {
    expect(loadConfig({ TRY_PHONE_COUNTRIES: " us, ca ,vn" }).TRY_PHONE_COUNTRIES).toEqual(["US", "CA", "VN"]);
    expect(() => loadConfig({ TRY_PHONE_COUNTRIES: "US,XX" })).toThrow(/TRY_PHONE_COUNTRIES/);
  });
  it("a code shorter than 12 characters is refused, and the error never echoes it", () => {
    let message = "";
    try { loadConfig({ TRY_PHONE_ACCESS_CODE: "shortcode1" }); } catch (e) { message = String(e); }
    expect(message).toMatch(/TRY_PHONE_ACCESS_CODE/);
    expect(message).not.toContain("shortcode1");
  });
  it("the keypad code is 8 to 12 digits, nothing else, and the error never echoes it", () => {
    expect(loadConfig({}).TRY_PHONE_KEYPAD_CODE).toBeUndefined();
    expect(loadConfig({ TRY_PHONE_KEYPAD_CODE: "48210937" }).TRY_PHONE_KEYPAD_CODE).toBe("48210937");
    for (const bad of ["4821093", "4821-0937", "48210937abc"]) {
      let message = "";
      try { loadConfig({ TRY_PHONE_KEYPAD_CODE: bad }); } catch (e) { message = String(e); }
      expect(message).toMatch(/TRY_PHONE_KEYPAD_CODE/);
      expect(message).not.toContain(bad);
    }
  });
});
