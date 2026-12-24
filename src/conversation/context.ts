import type { CallLang } from "../relay/voices.js";
import { formatClock, formatShiftSpoken } from "../domain/time.js";
import type { Person, ShiftView } from "../domain/types.js";

export function buildCalloutContext(i: { agencyName: string; now: Date; tz: string; caller: Person | null; shifts: ShiftView[] }): string {
  const lines = [
    "[Call context from the Covered server. This was not said by the caller.]",
    `Agency: ${i.agencyName}. Local time now: ${formatClock(i.now, i.tz)}.`,
  ];
  if (!i.caller) {
    lines.push("Caller: unknown number. Ask for their first name. You cannot look up or change shifts for unknown callers; offer to leave a note for the office.");
    return lines.join("\n");
  }
  lines.push(`Caller: ${i.caller.firstName} (${i.caller.kind}), known by their phone number.`);
  if (i.shifts.length === 0) {
    lines.push("The caller has no shifts in the next 36 hours.");
  } else {
    lines.push("The caller's shifts in the next 36 hours:");
    for (const s of i.shifts) {
      const callout = s.activeCampaignId ? `already called out (campaign_id ${s.activeCampaignId})` : "no call-out yet";
      lines.push(`- shift_id ${s.id}: ${formatShiftSpoken(s.startAt, s.endAt, i.now, i.tz)} with ${s.clientName} on ${s.street}; ${callout}.`);
    }
  }
  return lines.join("\n");
}

/** Names a known caller is likely to say, for the speech recognition: their own and their clients'. */
export function calloutHints(caller: Person | null, shifts: readonly ShiftView[]): string[] {
  return caller ? [caller.firstName, "Covered", ...shifts.map((s) => s.clientName)] : [];
}

export function calloutGreeting(agencyName: string, caller: Person | null, lang: CallLang = "en"): string {
  if (lang === "vi" && caller) return `Chào ${caller.firstName}, đây là Covered, tổng đài xếp lịch bằng AI của ${agencyName}. ${caller.firstName} gọi về ca làm phải không?`;
  return caller
    ? `Hi ${caller.firstName}, it's Covered, ${agencyName}'s AI scheduling line. Calling about a shift?`
    : `Hi, this is Covered, ${agencyName}'s AI scheduling line. Who am I speaking with?`;
}
