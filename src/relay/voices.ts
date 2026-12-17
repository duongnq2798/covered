import type { Config } from "../config.js";

export type RelayRole = "callout" | "candidate" | "followup" | "family" | "scheduler";
type Interrupt = "any" | "speech" | "dtmf" | "none";
export interface RelayVoice { ttsProvider: string; voice?: string; language: string; transcriptionProvider: "Deepgram" | "Google"; speechTimeout: number; interruptible: Interrupt; welcomeGreetingInterruptible: Interrupt; dtmfDetection: boolean;
  /** Ask Twilio for unfinalized prompts (last=false); the session then ends a turn itself once the words stop changing. */
  partialPrompts?: boolean }

/**
 * <ConversationRelay> attributes per role (spec §2.3; https://www.twilio.com/docs/voice/twiml/connect/conversationrelay).
 * speechTimeout (600–5000 ms after speech ends): a caller explaining an absence pauses longer than a yes/no candidate.
 * Outbound greetings carry the AI disclosure (commitment 1), so they are never cut off; inbound callers may barge in.
 */
const ROLE: Record<RelayRole, Pick<RelayVoice, "speechTimeout" | "welcomeGreetingInterruptible" | "dtmfDetection">> = {
  callout: { speechTimeout: 1500, welcomeGreetingInterruptible: "any", dtmfDetection: true },
  candidate: { speechTimeout: 900, welcomeGreetingInterruptible: "none", dtmfDetection: true },
  scheduler: { speechTimeout: 1200, welcomeGreetingInterruptible: "none", dtmfDetection: true },
  followup: { speechTimeout: 1000, welcomeGreetingInterruptible: "none", dtmfDetection: true },
  family: { speechTimeout: 1000, welcomeGreetingInterruptible: "none", dtmfDetection: true },
};

/** The language a call runs in: Vietnamese for a person whose saved language is vi-*, English for everyone else. */
export type CallLang = "en" | "vi";
export function callLang(preferredLanguage: string | null | undefined): CallLang {
  return preferredLanguage?.toLowerCase().split("-")[0] === "vi" ? "vi" : "en";
}

/**
 * A Vietnamese call listens and speaks vi-VN through Google: in the Scam Drill voice spike (2026-12-15) Google transcribed
 * Vietnamese callers well and Deepgram did not; Kore is the Vietnamese voice the owner picked there.
 * Google sometimes never finalizes a vi-VN turn (live runs 2026-12-15 and 12-17: the caller spoke, the transcript stayed
 * unfinalized until hangup), so these calls take partial prompts and the session settles the turn itself.
 */
const VI_DEFAULT_VOICE = "vi-VN-Chirp3-HD-Kore";

/** Said once while a tool or the answering-machine verdict keeps the caller waiting; in the call's own language. */
export function waitLine(lang: CallLang): string {
  return lang === "vi" ? "Dạ, chờ em một chút nhé." : "One moment.";
}

export function voiceFor(role: RelayRole, config: Config, lang: CallLang = "en"): RelayVoice {
  if (lang === "vi") {
    return { ttsProvider: "Google", voice: config.TTS_VOICE_VI ?? VI_DEFAULT_VOICE, language: "vi-VN", transcriptionProvider: "Google", interruptible: "any", partialPrompts: true, ...ROLE[role] };
  }
  return { ttsProvider: config.TTS_PROVIDER, voice: config.TTS_VOICE, language: "en-US", transcriptionProvider: "Deepgram", interruptible: "any", ...ROLE[role] };
}
