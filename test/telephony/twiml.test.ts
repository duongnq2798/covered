import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config.js";
import { voiceFor } from "../../src/relay/voices.js";
import { buildRelayTwiml, hangupTwiml, xmlEscape } from "../../src/telephony/twiml.js";

describe("TwiML", () => {
  it("escapes XML special characters", () => {
    expect(xmlEscape(`O'Neil & "Sons" <x>`)).toBe("O&apos;Neil &amp; &quot;Sons&quot; &lt;x&gt;");
  });

  it("builds a ConversationRelay connect with parameters and action", () => {
    const xml = buildRelayTwiml({
      wsUrl: "wss://h.example/relay", actionUrl: "https://h.example/relay/ended?callId=call_1&x=1",
      greeting: "Hi Lan, it's Covered", parameters: { callId: "call_1", role: "callout" },
      voice: voiceFor("callout", loadConfig({})),
    });
    expect(xml).toContain('<Connect action="https://h.example/relay/ended?callId=call_1&amp;x=1">');
    expect(xml).toContain('url="wss://h.example/relay"');
    expect(xml).toContain('welcomeGreeting="Hi Lan, it&apos;s Covered"');
    expect(xml).toContain('interruptible="any"');
    expect(xml).toContain('dtmfDetection="true"');
    expect(xml).toContain('<Parameter name="callId" value="call_1"/>');
    expect(xml).not.toContain("voice=");
  });

  it("adds a voice only when configured", () => {
    const xml = buildRelayTwiml({ wsUrl: "wss://h/relay", actionUrl: "https://h/a", greeting: "Hi", parameters: {}, voice: voiceFor("callout", loadConfig({ TTS_VOICE: "abc123" })) });
    expect(xml).toContain('voice="abc123"');
  });

  it("builds a hangup response", () => {
    expect(hangupTwiml()).toBe('<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>');
  });
});
