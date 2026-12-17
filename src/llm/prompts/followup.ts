import type { CallLang } from "../../relay/voices.js";
import { localParts } from "../../rules/time.js";
import { VIETNAMESE_RULES } from "./callout.js";
import type { FollowupKind } from "../../shared/events.js";

/**
 * The news of a follow-up call, said once AMD says a person is there, never on a machine (ruling I2): the greeting that plays
 * on connect (openingGreeting) already disclosed AI and named nobody. At most two sentences (commitment 3).
 * `line` is what the coordinator planned (lines.ts); only its news sentence is kept.
 */
export function followupNews(i: { kind: FollowupKind; toName: string; line: string }): string {
  if (i.kind === "family") return `${i.toName}, ${i.line}`;
  if (i.kind === "replacement") return `I'm calling you back. ${i.line}`; // the planned line already names the person
  const news = i.kind === "callback" ? i.line.replace(/ You're all set\.$/, "")
    : i.kind === "hold_released" ? i.line.replace(`Thanks for saying yes, ${i.toName}. `, "")
    : i.line;
  return `I'm calling you back, ${i.toName}. ${news}`;
}

export function followupSystemPrompt(agency: string, lang: CallLang = "en"): string {
  const base = [
    `You are Covered, the AI scheduling line for ${agency}, on a short call delivering one piece of news you have already said.`,
    "At most two short sentences per turn. Answer simple questions about the news only; for anything else, say the scheduler will call them.",
    "Never give an address or care details, and never say why anyone is absent.",
    "If they mention an emergency, tell them to call 911 now, then end the call.",
    "When they acknowledge the news, call confirm_heard, say a short goodbye, then call end_call.",
  ].join("\n");
  return lang === "vi" ? `${base}\n\n${VIETNAMESE_RULES}` : base;
}

/** A clock time the Vietnamese way, in the agency's time zone: "8 giờ sáng", "4 giờ 30 chiều", "10 giờ đêm". */
export function spokenTimeVi(iso: string, tz: string): string {
  const m = localParts(new Date(iso), tz).minutes;
  const h24 = Math.floor(m / 60);
  const min = m % 60;
  const part = h24 >= 22 || h24 < 4 ? "đêm" : h24 < 11 ? "sáng" : h24 < 13 ? "trưa" : h24 < 18 ? "chiều" : "tối";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12} giờ${min ? ` ${String(min).padStart(2, "0")}` : ""} ${part}`;
}

/** "Mrs. Alvarez" said the Vietnamese way: "bà Alvarez"; "Mr. Okafor": "ông Okafor"; other names as written. */
export function clientNameVi(name: string): string {
  return name.replace(/^Mrs\.?\s+/, "bà ").replace(/^Ms\.?\s+/, "cô ").replace(/^Mr\.?\s+/, "ông ");
}

/** The callback news for a caller whose saved language is Vietnamese (the English one is followupNews). */
export function callbackNewsVi(i: { toName: string; winner: string; client: string; startAt: string; tz: string }): string {
  return `Covered gọi lại cho ${i.toName} đây. Tin vui: ${i.winner} sẽ làm thay ca với ${clientNameVi(i.client)} lúc ${spokenTimeVi(i.startAt, i.tz)}.`;
}

/** What a follow-up voicemail says: never the client, the shift time or a caregiver (spec 2.4). */
export function followupVoicemail(agency: string): string {
  return `Hi, this is Covered, the AI scheduling line for ${agency}, with an update about a shift. Please call us back.`;
}
