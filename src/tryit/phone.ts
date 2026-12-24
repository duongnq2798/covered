import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { getCountryCallingCode, isSupportedCountry, parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js/max";
import type { Config } from "../config.js";

export type PhoneCheck = { ok: true; e164: string } | { ok: false; reason: "bad_number" | "country" };

/** Types a judge's own phone can be (spec §3.1): never premium-rate, shared-cost, toll-free, VoIP or personal numbers. */
const CALLABLE = new Set(["MOBILE", "FIXED_LINE", "FIXED_LINE_OR_MOBILE"]);

/** Parses what the judge typed for the chosen country; E.164 only for an allowed region and a callable type. */
export function checkPhone(i: { number: string; country: string; allowed: readonly string[]; refused: readonly string[] }): PhoneCheck {
  const country = i.country.trim().toUpperCase();
  if (!isSupportedCountry(country) || !i.allowed.includes(country)) return { ok: false, reason: "country" };
  if (i.number.length > 32) return { ok: false, reason: "bad_number" };
  const p = parsePhoneNumberFromString(i.number, country as CountryCode);
  if (!p || !p.isValid()) return { ok: false, reason: "bad_number" };
  if (!p.country || !i.allowed.includes(p.country)) return { ok: false, reason: "country" };
  if (!CALLABLE.has(p.getType() ?? "")) return { ok: false, reason: "bad_number" };
  if (i.refused.includes(p.number)) return { ok: false, reason: "bad_number" };
  return { ok: true, e164: p.number };
}

/** The only form of the number kept past the run (the per-number limit): an HMAC, never reversible without the secret. */
export const phoneHash = (secret: string, e164: string): string => createHmac("sha256", secret).update(`phone:${e164}`).digest("base64url");

export const phoneModeOn = (c: Config): boolean => c.telephony === "twilio" && Boolean(c.TRY_PHONE_ACCESS_CODE);

/**
 * The countries "Call my phone" offers: TRY_PHONE_COUNTRIES without the +1 ones. Twilio refuses this account's calls to +1
 * numbers (error 21216: it was registered outside the US), so a judge there calls Covered instead (call-in, 2026-12-18).
 */
export function callMeCountries(c: Config): string[] {
  if (!phoneModeOn(c)) return [];
  return c.TRY_PHONE_COUNTRIES.filter((code) => isSupportedCountry(code) && getCountryCallingCode(code as CountryCode) !== "1");
}

/** Constant time over equal-length digests, so neither the code nor its length leaks through timing. */
export function codeMatches(given: string, expected: string): boolean {
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return given.length > 0 && timingSafeEqual(a, b);
}

/** The codes a judge may give: the access code and, when set, the short one for a phone keypad. */
export const accessCodes = (c: Config): string[] => [c.TRY_PHONE_ACCESS_CODE, c.TRY_PHONE_KEYPAD_CODE].filter((x): x is string => Boolean(x));

/** Whether any code matches; every one is compared, so the time taken does not tell which. */
export const anyCode = (codes: readonly string[], matches: (code: string) => boolean): boolean => codes.map(matches).includes(true);

/** Numbers a judge may never give: the agency's own line and the owner's demo phones. */
export function refusedNumbers(c: Config): string[] {
  return [c.TWILIO_PHONE_NUMBER, c.DEMO_CALLER_PHONE, c.DEMO_PHONE_MINH, c.DEMO_PHONE_ROSA, c.DEMO_PHONE_GRACE, c.DEMO_PHONE_DANA, c.DEMO_PHONE_SOFIA]
    .filter((n): n is string => typeof n === "string" && n.length > 0);
}
