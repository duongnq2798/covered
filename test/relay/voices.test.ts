import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config.js";
import { candidateOffer, openingGreeting, voicemailLine, wrapUpLine } from "../../src/conversation/lane-lines.js";
import { voiceFor } from "../../src/relay/voices.js";
import { buildRelayTwiml, sayTwiml } from "../../src/telephony/twiml.js";

const config = loadConfig({});

describe("relay voices", () => {
  it("lets inbound callers barge in on the greeting; outbound greetings (the AI disclosure) play whole", () => {
    expect(voiceFor("callout", config)).toMatchObject({ welcomeGreetingInterruptible: "any", interruptible: "any", speechTimeout: 1500 });
    expect(voiceFor("candidate", config)).toMatchObject({ welcomeGreetingInterruptible: "none", interruptible: "any", speechTimeout: 900, dtmfDetection: true });
    for (const role of ["followup", "family", "scheduler"] as const) expect(voiceFor(role, config).welcomeGreetingInterruptible).toBe("none");
  });

  it("asks Twilio for unfinalized prompts only on Google vi-VN calls (Google may never finalize a turn)", () => {
    expect(voiceFor("callout", config, "vi").partialPrompts).toBe(true);
    expect(voiceFor("followup", config, "vi").partialPrompts).toBe(true);
    expect(voiceFor("callout", config).partialPrompts).toBeUndefined();
    const vi = buildRelayTwiml({ wsUrl: "wss://h/relay", actionUrl: "https://h/a", greeting: "Chào", parameters: {}, voice: voiceFor("followup", config, "vi") });
    expect(vi).toContain('partialPrompts="true"');
    const en = buildRelayTwiml({ wsUrl: "wss://h/relay", actionUrl: "https://h/a", greeting: "Hi", parameters: {}, voice: voiceFor("followup", config) });
    expect(en).not.toContain("partialPrompts");
  });

  it("writes the attributes into the TwiML", () => {
    const xml = buildRelayTwiml({ wsUrl: "wss://h.example/relay", actionUrl: "https://h.example/relay/ended?callId=c", greeting: "Hi", parameters: { callId: "c" }, voice: voiceFor("candidate", config) });
    expect(xml).toContain('welcomeGreetingInterruptible="none"');
    expect(xml).toContain('speechTimeout="900"');
    expect(xml).toContain('dtmfDetection="true"');
    expect(sayTwiml("Hi & bye", voiceFor("candidate", config))).toBe('<?xml version="1.0" encoding="UTF-8"?><Response><Say language="en-US">Hi &amp; bye</Say><Hangup/></Response>');
  });
});

describe("lane lines", () => {
  const base = { firstName: "Minh", client: "Mrs. Alvarez", when: "today at 8 a.m." };
  it("opens with the AI disclosure only: it plays before the AMD verdict, so it names nobody and nothing", () => {
    expect(openingGreeting("Northfield Home Care")).toBe("Hi, this is Covered, the AI scheduling line for Northfield Home Care.");
  });
  it("then, once a person is there, the offer: the reason and one question, no address", () => {
    expect(candidateOffer({ ...base, reasons: ["worked with Mrs. Alvarez 3×", "12 min away"] })).toBe(
      "Minh, you've worked with Mrs. Alvarez before: can you take a shift there today at 8 a.m.?");
    expect(candidateOffer({ ...base, reasons: ["12 min away"] })).toBe(
      "Minh, you're close by: can you take a shift with Mrs. Alvarez today at 8 a.m.?");
    expect(candidateOffer({ ...base, reasons: [] })).toBe("Minh, can you take a shift with Mrs. Alvarez today at 8 a.m.?");
  });
  it("leaves a voicemail with no client, time or address", () => {
    expect(voicemailLine("Northfield Home Care")).toBe("Hi, this is Covered, the AI scheduling line for Northfield Home Care, with a question about a shift. Please call us back.");
  });
  it("wraps up without claiming a held shift is covered", () => {
    expect(wrapUpLine({ firstName: "Rosa", agency: "A", spoke: true, reason: "held" })).not.toMatch(/covered|taken/);
    expect(wrapUpLine({ firstName: "Rosa", agency: "A", spoke: false, reason: "filled" })).toMatch(/^Hi Rosa, this is Covered, the AI scheduling line for A/);
  });
});

describe("lane lines escaping", () => {
  it("keeps TwiML well-formed when names carry XML characters", async () => {
    const { sayTwiml: say } = await import("../../src/telephony/twiml.js");
    const agency = `A&B <Care> "Co" O'Neil`;
    const xml = say(voicemailLine(agency), voiceFor("candidate", config));
    expect(xml).toContain("A&amp;B &lt;Care&gt; &quot;Co&quot; O&apos;Neil");
    expect(xml.replace(/&(amp|lt|gt|quot|apos);/g, "")).not.toMatch(/&|<Care>/);
    const g = buildRelayTwiml({ wsUrl: "wss://h/relay", actionUrl: "https://h/a", greeting: `${openingGreeting(agency)} ${candidateOffer({ firstName: "Z", client: `Mrs. <"&'>`, when: "today", reasons: [] })}`, parameters: {}, voice: voiceFor("candidate", config) });
    expect(g).not.toMatch(/welcomeGreeting="[^"]*[<>][^"]*"/);
    expect(g).toContain("Mrs. &lt;&quot;&amp;&apos;&gt;");
  });
});
