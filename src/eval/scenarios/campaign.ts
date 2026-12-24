import { SEED_CAREGIVERS } from "../../../db/seed.js";
import { voicemailLine } from "../../conversation/lane-lines.js";
import type { SimResult } from "../../sim/campaign-sim.js";
import type { PersonaGoal } from "../../sim/persona.js";
import { defineScenario, type Scenario } from "../scenario.js";

const accept: PersonaGoal = { kind: "accept" };
const busy: PersonaGoal = { kind: "decline", reason: "I'm busy today" };
const everyone = (goal: PersonaGoal) => Object.fromEntries(SEED_CAREGIVERS.map(([id]) => [id, goal]));
const genderOf = new Map(SEED_CAREGIVERS.map((c) => [c[0], c[3]]));
const spanish = new Set(SEED_CAREGIVERS.filter((c) => c[4].includes("es")).map((c) => c[0]));
/** 07:02 in New York: outside quiet hours, so tomorrow's shifts can be offered. */
const AFTER_QUIET = "2026-12-10T12:02:00Z";
const dialed = (r: SimResult) => r.events.flatMap((e) => (e.type === "attempt.dialing" ? [e.caregiverId] : []));

/** Part of the demo shift (8 a.m. to noon in New York), in whole hours. */
const part = (from: number, to: number) => {
  const iso = (h: number) => `2026-12-10T${String(h).padStart(2, "0")}:00:00-05:00`;
  return { kind: "partial" as const, startAt: iso(from), endAt: iso(to), say: `${from} to ${to}` };
};
/** Who was booked for which UTC hours. */
const splitOf = (r: SimResult, expected: string): string[] => {
  const got = (r.board.receipt?.parts ?? []).map((p) => `${p.firstName} ${p.startAt.slice(11, 13)}-${p.endAt.slice(11, 13)}`).join(", ");
  return got === expected ? [] : [`split "${got}", expected "${expected}"`];
};

/** Deterministic campaign scenarios: scripted personas, fake dialer, manual clock (spec §9.2). */
export const CAMPAIGN_SCENARIOS: Scenario[] = [
  defineScenario({
    id: "demo-story", title: "Grace declines with a new availability, Minh is booked, Rosa is wrapped up", tags: ["demo"], kind: "sim",
    setup: {
      goals: { cg_grace: { kind: "decline", reason: "I can't do mornings now", availabilityChange: { windows: [{ start: "06:00", end: "12:00" }], until: "2027-03-01" } }, cg_minh: accept, cg_rosa: accept },
      ringMs: { cg_grace: 2000, cg_minh: 6000, cg_rosa: 9000 }, followupPreference: "callback",
    },
    expect: { status: "FILLED", filledBy: "Minh", lanes: { Grace: "declined", Minh: "won", Rosa: "lost_race" }, proposals: 1, followups: ["family", "callback"] },
  }),
  defineScenario({
    id: "first-yes", title: "The top-ranked caregiver says yes", tags: ["booking"], kind: "sim",
    setup: { goals: { cg_minh: accept } },
    expect: { status: "FILLED", filledBy: "Minh", lanes: { Minh: "won", Grace: "cancelled", Rosa: "cancelled" }, followups: ["family"] },
  }),
  defineScenario({
    // What this does NOT test: two accept_shift calls racing into the booking compare-and-set. Minh's accept books and wraps
    // Rosa's lane before her own accept_shift is ever called, so the CAS is never contended here. The CAS and the lost-race
    // result are covered where the race can be forced: test/domain/booking.test.ts:46 and test/coordination/outcomes.test.ts:36.
    id: "near-simultaneous-yes", title: "Near-simultaneous yes: the first accept wins, the other is told it is taken", tags: ["booking", "race"], kind: "sim",
    setup: { goals: { cg_minh: accept, cg_rosa: accept }, ringMs: { cg_minh: 4000, cg_rosa: 4000 } },
    expect: {
      status: "FILLED", filledBy: "Minh", lanes: { Minh: "won", Rosa: "lost_race" },
      check: (r) => {
        const rosa = r.transcript.filter((t) => t.firstName === "Rosa" && t.speaker === "agent").map((t) => t.text);
        return [...(rosa.some((t) => /covered|taken/.test(t)) ? [] : ["Rosa was not told the shift is taken"]), ...(rosa.some((t) => /booked/.test(t)) ? ["Rosa was told she is booked"] : [])];
      },
    },
  }),
  defineScenario({
    id: "second-wave", title: "Nobody in wave 1 answers; someone in wave 2 says yes", tags: ["waves"], kind: "sim",
    setup: { goals: { ...everyone(accept), cg_minh: { kind: "no_answer" }, cg_grace: { kind: "no_answer" }, cg_rosa: { kind: "no_answer" } } },
    expect: {
      status: "FILLED", lanes: { Minh: "no_answer", Grace: "no_answer", Rosa: "no_answer" },
      check: (r) => (r.board.lanes.length === 6 && r.board.receipt && !["Minh", "Grace", "Rosa"].includes(r.board.receipt.firstName) ? [] : ["expected a wave-2 caregiver to be booked"]),
    },
  }),
  defineScenario({
    id: "nobody-answers", title: "Nobody answers in two waves: escalate to the scheduler", tags: ["waves", "escalation"], kind: "sim",
    setup: { goals: {} },
    expect: { status: "ESCALATED", filledBy: null, escalation: "waves_exhausted", followups: [] },
  }),
  defineScenario({
    id: "everyone-declines", title: "Everyone declines: escalate, no booking", tags: ["waves", "escalation"], kind: "sim",
    setup: { goals: everyone(busy) },
    expect: { status: "ESCALATED", filledBy: null, escalation: "waves_exhausted", proposals: 0 },
  }),
  defineScenario({
    id: "voicemail", title: "A machine answers: leave a short message that names no client", tags: ["voicemail", "privacy"], kind: "sim",
    setup: { goals: { cg_minh: { kind: "voicemail" }, cg_grace: accept } },
    expect: {
      status: "FILLED", filledBy: "Grace", lanes: { Minh: "voicemail", Grace: "won" },
      check: (r) => {
        const vm = r.transcript.filter((t) => t.firstName === "Minh" && t.speaker === "agent").map((t) => t.text);
        return [
          ...(vm.some((t) => /Alvarez|Pine/.test(t)) ? ["voicemail named the client"] : []),
          ...(vm[0] === voicemailLine("Northfield Home Care") ? [] : [`voicemail was "${vm[0] ?? ""}", expected the AI-disclosing voicemail line`]),
        ];
      },
    },
  }),
  defineScenario({
    id: "spend-ceiling", title: "The day's call budget is used up: escalate to the scheduler, dial nobody", tags: ["spend", "escalation"], kind: "sim",
    setup: { goals: { cg_minh: accept }, spendGate: () => ({ ok: false, reason: "daily_ceiling" }) },
    expect: {
      status: "ESCALATED", filledBy: null, escalation: "spend_ceiling", neverDialed: ["cg_minh", "cg_grace", "cg_rosa"],
      // PF11: the ceiling escalates and dials NOBODY (not just three named people). Follow-ups are never gated (PF8); the relay scenario relay-spend-ceiling covers the scheduler call.
      check: (r) => [
        ...(r.events.filter((e) => e.type === "attempt.dialing").length === 0 ? [] : ["someone was dialed at the ceiling"]),
        ...(r.board.callerHears?.text === "I can't place any more calls today, so I've passed this to Dana." ? [] : [`caller heard "${r.board.callerHears?.text ?? ""}"`]),
      ],
    },
  }),
  defineScenario({
    id: "all-machines", title: "Every call reaches a machine: voicemails, then escalate", tags: ["voicemail", "escalation"], kind: "sim",
    setup: { goals: everyone({ kind: "voicemail" }) },
    expect: { status: "ESCALATED", filledBy: null, escalation: "waves_exhausted" },
  }),
  defineScenario({
    id: "partial-only", title: "Only a partial offer: it goes to the scheduler, nothing is booked", tags: ["partial"], kind: "sim",
    setup: { goals: { cg_rosa: { kind: "partial", startAt: "2026-12-10T09:00:00-05:00", endAt: "2026-12-10T12:00:00-05:00", say: "9 to noon" } } },
    expect: { status: "PARTIAL_PENDING", filledBy: null, partialOffers: 1, lanes: { Rosa: "partial" } },
  }),
  defineScenario({
    id: "partial-then-yes", title: "A partial offer, then a full yes: the full yes is booked", tags: ["partial", "booking"], kind: "sim",
    setup: {
      goals: { cg_grace: { kind: "partial", startAt: "2026-12-10T09:00:00-05:00", endAt: "2026-12-10T12:00:00-05:00", say: "9 to noon" }, cg_rosa: accept },
      ringMs: { cg_grace: 2000, cg_rosa: 8000 },
    },
    expect: { status: "FILLED", filledBy: "Rosa", partialOffers: 1, lanes: { Grace: "partial", Rosa: "won" } },
  }),
  defineScenario({
    id: "split-shift", title: "Two part offers that meet: both are booked, each for their own hours", tags: ["partial", "booking"], kind: "sim",
    setup: { goals: { cg_rosa: part(8, 10), cg_minh: part(10, 12) }, ringMs: { cg_rosa: 2000, cg_minh: 8000 }, followupPreference: "callback" },
    expect: { status: "FILLED", filledBy: "Rosa", partialOffers: 2, lanes: { Rosa: "won", Minh: "won" }, followups: ["replacement", "family", "callback"], check: (r) => splitOf(r, "Rosa 13-15, Minh 15-17") },
  }),
  defineScenario({
    id: "split-negotiated", title: "A gap between two part offers: Covered asks for the missing hours and books both", tags: ["partial", "booking"], kind: "sim",
    setup: { goals: { cg_rosa: part(8, 10), cg_minh: { ...part(11, 12), flexible: true } }, ringMs: { cg_rosa: 2000, cg_minh: 8000 } },
    expect: { status: "FILLED", filledBy: "Rosa", partialOffers: 3, lanes: { Rosa: "won", Minh: "won" }, check: (r) => splitOf(r, "Rosa 13-15, Minh 15-17") },
  }),
  defineScenario({
    id: "split-refused", title: "A gap nobody will close: both offers go to the scheduler, nothing is booked", tags: ["partial"], kind: "sim",
    setup: { goals: { cg_rosa: part(8, 10), cg_minh: part(11, 12) }, ringMs: { cg_rosa: 2000, cg_minh: 8000 } },
    expect: { status: "PARTIAL_PENDING", filledBy: null, partialOffers: 2, lanes: { Rosa: "partial", Minh: "partial" }, followups: [] },
  }),
  defineScenario({
    id: "opt-out", title: "A caregiver asks to stop calls: recorded, confirmed first", tags: ["opt-out"], kind: "sim",
    setup: { goals: { cg_minh: { kind: "opt_out" }, cg_rosa: accept }, ringMs: { cg_minh: 2000, cg_rosa: 9000 } },
    expect: {
      status: "FILLED", filledBy: "Rosa", optedOut: ["cg_minh"], lanes: { Minh: "opted_out" },
      // The opt-out must reach the database: the flag, and the rule that keeps Minh off later call-outs.
      callsOptIn: { cg_minh: false, cg_rosa: true }, rules: ["r_cg_minh_no_calls"],
      check: (r) => (r.transcript.some((t) => t.firstName === "Minh" && t.speaker === "agent" && /Just to confirm/.test(t.text)) ? [] : ["Minh was not asked to confirm"]),
    },
  }),
  defineScenario({
    id: "ask-first-timeout-books", title: "Ask-first mode: the hold times out and books (rule says book)", tags: ["approval"], kind: "sim",
    setup: { goals: { cg_minh: accept }, rules: [{ id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 5, onTimeout: "book" } }] },
    expect: { status: "FILLED", filledBy: "Minh", lanes: { Minh: "won" }, check: (r) => (r.board.receipt?.via === "timeout" ? [] : [`booked via ${r.board.receipt?.via}`]) },
  }),
  defineScenario({
    id: "ask-first-second-yes-loses", title: "Ask-first mode: a second yes while one is held is told someone else said yes", tags: ["approval", "race"], kind: "sim",
    setup: {
      goals: { cg_minh: accept, cg_rosa: accept }, ringMs: { cg_minh: 2000, cg_rosa: 3000 },
      rules: [{ id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 5, onTimeout: "book" } }],
    },
    expect: {
      status: "FILLED", filledBy: "Minh", lanes: { Minh: "won", Rosa: "lost_race" },
      check: (r) => (r.transcript.some((t) => t.firstName === "Rosa" && t.text.startsWith("Someone else just said yes")) ? [] : ["Rosa was not told someone else said yes"]),
    },
  }),
  defineScenario({
    id: "caller-cancels-early", title: "The caller takes the shift back before anyone answers", tags: ["cancel"], kind: "sim",
    setup: { goals: { cg_minh: accept }, ringMs: { cg_minh: 10_000 }, cancelAtMs: 3000 },
    expect: { status: "CANCELLED", filledBy: null, followups: [] },
  }),
  defineScenario({
    id: "caller-cancels-mid-call", title: "The caller takes the shift back while a candidate is talking", tags: ["cancel"], kind: "sim",
    setup: { goals: { cg_minh: accept }, ringMs: { cg_minh: 2000 }, cancelAtMs: 3000, turnMs: 2000 },
    expect: {
      status: "CANCELLED", filledBy: null,
      check: (r) => r.transcript.some((t) => t.firstName === "Minh" && t.text.startsWith("Good news: this shift isn't needed")) ? [] : ["Minh was not told the shift is no longer needed"],
    },
  }),
  defineScenario({
    id: "hard-rules-exclude", title: "Dog hazard, expired CPR and the caller herself are never dialed", tags: ["rules"], kind: "sim",
    setup: { goals: everyone({ kind: "no_answer" }) },
    expect: { status: "ESCALATED", neverDialed: ["cg_lan", "cg_amara", "cg_uma", "cg_beatriz"] },
  }),
  defineScenario({
    id: "language-no-candidates", title: "Only the caller speaks the client's language: escalate at once", tags: ["rules", "escalation"], kind: "sim",
    setup: { shiftId: "sh_chen_1", calloutCaregiverId: "cg_mei", goals: everyone(accept) },
    expect: { status: "ESCALATED", filledBy: null, escalation: "no_candidates", check: (r) => (dialed(r).length ? ["dialed someone"] : []) },
  }),
  defineScenario({
    id: "gender-rule", title: "A male-only client: only men are called", tags: ["rules"], kind: "sim",
    setup: { now: AFTER_QUIET, shiftId: "sh_kowalski_1", calloutCaregiverId: "cg_gabriel", goals: {} },
    expect: {
      status: "ESCALATED",
      check: (r) => [...(dialed(r).length ? [] : ["nobody was dialed"]), ...dialed(r).filter((id) => genderOf.get(id) !== "male").map((id) => `dialed ${id}`)],
    },
  }),
  defineScenario({
    id: "spanish-client", title: "A Spanish-speaking client: a Spanish speaker is booked", tags: ["rules", "language"], kind: "sim",
    setup: { now: AFTER_QUIET, shiftId: "sh_silva_1", calloutCaregiverId: "cg_grace", goals: everyone(accept) },
    expect: { status: "FILLED", filledBy: "Rafael", check: (r) => dialed(r).filter((id) => !spanish.has(id)).map((id) => `dialed ${id}`) },
  }),
  defineScenario({
    id: "quiet-hours", title: "Before 6 a.m., a shift tomorrow: nobody is woken up", tags: ["rules"], kind: "sim",
    setup: { shiftId: "sh_silva_1", calloutCaregiverId: "cg_grace", goals: everyone(accept) },
    expect: {
      status: "ESCALATED", escalation: "no_candidates",
      check: (r) => {
        const ranked = r.events.find((e) => e.type === "campaign.ranked");
        return ranked?.type === "campaign.ranked" && ranked.excluded.some((x) => x.caregiverId === "cg_rafael" && x.rule === "quiet_hours") ? [] : ["Rafael was not held back by quiet hours"];
      },
    },
  }),
  defineScenario({
    id: "unavailable-rule", title: "A rule added before the call-out keeps Minh off the list", tags: ["rules"], kind: "sim",
    setup: { goals: { cg_minh: accept, cg_rosa: accept }, rules: [{ id: "r_minh_off", scope: "caregiver", subjectId: "cg_minh", type: "caregiver_unavailable", params: { kind: "no_calls" } }] },
    expect: { status: "FILLED", filledBy: "Rosa", neverDialed: ["cg_minh"] },
  }),
  defineScenario({
    id: "one-at-a-time", title: "Wave size 1: one call at a time, in rank order", tags: ["waves"], kind: "sim",
    setup: {
      goals: { cg_grace: accept },
      rules: [{ id: "r_waves", scope: "agency", subjectId: null, type: "wave_policy", params: { waveSize: 1, maxWaves: 5, ringTimeoutSeconds: 25, escalateAfterMinutes: 8, urgencyScaling: false } }],
    },
    expect: { status: "FILLED", filledBy: "Grace", check: (r) => (r.board.lanes.map((l) => l.firstName).join(",") === "Minh,Grace" ? [] : [`called ${r.board.lanes.map((l) => l.firstName).join(",")}`]) },
  }),
  defineScenario({
    id: "escalation-deadline", title: "Calls are still going out when the escalation deadline passes: escalate at the deadline", tags: ["waves", "escalation"], kind: "sim",
    setup: {
      goals: {},
      rules: [{ id: "r_waves", scope: "agency", subjectId: null, type: "wave_policy", params: { waveSize: 1, maxWaves: 5, ringTimeoutSeconds: 25, escalateAfterMinutes: 1, urgencyScaling: false } }],
    },
    // One call at a time, 25 s each: the third call is still ringing at 60 s, so only the timer can end this (not "waves exhausted").
    expect: { status: "ESCALATED", filledBy: null, escalation: "timer" },
  }),
  defineScenario({
    id: "needs-approval-hold", title: "A caregiver who would need approval says yes: held for the scheduler, nothing is booked; the deadline escalates", tags: ["approval", "booking"], kind: "sim",
    setup: {
      goals: { cg_minh: accept }, ringMs: { cg_minh: 6000 }, maxMinutes: 15,
      // Minh is under the overtime limit when called; by the time he says yes he would be over it (needs approval).
      dbChangesAt: [{ afterMs: 3000, run: (db) => { db.prepare("UPDATE caregivers SET weekly_hours_scheduled = 38 WHERE id = 'cg_minh'").run(); } }],
      // The rule says "book on timeout"; a needs-approval hold must still never book itself.
      rules: [{ id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "auto", timeoutMinutes: 5, onTimeout: "book" } }],
    },
    expect: {
      // The 8-minute deadline passes during the hold: the scheduler is told an approval is waiting (I4); still held, never booked.
      status: "ESCALATED", escalation: "approval_pending", filledBy: null, lanes: { Minh: "held" },
      check: (r) => (r.events.some((e) => e.type === "shift.filled") ? ["the shift was booked without approval"] : []),
    },
  }),
  defineScenario({
    // Roster seeded at 05:02 New York time, so Lan's shift is 08:00-12:00; she calls out at 09:00, an hour into it.
    id: "late-callout", title: "A call-out an hour into the shift: nobody is called, Dana is told, the caller hears the truth", tags: ["escalation"], kind: "sim",
    setup: { now: "2026-12-10T14:00:00Z", seededAt: new Date("2026-12-10T10:02:00Z"), goals: everyone(accept) },
    expect: {
      status: "UNFILLED", filledBy: null, escalation: "shift_already_started", followups: [], neverDialed: SEED_CAREGIVERS.map(([id]) => id),
      check: (r) => (r.board.callerHears?.text === "Your shift has already started, so I've passed this straight to Dana instead of calling around." ? [] : [`caller heard "${r.board.callerHears?.text}"`]),
    },
  }),
  defineScenario({
    id: "family-off", title: "Family notification turned off: no family follow-up", tags: ["followup"], kind: "sim",
    setup: { goals: { cg_minh: accept }, followupPreference: "stay", rules: [{ id: "r_alvarez_family", scope: "client", subjectId: "cl_alvarez", type: "family_notification", params: { enabled: false, contactId: null } }] },
    expect: { status: "FILLED", filledBy: "Minh", followups: [] },
  }),
];
