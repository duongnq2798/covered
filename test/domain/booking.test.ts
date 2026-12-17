import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SEED_CAREGIVERS, SEED_RULES, seedSandbox } from "../../db/seed.js";
import { acceptShift, approveHold, holdOnTimeout, releaseHold } from "../../src/domain/booking.js";
import { openDb, type Db } from "../../src/domain/db.js";
import { loadEvalFacts } from "../../src/domain/facts-loader.js";
import { Repo } from "../../src/domain/repo.js";
import { RulesRepo } from "../../src/domain/rules-repo.js";
import type { Rule } from "../../src/rules/catalog.js";
import { evaluate } from "../../src/rules/evaluate.js";
import { mulberry32, pick } from "../support/prng.js";

const NOW = new Date("2026-12-10T10:02:00Z");
const TZ = "America/New_York";
let db: Db;

/** Lan calls out of sh_lan_1; the campaign is pinned to the current rules version, as the coordinator does on start. */
function openCampaign(d: Db, now = NOW): string {
  const r = new Repo(d).createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now });
  if (!r.ok) throw new Error(r.error);
  d.prepare("UPDATE campaigns SET status = 'DIALING', rules_version = ? WHERE id = ?").run(new RulesRepo(d).currentVersion("demo"), r.campaign.id);
  return r.campaign.id;
}
const accept = (campaignId: string, caregiverId: string, extra: { approved?: boolean; now?: Date; d?: Db } = {}) =>
  acceptShift(extra.d ?? db, { campaignId, caregiverId, attemptId: null, now: extra.now ?? NOW, tz: TZ, approved: extra.approved });
const row = (sql: string, ...args: string[]) => db.prepare(sql).get(...args) as Record<string, unknown>;
const askFirst: Rule = { id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 10, onTimeout: "book" } };

beforeEach(() => {
  db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: NOW });
});

describe("acceptShift", () => {
  it("books the first yes with compare-and-set, once", () => {
    const id = openCampaign(db);
    const won = accept(id, "cg_minh");
    expect(won).toMatchObject({ kind: "won", alreadyBooked: false });
    const bookingId = (won as { bookingId: string }).bookingId;
    expect(row("SELECT status, assignee_id FROM shifts WHERE id = 'sh_lan_1'")).toEqual({ status: "covered", assignee_id: "cg_minh" });
    expect(row("SELECT status, filled_by, booking_id FROM campaigns WHERE id = ?", id)).toEqual({ status: "FILLED", filled_by: "cg_minh", booking_id: bookingId });
    expect(row("SELECT weekly_hours_scheduled h FROM caregivers WHERE id = 'cg_minh'").h).toBe(28);
    expect(accept(id, "cg_minh")).toEqual({ kind: "won", bookingId, alreadyBooked: true });
    expect(accept(id, "cg_grace")).toEqual({ kind: "lost", winnerFirstName: "Minh" });
    expect(row("SELECT weekly_hours_scheduled h FROM caregivers WHERE id = 'cg_minh'").h).toBe(28);
  });

  it("re-validates under the pinned rules: an excluded caregiver can never book", () => {
    const id = openCampaign(db);
    expect(accept(id, "cg_amara")).toEqual({ kind: "ineligible", reasons: ["can't be around dog"] });
    expect(accept(id, "cg_lan")).toEqual({ kind: "ineligible", reasons: ["called out of this shift"] });
    expect(accept(id, "cg_nobody")).toEqual({ kind: "ineligible", reasons: ["not a caregiver of this agency"] });
    expect(row("SELECT status FROM shifts WHERE id = 'sh_lan_1'").status).toBe("open");
  });

  it("ignores dial-only rules when booking (ruling R5): quiet hours limit calls, not work", () => {
    const id = openCampaign(db);
    expect(accept(id, "cg_linh")).toMatchObject({ kind: "won" });
  });

  it("refuses when the caregiver was booked elsewhere since the call began", () => {
    const id = openCampaign(db);
    db.prepare("UPDATE shifts SET assignee_id = 'cg_minh' WHERE id = 'sh_chloe_rossi'").run();
    expect(accept(id, "cg_minh")).toEqual({ kind: "ineligible", reasons: ["already booked 08:00–12:00"] });
  });

  it("reports a closed campaign", () => {
    const id = openCampaign(db);
    expect(new Repo(db).cancelCallout({ campaignId: id, caregiverId: "cg_lan", now: NOW })).toEqual({ ok: true });
    expect(accept(id, "cg_minh")).toEqual({ kind: "closed", status: "CANCELLED" });
  });

  it("holds the shift for someone who needs approval, then books on approval", () => {
    const id = openCampaign(db);
    const held = accept(id, "cg_tuan");
    expect(held).toEqual({ kind: "pending_approval", holdUntil: "2026-12-10T10:12:00.000Z", onTimeout: "keep_waiting", alreadyHeld: false, reasons: ["would reach 42 h"] });
    expect(row("SELECT status, held_for FROM campaigns WHERE id = ?", id)).toEqual({ status: "PENDING_APPROVAL", held_for: "cg_tuan" });
    expect(accept(id, "cg_tuan")).toMatchObject({ kind: "pending_approval", alreadyHeld: true });
    expect(accept(id, "cg_minh")).toEqual({ kind: "lost", winnerFirstName: null });
    expect(row("SELECT status FROM shifts WHERE id = 'sh_lan_1'").status).toBe("open");
    expect(approveHold(db, { campaignId: id, now: NOW, tz: TZ })).toMatchObject({ kind: "won", caregiverId: "cg_tuan" });
    expect(row("SELECT assignee_id FROM shifts WHERE id = 'sh_lan_1'").assignee_id).toBe("cg_tuan");
    expect(approveHold(db, { campaignId: id, now: NOW, tz: TZ })).toEqual({ kind: "no_hold", caregiverId: null });
  });

  it("releases a hold so the campaign can go on", () => {
    const id = openCampaign(db);
    accept(id, "cg_tuan");
    expect(releaseHold(db, { campaignId: id })).toEqual({ released: true, caregiverId: "cg_tuan" });
    expect(row("SELECT status, held_for FROM campaigns WHERE id = ?", id)).toEqual({ status: "DIALING", held_for: null });
    expect(releaseHold(db, { campaignId: id })).toEqual({ released: false, caregiverId: null });
    expect(accept(id, "cg_grace")).toMatchObject({ kind: "won" });
  });

  it("drops a hold that is no longer valid when approval comes", () => {
    const id = openCampaign(db);
    accept(id, "cg_tuan");
    db.prepare("UPDATE shifts SET assignee_id = 'cg_tuan' WHERE id = 'sh_chloe_rossi'").run();
    expect(approveHold(db, { campaignId: id, now: NOW, tz: TZ })).toEqual({ kind: "ineligible", reasons: ["already booked 08:00–12:00"], caregiverId: "cg_tuan" });
    expect(row("SELECT status, held_for FROM campaigns WHERE id = ?", id)).toEqual({ status: "DIALING", held_for: null });
  });

  it("in ask-first mode every yes waits for approval; on-timeout comes from the rule", () => {
    new RulesRepo(db).change({ sandboxId: "demo", upsert: [askFirst], author: "dana", note: "ask me first", now: NOW });
    const id = openCampaign(db);
    expect(accept(id, "cg_minh")).toMatchObject({ kind: "pending_approval", onTimeout: "book", reasons: [] });
  });
  it("restores ESCALATED, not DIALING, when a hold is released on an escalated campaign (rulings A4, R6)", () => {
    new RulesRepo(db).change({ sandboxId: "demo", upsert: [askFirst], author: "dana", note: "ask me first", now: NOW });
    const id = openCampaign(db);
    db.prepare("UPDATE campaigns SET status = 'ESCALATED' WHERE id = ?").run(id);
    expect(accept(id, "cg_minh")).toMatchObject({ kind: "pending_approval", alreadyHeld: false });
    expect(row("SELECT status, held_for FROM campaigns WHERE id = ?", id)).toEqual({ status: "ESCALATED", held_for: "cg_minh" });
    expect(releaseHold(db, { campaignId: id })).toEqual({ released: true, caregiverId: "cg_minh" });
    expect(row("SELECT status, held_for, held_until FROM campaigns WHERE id = ?", id)).toEqual({ status: "ESCALATED", held_for: null, held_until: null });
  });

  it("loses cleanly when the shift left open after validation but before the compare-and-set (spec 9.1)", () => {
    const id = openCampaign(db);
    // Another writer covered the shift; the campaign row still says unbooked, so validation passes and only the CAS can catch it.
    db.prepare("UPDATE shifts SET status = 'covered', assignee_id = 'cg_grace' WHERE id = 'sh_lan_1'").run();
    expect(accept(id, "cg_minh")).toEqual({ kind: "lost", winnerFirstName: "Grace" });
    expect(row("SELECT status, booking_id, filled_by FROM campaigns WHERE id = ?", id)).toEqual({ status: "DIALING", booking_id: null, filled_by: null });
    expect(row("SELECT status, assignee_id FROM shifts WHERE id = 'sh_lan_1'")).toEqual({ status: "covered", assignee_id: "cg_grace" });
    expect(row("SELECT weekly_hours_scheduled h FROM caregivers WHERE id = 'cg_minh'").h).toBe(24);
  });
  it("never lets the on-timeout policy book a needs-approval caregiver (spec 5.4)", () => {
    const bookOnTimeout: Rule = { ...askFirst, params: { mode: "ask_first", timeoutMinutes: 10, onTimeout: "book" } };
    new RulesRepo(db).change({ sandboxId: "demo", upsert: [bookOnTimeout], author: "dana", note: "", now: NOW });
    const id = openCampaign(db);
    const args = { campaignId: id, now: NOW, tz: TZ };
    expect(holdOnTimeout(db, args)).toBeNull();
    expect(accept(id, "cg_tuan")).toMatchObject({ kind: "pending_approval", onTimeout: "keep_waiting", alreadyHeld: false });
    expect(holdOnTimeout(db, args)).toBe("keep_waiting");
    expect(accept(id, "cg_tuan")).toMatchObject({ kind: "pending_approval", onTimeout: "keep_waiting", alreadyHeld: true });
    releaseHold(db, { campaignId: id });
    expect(accept(id, "cg_minh")).toMatchObject({ kind: "pending_approval", onTimeout: "book" });
    expect(holdOnTimeout(db, args)).toBe("book");
  });

  it("drops a hold when approval finds the shift already covered", () => {
    const id = openCampaign(db);
    accept(id, "cg_tuan");
    db.prepare("UPDATE shifts SET status = 'covered', assignee_id = 'cg_grace' WHERE id = 'sh_lan_1'").run();
    expect(approveHold(db, { campaignId: id, now: NOW, tz: TZ })).toEqual({ kind: "lost", winnerFirstName: "Grace", caregiverId: "cg_tuan" });
    expect(row("SELECT status, held_for FROM campaigns WHERE id = ?", id)).toEqual({ status: "DIALING", held_for: null });
  });

  it("does not report a release on a campaign that has ended, but clears the stale hold", () => {
    const id = openCampaign(db);
    accept(id, "cg_tuan");
    expect(new Repo(db).cancelCallout({ campaignId: id, caregiverId: "cg_lan", now: NOW })).toEqual({ ok: true });
    expect(releaseHold(db, { campaignId: id })).toEqual({ released: false, caregiverId: null });
    expect(row("SELECT status, held_for, held_until FROM campaigns WHERE id = ?", id)).toEqual({ status: "CANCELLED", held_for: null, held_until: null });
  });
});

describe("rules change mid-campaign (Review Focus)", () => {
  it("a campaign keeps the rules version it started with", () => {
    const id = openCampaign(db);
    const minhAvoided: Rule = { id: "r_minh_off", scope: "caregiver", subjectId: "cg_minh", type: "caregiver_unavailable", params: { kind: "windows", windows: [{ start: "06:00", end: "14:00" }], until: null } };
    new RulesRepo(db).change({ sandboxId: "demo", upsert: [askFirst, minhAvoided], author: "dana", note: "", now: NOW });
    expect(row("SELECT rules_version v FROM campaigns WHERE id = ?", id).v).toBe(1);
    expect(accept(id, "cg_minh")).toMatchObject({ kind: "won" });
  });
});

describe("two connections, one stale (Review Focus: concurrent accepts)", () => {
  let dir: string;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("only one booking survives when both connections saw the shift open", () => {
    dir = mkdtempSync(join(tmpdir(), "covered-booking-"));
    const path = join(dir, "covered.db");
    const a = openDb(path);
    seedSandbox(a, { sandboxId: "demo", now: NOW });
    const id = openCampaign(a);
    const b = openDb(path);
    const seenByB = (b.prepare("SELECT status FROM shifts WHERE id = 'sh_lan_1'").get() as { status: string }).status;
    expect(seenByB).toBe("open");
    expect(accept(id, "cg_minh", { d: a })).toMatchObject({ kind: "won" });
    expect(accept(id, "cg_grace", { d: b })).toEqual({ kind: "lost", winnerFirstName: "Minh" });
    expect((b.prepare("SELECT assignee_id FROM shifts WHERE id = 'sh_lan_1'").get() as { assignee_id: string }).assignee_id).toBe("cg_minh");
    a.close();
    b.close();
  });
});

describe("property: no excluded caregiver is ever booked (300 seeds)", () => {
  it("random rules and random accept orders book at most one eligible caregiver", () => {
    const ids = SEED_CAREGIVERS.map((c) => c[0]);
    for (let seed = 1; seed <= 300; seed++) {
      const rnd = mulberry32(seed);
      const d = openDb(":memory:");
      seedSandbox(d, { sandboxId: "demo", now: NOW });
      const extra: Rule[] = [];
      for (let k = 0; k < 3; k++) {
        const who = pick(rnd, ids);
        extra.push(pick(rnd, [
          { id: `x${k}`, scope: "caregiver", subjectId: who, type: "caregiver_unavailable", params: { kind: "no_calls" } },
          { id: `x${k}`, scope: "caregiver", subjectId: who, type: "caregiver_unavailable", params: { kind: "windows", windows: [{ start: "07:00", end: "09:00" }], until: null } },
          { id: `x${k}`, scope: "client", subjectId: "cl_alvarez", type: "caregiver_gender", params: { allowed: [pick(rnd, ["female", "male"] as const)] } },
          { id: `x${k}`, scope: "client", subjectId: "cl_alvarez", type: "language_required", params: { languages: [pick(rnd, ["en", "es", "vi"])] } },
          { id: `x${k}`, scope: "agency", subjectId: null, type: "overtime_policy", params: { weeklyThresholdHours: 30, mode: pick(rnd, ["allow", "ask", "never"] as const) } },
        ] as Rule[]));
      }
      const rules = new RulesRepo(d);
      if (rnd() < 0.8) rules.change({ sandboxId: "demo", upsert: extra, author: "prop", note: "", now: NOW });
      const id = openCampaign(d);
      const facts = loadEvalFacts(d, { sandboxId: "demo", shiftId: "sh_lan_1", calloutCaregiverId: "cg_lan", now: NOW, tz: TZ });
      const trace = evaluate({ rules: rules.ruleSet("demo"), facts, now: NOW, tz: TZ, purpose: "book" });
      const excluded = new Set(trace.caregivers.filter((t) => t.eligibility === "excluded").map((t) => t.caregiverId));
      const winners = new Set<string>();
      for (let k = 0; k < 8; k++) {
        const who = pick(rnd, ids);
        const out = acceptShift(d, { campaignId: id, caregiverId: who, attemptId: null, now: NOW, tz: TZ, approved: rnd() < 0.3 });
        if (out.kind === "won") winners.add(who);
        if (out.kind === "pending_approval" && rnd() < 0.5) releaseHold(d, { campaignId: id });
      }
      expect(winners.size, `seed ${seed}`).toBeLessThanOrEqual(1);
      for (const w of winners) expect(excluded.has(w), `seed ${seed}: ${w} was excluded`).toBe(false);
      const shift = d.prepare("SELECT status, assignee_id FROM shifts WHERE id = 'sh_lan_1'").get() as { status: string; assignee_id: string | null };
      if (winners.size) expect(shift).toEqual({ status: "covered", assignee_id: [...winners][0] });
      else expect(shift.status).toBe("open");
      d.close();
    }
  }, 60_000);
});
