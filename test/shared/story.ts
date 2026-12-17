import type { CampaignEvent, EventBody } from "../../src/shared/events.js";

/** Builds a campaign's event list with increasing ids; `t` is seconds after 05:02:00 New York (10:02:00Z). */
export function story(campaignId = "cmp_1", sandboxId = "demo") {
  const events: CampaignEvent[] = [];
  const base = Date.parse("2026-12-10T10:02:00Z");
  return {
    events,
    at: (t: number) => new Date(base + t * 1000).toISOString(),
    add(t: number, body: EventBody): CampaignEvent {
      const e = { id: events.length + 1, sandboxId, campaignId, at: new Date(base + t * 1000).toISOString(), ...body } as CampaignEvent;
      events.push(e);
      return e;
    },
  };
}

export const SHIFT = {
  shiftId: "sh_lan_1", clientId: "cl_alvarez", clientName: "Mrs. Alvarez", street: "Pine Street",
  startAt: "2026-12-10T13:00:00.000Z", endAt: "2026-12-10T17:00:00.000Z",
};
export const CANDIDATES = [
  { caregiverId: "cg_minh", firstName: "Minh", rank: 1, score: 3.8, reasons: ["worked with Mrs. Alvarez 6×", "2 min away"] },
  { caregiverId: "cg_grace", firstName: "Grace", rank: 2, score: 0.5, reasons: ["5 min away"] },
  { caregiverId: "cg_rosa", firstName: "Rosa", rank: 3, score: -0.2, reasons: ["12 min away"] },
];

/** The demo story: Lan calls out; Minh says yes, Grace does not answer, Rosa says yes too late. */
export function demoStory() {
  const s = story();
  s.add(0, { type: "campaign.created", shift: SHIFT, callout: { caregiverId: "cg_lan", firstName: "Lan", reason: "sick" }, rulesVersion: 1, mode: "auto", escalateAt: s.at(480), tz: "America/New_York" });
  s.add(1, { type: "campaign.ranked", candidates: CANDIDATES, excluded: [{ caregiverId: "cg_amara", firstName: "Amara", rule: "hazard_exclusion", reason: "can't be around dog" }], needsApproval: [{ caregiverId: "cg_tuan", firstName: "Tuan", reasons: ["would reach 42 h"] }] });
  s.add(2, { type: "campaign.wave_started", wave: 1, caregiverIds: ["cg_minh", "cg_grace", "cg_rosa"] });
  CANDIDATES.forEach((c, i) => s.add(2, { type: "attempt.dialing", attemptId: `att_${i + 1}`, caregiverId: c.caregiverId, firstName: c.firstName, wave: 1, rank: c.rank, playedByAi: true, ringTimeoutAt: s.at(27) }));
  s.add(4, { type: "attempt.ringing", attemptId: "att_1" });
  s.add(9, { type: "attempt.answered", attemptId: "att_1", by: "human" });
  s.add(10, { type: "attempt.answered", attemptId: "att_3", by: "human" });
  s.add(11, { type: "attempt.turn", attemptId: "att_1", speaker: "agent", text: "Hi Minh, it's Covered for Northfield Home Care. Can you take Mrs. Alvarez at 8?", interrupted: false });
  s.add(16, { type: "attempt.turn", attemptId: "att_1", speaker: "person", text: "Yes, I can do it.", interrupted: false });
  s.add(17, { type: "attempt.tool", attemptId: "att_1", name: "accept_shift", ok: true, ms: 41, summary: "booked" });
  s.add(17, { type: "attempt.outcome", attemptId: "att_1", outcome: "accepted", reason: null });
  s.add(17, { type: "shift.filled", caregiverId: "cg_minh", firstName: "Minh", attemptId: "att_1", bookingId: "bk_1", via: "auto" });
  s.add(18, { type: "callout.update", text: "Minh is covering Mrs. Alvarez at 8. You're all set." });
  s.add(18, { type: "followup.planned", kind: "family", to: "Sofia", line: "Lan can't make it today, so Minh will be with Mrs. Alvarez at 8 a.m." });
  s.add(18, { type: "attempt.ended", attemptId: "att_2", result: "cancelled" });
  s.add(20, { type: "attempt.tool", attemptId: "att_3", name: "accept_shift", ok: true, ms: 12, summary: "lost race" });
  s.add(20, { type: "attempt.outcome", attemptId: "att_3", outcome: "lost_race", reason: null });
  s.add(27, { type: "attempt.ended", attemptId: "att_3", result: "completed" });
  s.add(40, { type: "attempt.ended", attemptId: "att_1", result: "completed" });
  return s;
}
