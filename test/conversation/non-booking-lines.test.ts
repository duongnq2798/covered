import { describe, expect, it } from "vitest";
import { candidateOffer, openingGreeting, voicemailLine, wrapUpLine } from "../../src/conversation/lane-lines.js";
import { followupNews, followupVoicemail } from "../../src/llm/prompts/followup.js";
import { schedulerNothingLine, schedulerVoicemail } from "../../src/llm/prompts/scheduler.js";

/** Words that tell a caregiver they have the shift. Only a booking (accept_shift or approve_pending returned won) may say them. */
const BOOKING_WORDS = /\ball set\b|\bbooked\b|\byou're on\b|\bconfirmed\b/i;

/** Every fixed line Covered speaks on a call that books nobody. */
function nonBookingLines(): [string, string][] {
  const agency = "Northfield Home Care";
  const out: [string, string][] = [];
  for (const reason of ["filled", "held", "closed", "stopped"] as const) {
    for (const spoke of [true, false]) out.push([`wrap-up ${reason} spoke=${spoke}`, wrapUpLine({ firstName: "Rosa", agency, spoke, reason })]);
  }
  out.push(["greeting on connect", openingGreeting(agency)]);
  out.push(["candidate re-offer", candidateOffer({ firstName: "Rosa", client: "Mrs. Alvarez", when: "today at 8 a.m.", reasons: [], reoffer: true })]);
  for (const reasons of [["worked with Mrs. Alvarez 3×"], ["12 min away"], []]) {
    out.push([`candidate offer (${reasons.join(", ") || "no reason"})`, candidateOffer({ firstName: "Minh", client: "Mrs. Alvarez", when: "today at 8 a.m.", reasons })]);
  }
  out.push(["family news", followupNews({ kind: "family", toName: "Sofia", line: "Lan can't make it today, so Minh will be with Mrs. Alvarez at 8 a.m." })]);
  out.push(["hold-released news", followupNews({ kind: "hold_released", toName: "Rosa", line: "Thanks for saying yes, Rosa. Mrs. Alvarez's shift won't go ahead with you after all, so you're free." })]);
  out.push(["candidate voicemail", voicemailLine(agency)]);
  out.push(["follow-up voicemail", followupVoicemail(agency)]);
  out.push(["scheduler voicemail", schedulerVoicemail("Dana", agency)]);
  out.push(["scheduler call with nothing to say", schedulerNothingLine(agency)]);
  return out;
}

describe("lines that book nobody never sound like a booking (commitment 2)", () => {
  it.each(nonBookingLines())("%s", (_label, line) => {
    expect(line).not.toMatch(BOOKING_WORDS);
  });

  it("a system stop's line (R27) claims nothing about the shift: it stops, says thanks, and still discloses AI if nothing was said yet", () => {
    expect(wrapUpLine({ firstName: "Minh", agency: "A", spoke: true, reason: "stopped" })).toBe("I'm sorry, I have to stop here. Thanks for picking up, bye!");
    const first = wrapUpLine({ firstName: "Minh", agency: "A", spoke: false, reason: "stopped" });
    expect(first).toBe("Hi Minh, this is Covered, the AI scheduling line for A. I'm sorry, I have to stop here. Thanks for picking up, bye!");
    for (const line of [first, wrapUpLine({ firstName: "Minh", agency: "A", spoke: true, reason: "stopped" })]) expect(line).not.toMatch(/isn't needed|no longer open|someone else/);
  });

  it("the lost-race line says plainly the shift went to someone else and nothing is needed", () => {
    const line = wrapUpLine({ firstName: "Rosa", agency: "A", spoke: true, reason: "filled" });
    expect(line).toMatch(/someone else/i);
    expect(line).toMatch(/don't need you/i);
    expect(line).toMatch(/thanks/i);
  });
});
