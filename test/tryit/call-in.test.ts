import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../../src/config.js";
import { callInCodeMatches, callInNumber, codePromptTwiml, keypadForm, receiptLine, spokenForm, sayAndHangUpTwiml } from "../../src/tryit/call-in.js";
import { voiceFor } from "../../src/relay/voices.js";

const VOICE = voiceFor("callout", loadConfig({}));

describe("the access code, by keypad or by voice", () => {
  it("the keypad form of a code is its digits, with each letter on its phone key; anything else is dropped", () => {
    expect(keypadForm("4821-0937-5566")).toBe("482109375566");
    expect(keypadForm("Covered-2026")).toBe("2683733" + "2026");
    expect(keypadForm("pqrs tuv wxyz")).toBe("77778889999");
  });

  it("the spoken form is lowercase letters and digits, with spoken digits as digits", () => {
    expect(spokenForm("Four eight two, one-oh nine.")).toBe("482109");
    expect(spokenForm("4 8 2 1 0 9")).toBe("482109");
    expect(spokenForm("Covered 2026")).toBe("covered2026");
  });

  it("keys pressed match the keypad form of the code; never a prefix, never empty", () => {
    const code = "Covered-2026";
    expect(callInCodeMatches({ digits: "26837332026" }, code)).toBe(true);
    expect(callInCodeMatches({ digits: "2683733202" }, code)).toBe(false);
    expect(callInCodeMatches({ digits: "" }, code)).toBe(false);
    expect(callInCodeMatches({}, code)).toBe(false);
  });

  it("a spoken code matches its spoken form, or its keypad form when the caller reads the digits", () => {
    expect(callInCodeMatches({ speech: "four eight two one zero nine three seven five five six six." }, "4821-0937-5566")).toBe(true);
    expect(callInCodeMatches({ speech: "Covered 2026." }, "Covered-2026")).toBe(true);
    expect(callInCodeMatches({ speech: "covered 2025" }, "Covered-2026")).toBe(false);
    expect(callInCodeMatches({ speech: "   " }, "Covered-2026")).toBe(false);
  });
});

describe("the receipt code, said on the call", () => {
  it("comes in two groups of three, twice, so it can be written down", () => {
    expect(receiptLine("191831")).toBe("Your receipt is on the Covered site, under Try it. It has a six-digit code: 1, 9, 1, then 8, 3, 1. Once more: 1, 9, 1, then 8, 3, 1. Goodbye.");
  });
});

describe("the call-in TwiML", () => {
  it("asks for the code by keypad or voice, says Covered is an AI first, and posts back to the code route", () => {
    const xml = codePromptTwiml({ actionUrl: "https://h.example/twiml/try/code?n=1", voice: VOICE, retry: false });
    expect(xml).toContain('<Gather input="dtmf speech"');
    expect(xml).toContain('action="https://h.example/twiml/try/code?n=1"');
    expect(xml).toContain('finishOnKey="#"');
    expect(xml).toContain('actionOnEmptyResult="true"');
    const said = /<Say[^>]*>([^<]+)<\/Say>/.exec(xml)![1]!;
    expect(said.split(". ")[0]).toMatch(/Covered.*AI/);
    expect(said).toMatch(/keypad/);
    expect(said).toMatch(/pound/);
  });

  it("a retry starts by saying the code was not right", () => {
    const xml = codePromptTwiml({ actionUrl: "https://h.example/twiml/try/code?n=2", voice: VOICE, retry: true });
    expect(/<Say[^>]*>([^<]+)<\/Say>/.exec(xml)![1]).toMatch(/^That code isn&apos;t right\./);
  });

  it("a refusal is said once, then the call hangs up", () => {
    const xml = sayAndHangUpTwiml("Goodbye & thanks.", VOICE);
    expect(xml).toMatch(/<Say[^>]*>Goodbye &amp; thanks\.<\/Say><Hangup\/><\/Response>$/);
  });
});

describe("callInNumber", () => {
  it("is the agency's Twilio number, written for people, only when call-in is on", () => {
    const on = loadConfig({ TELEPHONY: "twilio", TRY_PHONE_ACCESS_CODE: "abcdefghijkl", TWILIO_PHONE_NUMBER: "+12015550123" });
    expect(callInNumber(on)).toEqual({ number: "+12015550123", display: "+1 (201) 555-0123" });
    expect(callInNumber({ ...on, TRY_PHONE_ACCESS_CODE: undefined })).toBeNull();
    expect(callInNumber({ ...on, TWILIO_PHONE_NUMBER: "" })).toBeNull();
    expect(callInNumber({ ...on, telephony: "fake" })).toBeNull();
  });

  it("writes a number outside +1 in its international form", () => {
    const on = loadConfig({ TELEPHONY: "twilio", TRY_PHONE_ACCESS_CODE: "abcdefghijkl", TWILIO_PHONE_NUMBER: "+442079460123" });
    expect(callInNumber(on)?.display).toBe("+44 20 7946 0123");
  });

  it("never throws on a number the library cannot parse", () => {
    const on = loadConfig({ TELEPHONY: "twilio", TRY_PHONE_ACCESS_CODE: "abcdefghijkl", TWILIO_PHONE_NUMBER: "+1555" });
    expect(() => callInNumber(on)).not.toThrow();
    vi.restoreAllMocks();
  });
});
