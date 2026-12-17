import { describe, expect, it } from "vitest";
import { SEED_CAREGIVERS } from "../../db/seed.js";
import type { Rule } from "../../src/rules/catalog.js";
import { runCampaignSim } from "../../src/sim/campaign-sim.js";
import type { PersonaGoal } from "../../src/sim/persona.js";
import { mulberry32, pick } from "../support/prng.js";

const NOW = new Date("2026-12-10T10:02:00Z");
const GOALS: PersonaGoal[] = [
  { kind: "accept" }, { kind: "accept" },
  { kind: "decline", reason: "I'm busy" },
  { kind: "decline", reason: "no mornings now", availabilityChange: { windows: [{ start: "06:00", end: "12:00" }], until: null } },
  { kind: "partial", startAt: "2026-12-10T14:00:00Z", endAt: "2026-12-10T17:00:00Z", say: "9 to noon" },
  { kind: "opt_out" }, { kind: "voicemail" }, { kind: "no_answer" },
];
const ASK_FIRST: Rule = { id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 5, onTimeout: "book" } };

describe("property: whole SIM campaigns with random caregivers (40 seeds)", () => {
  it("book at most once, never call an excluded or already-called caregiver, end every call, and replay = live", async () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rnd = mulberry32(seed);
      const goals: Record<string, PersonaGoal> = {};
      const ringMs: Record<string, number> = {};
      for (const [id] of SEED_CAREGIVERS) {
        goals[id] = pick(rnd, GOALS);
        ringMs[id] = 1000 + Math.floor(rnd() * 20_000);
      }
      const r = await runCampaignSim({ now: NOW, goals, ringMs, rules: rnd() < 0.3 ? [ASK_FIRST] : [] });
      const msg = `seed ${seed}`;
      const ranked = r.events.find((e) => e.type === "campaign.ranked");
      if (ranked?.type !== "campaign.ranked") throw new Error(msg);
      const excluded = new Set(ranked.excluded.map((x) => x.caregiverId));
      const dialed = r.events.flatMap((e) => (e.type === "attempt.dialing" ? [e.caregiverId] : []));
      const filled = r.events.filter((e) => e.type === "shift.filled");

      expect(filled.length, msg).toBeLessThanOrEqual(1);
      expect(new Set(dialed).size, msg).toBe(dialed.length);
      for (const id of dialed) expect(excluded.has(id), `${msg}: dialed excluded ${id}`).toBe(false);
      if (filled[0]?.type === "shift.filled") {
        expect(ranked.candidates.map((c) => c.caregiverId), msg).toContain(filled[0].caregiverId);
        expect(r.board.status, msg).toBe("FILLED");
      }
      expect(["FILLED", "ESCALATED", "PARTIAL_PENDING", "UNFILLED"], msg).toContain(r.board.status);
      expect(r.board.lanes.filter((l) => !l.endedAt).map((l) => l.firstName), msg).toEqual([]);
      expect(r.liveBoard, msg).toEqual(r.board);
      if (filled[0]?.type === "shift.filled") {
        const shift = r.db.prepare("SELECT assignee_id FROM shifts WHERE id = 'sh_lan_1'").get() as { assignee_id: string };
        expect(shift.assignee_id, `${msg}: assignee is the booked caregiver`).toBe(filled[0].caregiverId);
      }
      // Covered never says "booked" to a caregiver before that caregiver's booking event (strictest under ask_first).
      const caregiverOf = new Map<string, string>();
      const filledFor = new Set<string>();
      for (const e of r.events) {
        if (e.type === "attempt.dialing") caregiverOf.set(e.attemptId, e.caregiverId);
        if (e.type === "shift.filled") filledFor.add(e.caregiverId);
        if (e.type === "attempt.turn" && e.speaker === "agent" && /booked/i.test(e.text)) {
          expect(filledFor.has(caregiverOf.get(e.attemptId)!), `${msg}: "booked" before shift.filled: ${e.text}`).toBe(true);
        }
      }
      // §6.2: the stored campaign status is the status the reducer folds from the events.
      const stored = (r.db.prepare("SELECT status FROM campaigns WHERE id = ?").get(r.campaignId) as { status: string }).status;
      expect(stored, msg).toBe(r.board.status);
      // ...and so it was after every single commit of the run, not only at the end.
      expect(r.statusMismatches, msg).toEqual([]);
      r.db.close();
    }
  }, 120_000);
});
