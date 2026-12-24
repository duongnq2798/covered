import { describe, expect, it } from "vitest";
import { buildCalloutContext, calloutGreeting } from "../../src/conversation/context.js";
import type { Person, ShiftView } from "../../src/domain/types.js";
import { calloutSystemPrompt } from "../../src/llm/prompts/callout.js";

const NOW = new Date("2026-12-10T10:02:00Z");
const lan: Person = { id: "cg_lan", sandboxId: "demo", kind: "caregiver", firstName: "Lan", phone: "+84900000001", preferredLanguage: "en-US" };
const shift: ShiftView = {
  id: "sh_lan_1", clientId: "cl_alvarez", clientName: "Mrs. Alvarez", street: "Pine Street",
  startAt: new Date("2026-12-10T13:00:00Z"), endAt: new Date("2026-12-10T17:00:00Z"),
  status: "scheduled", assigneeId: "cg_lan", activeCampaignId: null,
};

describe("call-out context", () => {
  it("lists the caller's shifts with ids, spoken times and clients, without phone numbers", () => {
    const ctx = buildCalloutContext({ agencyName: "Northfield Home Care", now: NOW, tz: "America/New_York", caller: lan, shifts: [shift] });
    expect(ctx).toContain("Caller: Lan");
    expect(ctx).toContain("shift_id sh_lan_1: today 8 AM to 12 PM with Mrs. Alvarez on Pine Street");
    expect(ctx).toContain("Thursday 5:02 AM");
    expect(ctx).not.toContain("+84900000001");
  });

  it("handles unknown callers and callers with no shifts", () => {
    expect(buildCalloutContext({ agencyName: "N", now: NOW, tz: "America/New_York", caller: null, shifts: [] })).toContain("unknown number");
    expect(buildCalloutContext({ agencyName: "N", now: NOW, tz: "America/New_York", caller: lan, shifts: [] })).toContain("no shifts");
  });

  it("greets known and unknown callers and discloses AI", () => {
    expect(calloutGreeting("Northfield Home Care", lan)).toBe("Hi Lan, it's Covered, Northfield Home Care's AI scheduling line. Calling about a shift?");
    expect(calloutGreeting("Northfield Home Care", null)).toMatch(/AI scheduling line\. Who am I speaking with\?$/);
  });

  it("has a stable system prompt with the key rules", () => {
    const p = calloutSystemPrompt("Northfield Home Care");
    expect(p).toBe(calloutSystemPrompt("Northfield Home Care"));
    expect(p).toMatch(/911/);
    expect(p).toMatch(/report_callout/);
    expect(p).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  // The owner's call, 2026-12-22: "This is Lan" was transcribed as "This is Elaine", and Covered never reported the call-out.
  it("trusts the caller's number over a misheard name, and never talks about its own records", () => {
    const ctx = buildCalloutContext({ agencyName: "N", now: NOW, tz: "America/New_York", caller: lan, shifts: [shift] });
    expect(ctx).toContain("Caller: Lan (caregiver), known by their phone number.");
    const p = calloutSystemPrompt("Northfield Home Care");
    expect(p).toMatch(/speech recognition often mishears names/i);
    expect(p).toMatch(/Never ask a known caller for their name/);
    expect(p).toMatch(/plainly say they are calling for someone else/);
    expect(p).toMatch(/Never mention the call context/);
  });

  it("does not tell the agent to promise follow-up nothing in this build performs", () => {
    const p = calloutSystemPrompt("Northfield Home Care");
    expect(p).not.toMatch(/do not need to call anyone|has been flagged|will arrange cover/i);
    expect(p).toMatch(/Do not promise a callback or a transfer/);
  });
});
