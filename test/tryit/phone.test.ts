import { getExampleNumber, type CountryCode } from "libphonenumber-js/max";
import examples from "libphonenumber-js/examples.mobile.json" with { type: "json" };
import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config.js";
import { checkPhone, codeMatches, phoneHash, phoneModeOn, refusedNumbers } from "../../src/tryit/phone.js";

const ex = (c: CountryCode) => getExampleNumber(c, examples)!;
const US = ["US", "CA"] as const;

describe("checkPhone", () => {
  it("normalises a US number typed with spaces, brackets and dashes to E.164", () => {
    const n = ex("US");
    const typed = n.formatNational(); // e.g. "(201) 555-0123"
    expect(checkPhone({ number: typed, country: "US", allowed: US, refused: [] })).toEqual({ ok: true, e164: n.number });
  });
  it("accepts a Canadian number when CA is allowed", () => {
    expect(checkPhone({ number: ex("CA").number, country: "CA", allowed: US, refused: [] })).toEqual({ ok: true, e164: ex("CA").number });
  });
  it("refuses a +1 Caribbean number (shares +1 with the US) as country", () => {
    expect(checkPhone({ number: ex("JM").number, country: "US", allowed: US, refused: [] })).toEqual({ ok: false, reason: "country" });
  });
  it("refuses a country not on the list, and an unknown country code", () => {
    expect(checkPhone({ number: ex("GB").number, country: "GB", allowed: US, refused: [] })).toEqual({ ok: false, reason: "country" });
    expect(checkPhone({ number: "123", country: "ZZ", allowed: US, refused: [] })).toEqual({ ok: false, reason: "country" });
  });
  it("refuses toll-free and premium-rate numbers as bad_number", () => {
    expect(checkPhone({ number: "+18002345678", country: "US", allowed: US, refused: [] })).toEqual({ ok: false, reason: "bad_number" });
    expect(checkPhone({ number: "+19002345678", country: "US", allowed: US, refused: [] })).toEqual({ ok: false, reason: "bad_number" });
  });
  it("refuses numbers the library knows are valid but toll-free or premium-rate (proves the type filter)", () => {
    // Found with the library: isValid() is true and getType() is TOLL_FREE / PREMIUM_RATE, so only the type check refuses them.
    expect(checkPhone({ number: "+18002000000", country: "US", allowed: US, refused: [] })).toEqual({ ok: false, reason: "bad_number" });
    expect(checkPhone({ number: "+19002000000", country: "US", allowed: US, refused: [] })).toEqual({ ok: false, reason: "bad_number" });
  });
  it("refuses garbage, an over-long string, and a refused number", () => {
    expect(checkPhone({ number: "call me", country: "US", allowed: US, refused: [] })).toEqual({ ok: false, reason: "bad_number" });
    expect(checkPhone({ number: "1".repeat(40), country: "US", allowed: US, refused: [] })).toEqual({ ok: false, reason: "bad_number" });
    expect(checkPhone({ number: ex("US").number, country: "US", allowed: US, refused: [ex("US").number] })).toEqual({ ok: false, reason: "bad_number" });
  });
});

describe("phoneHash, codeMatches, phoneModeOn, refusedNumbers", () => {
  it("phoneHash is stable per secret and never contains the digits", () => {
    const h = phoneHash("s".repeat(32), "+12015550123");
    expect(h).toBe(phoneHash("s".repeat(32), "+12015550123"));
    expect(h).not.toBe(phoneHash("t".repeat(32), "+12015550123"));
    expect(h).not.toContain("2015550123");
  });
  it("codeMatches compares exactly, including length", () => {
    expect(codeMatches("abcdefghijkl", "abcdefghijkl")).toBe(true);
    expect(codeMatches("abcdefghijk", "abcdefghijkl")).toBe(false);
    expect(codeMatches("", "abcdefghijkl")).toBe(false);
  });
  it("phone mode is on only with twilio telephony and a code", () => {
    expect(phoneModeOn(loadConfig({ TELEPHONY: "fake", TRY_PHONE_ACCESS_CODE: "abcdefghijkl" }))).toBe(false);
    expect(phoneModeOn(loadConfig({ TELEPHONY: "twilio" }))).toBe(false);
    expect(phoneModeOn(loadConfig({ TELEPHONY: "twilio", TRY_PHONE_ACCESS_CODE: "abcdefghijkl" }))).toBe(true);
  });
  it("refusedNumbers lists the agency number and every DEMO_* phone that is set", () => {
    const c = loadConfig({ TWILIO_PHONE_NUMBER: "+15550001111", DEMO_CALLER_PHONE: "+15550002222", DEMO_PHONE_MINH: "+15550003333" });
    expect(refusedNumbers(c).sort()).toEqual(["+15550001111", "+15550002222", "+15550003333"]);
  });
});
