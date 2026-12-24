import type { RelayVoice } from "../relay/voices.js";

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8"?>';

export function xmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * `preamble`: a line said before the relay connects (Try it call-in: who the judge plays), in the relay's language.
 * `hints`: names the caller is likely to say, so the speech recognition expects them. A comma separates two hints.
 */
export function buildRelayTwiml(o: { wsUrl: string; actionUrl: string; greeting: string; parameters: Record<string, string>; voice: RelayVoice; preamble?: string; hints?: readonly string[] }): string {
  const v = o.voice;
  const hints = [...new Set((o.hints ?? []).map((h) => h.replace(/,/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean))].join(",");
  const attrs: [string, string][] = [
    ["url", o.wsUrl],
    ["welcomeGreeting", o.greeting],
    ["welcomeGreetingInterruptible", v.welcomeGreetingInterruptible],
    ["interruptible", v.interruptible],
    ["dtmfDetection", String(v.dtmfDetection)],
    ["speechTimeout", String(v.speechTimeout)],
    ["language", v.language],
    ["ttsProvider", v.ttsProvider],
    ...(v.voice ? ([["voice", v.voice]] as [string, string][]) : []),
    ["transcriptionProvider", v.transcriptionProvider],
    ...(v.partialPrompts ? ([["partialPrompts", "true"]] as [string, string][]) : []),
    ...(hints ? ([["hints", hints]] as [string, string][]) : []),
  ];
  const attrText = attrs.map(([k, val]) => `${k}="${xmlEscape(val)}"`).join(" ");
  const params = Object.entries(o.parameters)
    .map(([name, value]) => `<Parameter name="${xmlEscape(name)}" value="${xmlEscape(value)}"/>`)
    .join("");
  const before = o.preamble ? `<Say language="${xmlEscape(v.language)}">${xmlEscape(o.preamble)}</Say>` : "";
  return `${XML_HEADER}<Response>${before}<Connect action="${xmlEscape(o.actionUrl)}"><ConversationRelay ${attrText}>${params}</ConversationRelay></Connect></Response>`;
}

export function hangupTwiml(): string {
  return `${XML_HEADER}<Response><Hangup/></Response>`;
}

/** Speak one line and hang up (voicemail): replaces the live call's TwiML through a Calls update. */
export function sayTwiml(line: string, voice: RelayVoice): string {
  return `${XML_HEADER}<Response><Say language="${xmlEscape(voice.language)}">${xmlEscape(line)}</Say><Hangup/></Response>`;
}
