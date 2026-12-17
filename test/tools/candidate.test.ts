import { describe, expect, it, vi } from "vitest";
import type { CandidateAcceptOutcome } from "../../src/domain/booking.js";
import { Repo } from "../../src/domain/repo.js";
import type { Rule } from "../../src/rules/catalog.js";
import { candidateTools, type CandidateActions, type DeclineResult } from "../../src/tools/candidate.js";
import { ToolRegistry, type ToolContext } from "../../src/tools/registry.js";
import { answer, harness } from "../coordination/harness.js";

async function rig(o: { rules?: Rule[] } = {}) {
  const h = harness({ scripts: { cg_minh: answer(), cg_rosa: answer() }, rules: o.rules });
  const id = h.callout();
  await h.coord.start(id);
  await h.clock.advance(3500);
  const registry = new ToolRegistry(candidateTools({ actions: h.coord }));
  const repo = new Repo(h.db);
  const ctx = (personId: string, firstName: string): ToolContext => ({
    sandboxId: "demo", callId: `call_${personId}`, role: "candidate", personId, attemptId: h.attemptOf(id, firstName),
    now: () => h.clock.now(), repo, requestEnd: vi.fn(),
  });
  return { h, id, registry, ctx, repo };
}

const askFirst = (onTimeout: "book" | "keep_waiting" = "keep_waiting"): Rule => ({
  id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 10, onTimeout },
});

describe("candidate tools", () => {
  it("are only offered to the candidate role", async () => {
    const { registry } = await rig();
    expect(registry.definitionsFor("candidate").map((d) => d.name)).toEqual(["accept_shift", "decline_shift", "offer_partial", "opt_out_of_calls", "note_availability"]);
    expect(registry.definitionsFor("callout").map((d) => d.name)).toEqual([]);
  });

  it("accept_shift books and only then reveals the address and care notes", async () => {
    const { registry, ctx, h, id } = await rig();
    const r = await registry.execute("accept_shift", {}, ctx("cg_minh", "Minh"));
    expect(r).toEqual({
      ok: true, say: "You're booked. Thank you so much!",
      data: { result: "won", booking: {
        client: "Mrs. Alvarez", address: "214 Pine Street", start_at: "2026-12-10T13:00:00.000Z", end_at: "2026-12-10T17:00:00.000Z",
        notes: "Friendly dog named Biscuit. Needs help with breakfast and a medication reminder. Key is in the lockbox; the office gives the code. She prefers tea, not coffee.",
      } },
    });
    expect(h.status(id)).toBe("FILLED");
    const late = await registry.execute("accept_shift", {}, ctx("cg_rosa", "Rosa"));
    expect(late).toEqual({ ok: true, data: { result: "lost" }, say: "Thank you, but someone else just took it. Want me to note you're free later today?" });
    expect(JSON.stringify(late)).not.toContain("Pine");
  });

  it("never says booked while waiting for approval", async () => {
    const { registry, ctx } = await rig({ rules: [askFirst()] });
    const r = await registry.execute("accept_shift", {}, ctx("cg_minh", "Minh"));
    expect(r).toEqual({ ok: true, data: { result: "pending_approval" }, say: "I'll confirm with Dana and call you right back." });
  });

  it("B9: no output for an unbooked, pending or lost attempt carries the full address or post-accept notes", async () => {
    const { registry, ctx, h, id, repo } = await rig({ rules: [askFirst()] });
    const row = h.db.prepare("SELECT c.full_address AS a, c.notes_post_accept AS p FROM campaigns k JOIN shifts s ON s.id = k.shift_id JOIN clients c ON c.id = s.client_id WHERE k.id = ?").get(id) as { a: string; p: string };
    expect(row.a).toBeTruthy();
    expect(row.p).toBeTruthy();
    const leaks = (v: unknown) => { const t = JSON.stringify(v); return t.includes(row.a) || t.includes(row.p) || t.includes("Pine Street"); };
    const minh = h.attemptOf(id, "Minh");
    const rosa = h.attemptOf(id, "Rosa");
    // Not booked yet: details are withheld at the repo and in every tool output.
    expect(repo.bookingDetails("demo", minh)).toBeNull();
    expect(leaks(await registry.execute("accept_shift", {}, ctx("cg_minh", "Minh")))).toBe(false); // pending_approval
    expect(repo.bookingDetails("demo", minh)).toBeNull();
    expect(leaks(await registry.execute("accept_shift", {}, ctx("cg_minh", "Minh")))).toBe(false); // repeated while held
    expect(leaks(await registry.execute("accept_shift", {}, ctx("cg_rosa", "Rosa")))).toBe(false); // held for someone else
    expect(repo.bookingDetails("demo", rosa)).toBeNull();
    // Approved: only the winner gets them; the loser still does not.
    await h.coord.approve({ campaignId: id });
    expect(repo.bookingDetails("demo", minh)).not.toBeNull();
    expect(repo.bookingDetails("demo", rosa)).toBeNull();
    expect(leaks(await registry.execute("accept_shift", {}, ctx("cg_rosa", "Rosa")))).toBe(false); // lost
    expect(leaks(await registry.execute("decline_shift", { reason: null, availability_change: null }, ctx("cg_rosa", "Rosa")))).toBe(false);
    // The street (pre-accept) is fine to say; the winner's own result does carry the secrets.
    expect(leaks(await registry.execute("accept_shift", {}, ctx("cg_minh", "Minh")))).toBe(true);
  });

  it("refuses an offer that belongs to someone else, with no side effect", async () => {
    const { registry, ctx, h, id } = await rig();
    const before = h.events.forCampaign(id).length;
    const stolen = { ...ctx("cg_grace", "Grace"), attemptId: h.attemptOf(id, "Minh") };
    expect(await registry.execute("accept_shift", {}, stolen)).toMatchObject({ ok: false, error: "not_your_call" });
    expect(await registry.execute("decline_shift", { reason: "x", availability_change: null }, stolen)).toMatchObject({ ok: false, error: "not_your_call" });
    expect(await registry.execute("offer_partial", { start: "2026-12-10T09:00:00-05:00", end: "2026-12-10T12:00:00-05:00" }, stolen)).toMatchObject({ ok: false, error: "not_your_call" });
    expect(await registry.execute("opt_out_of_calls", {}, stolen)).toMatchObject({ ok: false, error: "not_your_call" });
    expect(await registry.execute("note_availability", { text: "free" }, stolen)).toMatchObject({ ok: false, error: "not_your_call" });
    expect(await registry.execute("accept_shift", {}, { ...ctx("cg_minh", "Minh"), attemptId: undefined })).toMatchObject({ ok: false, error: "no_attempt" });
    expect(await registry.execute("accept_shift", {}, { ...ctx("cg_minh", "Minh"), attemptId: "att_nope" })).toMatchObject({ ok: false, error: "not_your_call" });
    expect(h.status(id)).toBe("DIALING");
    expect(h.events.forCampaign(id)).toHaveLength(before);
    expect(h.db.prepare("SELECT calls_opt_in FROM caregivers WHERE id = 'cg_minh'").get()).toEqual({ calls_opt_in: 1 });
    expect(h.db.prepare("SELECT type FROM events WHERE type = 'availability.noted'").all()).toHaveLength(0);
  });

  it("decline_shift turns an availability change into a suggestion for the scheduler", async () => {
    const { registry, ctx, h, id } = await rig();
    const r = await registry.execute("decline_shift", { reason: "can't do mornings now", availability_change: { unavailable_windows: [{ start: "06:00", end: "12:00" }], until: "2027-03-01" } }, ctx("cg_minh", "Minh"));
    expect(r).toEqual({ ok: true, data: { declined: true, suggested_rule: true }, say: "No problem. I'll pass that on to Dana." });
    expect(h.coord.board(id).proposals[0]?.sentence).toBe("Don't offer Minh shifts between 06:00 and 12:00 until 2027-03-01.");
    const plain = await registry.execute("decline_shift", { reason: null, availability_change: null }, ctx("cg_rosa", "Rosa"));
    expect(plain).toMatchObject({ ok: true, say: "No problem, thanks for letting me know." });
  });

  it("zod rejects a malformed availability_change at the tool boundary, with no side effect", async () => {
    const { registry, ctx, h, id } = await rig();
    const before = h.events.forCampaign(id).length;
    const bad = [
      { unavailable_windows: [{ start: "06:00", end: "06:00" }], until: null },
      { unavailable_windows: [{ start: "6am", end: "12:00" }], until: null },
      { unavailable_windows: [], until: null },
      { unavailable_windows: [{ start: "06:00", end: "12:00" }], until: "2027-02-31" },
      { unavailable_windows: [{ start: "06:00", end: "12:00" }], until: "March" },
    ];
    for (const availability_change of bad) {
      expect(await registry.execute("decline_shift", { reason: null, availability_change }, ctx("cg_minh", "Minh"))).toMatchObject({ ok: false, error: "invalid_input" });
    }
    expect(h.events.forCampaign(id)).toHaveLength(before);
  });

  it("offer_partial records part of the shift and rejects times outside it", async () => {
    const { registry, ctx, h, id } = await rig();
    expect(await registry.execute("offer_partial", { start: "2026-12-10T12:00:00Z", end: "2026-12-10T15:00:00Z" }, ctx("cg_rosa", "Rosa")))
      .toMatchObject({ ok: false, error: "outside_shift", say: "That's outside this shift's hours." });
    expect(await registry.execute("offer_partial", { start: "2026-12-10T09:00:00-05:00", end: "2026-12-10T12:00:00-05:00" }, ctx("cg_rosa", "Rosa")))
      .toMatchObject({ ok: true, say: "Thanks. I'll pass that to Dana in case nobody can do the whole shift." });
    expect(h.coord.board(id).partialOffers.map((o) => [o.startAt, o.endAt])).toEqual([["2026-12-10T14:00:00.000Z", "2026-12-10T17:00:00.000Z"]]);
  });

  it("zod rejects offer_partial times without an offset or that are not times", async () => {
    const { registry, ctx, h, id } = await rig();
    const before = h.events.forCampaign(id).length;
    for (const input of [
      { start: "2026-12-10T09:00:00", end: "2026-12-10T12:00:00" },
      { start: "9am", end: "noon" },
      { start: "2026-12-10T09:00:00-05:00" },
      { start: "2026-12-10T09:00:00-05:00", end: "2026-12-10T12:00:00-05:00", extra: 1 },
    ]) {
      expect(await registry.execute("offer_partial", input, ctx("cg_rosa", "Rosa"))).toMatchObject({ ok: false, error: "invalid_input" });
    }
    expect(h.events.forCampaign(id)).toHaveLength(before);
  });

  it("offer_partial after the shift is taken says it is not open, honestly", async () => {
    const { registry, ctx, h, id } = await rig();
    await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") });
    expect(await registry.execute("offer_partial", { start: "2026-12-10T09:00:00-05:00", end: "2026-12-10T12:00:00-05:00" }, ctx("cg_rosa", "Rosa")))
      .toEqual({ ok: false, error: "not_open", retryable: false, say: "This shift isn't open anymore." });
  });

  it("opt_out_of_calls takes effect at once; note_availability leaves a note", async () => {
    const { registry, ctx, h } = await rig();
    expect(await registry.execute("opt_out_of_calls", {}, ctx("cg_rosa", "Rosa"))).toMatchObject({ ok: true, say: "Done. We won't call you about open shifts anymore." });
    expect(h.db.prepare("SELECT calls_opt_in FROM caregivers WHERE id = 'cg_rosa'").get()).toEqual({ calls_opt_in: 0 });
    expect(await registry.execute("note_availability", { text: "free after 2pm" }, ctx("cg_minh", "Minh"))).toMatchObject({ ok: true, say: "Noted, thanks." });
    expect(h.db.prepare("SELECT type FROM events WHERE type = 'availability.noted'").all()).toHaveLength(1);
  });

  it("note_availability is filed under the attempt's campaign", async () => {
    const { registry, ctx, h, id } = await rig();
    await registry.execute("note_availability", { text: "free after 2pm" }, ctx("cg_minh", "Minh"));
    expect(h.db.prepare("SELECT campaign_id FROM events WHERE type = 'availability.noted'").get()).toEqual({ campaign_id: id });
  });

  it("a held caregiver who declines hears a plain decline, and is not booked later", async () => {
    const { registry, ctx, h, id } = await rig({ rules: [askFirst("book")] });
    await registry.execute("accept_shift", {}, ctx("cg_minh", "Minh"));
    const r = await registry.execute("decline_shift", { reason: "changed my mind", availability_change: null }, ctx("cg_minh", "Minh"));
    expect(r).toEqual({ ok: true, data: { declined: true, suggested_rule: false }, say: "No problem, thanks for letting me know." });
    expect(await h.coord.approve({ campaignId: id })).toEqual({ kind: "no_hold" });
    expect(h.statusMatchesBoard(id).stored).toBe(h.statusMatchesBoard(id).folded);
  });

  it("a booked caregiver who declines is told they are booked and the scheduler is flagged", async () => {
    const { registry, ctx, h, id } = await rig();
    await registry.execute("accept_shift", {}, ctx("cg_minh", "Minh"));
    const r = await registry.execute("decline_shift", { reason: "can't", availability_change: null }, ctx("cg_minh", "Minh"));
    expect(r).toEqual({ ok: false, error: "already_booked", retryable: false, say: "You're already booked for this one. I've flagged it for Dana to follow up." });
    const b = h.coord.board(id);
    expect(b.flags.map((f) => f.text)).toEqual(["Minh says they can't make the shift they were booked for; Dana needs to follow up."]);
    expect(b.callerHears?.text).toBe("Minh is covering Mrs. Alvarez at 8 a.m. You're all set.");
    expect(h.db.prepare("SELECT status, assignee_id FROM shifts WHERE id = 'sh_lan_1'").get()).toMatchObject({ status: "covered", assignee_id: "cg_minh" });
    expect(h.statusMatchesBoard(id)).toEqual({ stored: "FILLED", folded: "FILLED" });
  });

  it("a yes on a lane the scheduler released is lost, and does not say someone else took it", async () => {
    const { registry, ctx, h, id } = await rig({ rules: [askFirst()] });
    await registry.execute("accept_shift", {}, ctx("cg_minh", "Minh"));
    await h.coord.reject({ campaignId: id, reason: "Minh is needed elsewhere" });
    const again = await registry.execute("accept_shift", {}, ctx("cg_minh", "Minh"));
    expect(again).toMatchObject({ ok: true, data: { result: "lost" } });
    expect((again as { say: string }).say).not.toContain("someone else");
    expect((again as { say: string }).say).not.toMatch(/booked/i);
  });

  describe("every coordinator outcome maps to an honest result", () => {
    const outcomes: [CandidateAcceptOutcome, string, string][] = [
      [{ kind: "won", bookingId: "b1", alreadyBooked: true }, "won", "You're booked. Thank you so much! Dana will go over the details with you."],
      [{ kind: "pending_approval", holdUntil: "2026-12-10T10:12:00Z", onTimeout: "keep_waiting", alreadyHeld: true, reasons: [] }, "pending_approval", "I'll confirm with Dana and call you right back."],
      [{ kind: "pending_approval", holdUntil: "2026-12-10T10:12:00Z", onTimeout: "book", alreadyHeld: false, reasons: ["overtime"] }, "pending_approval", "I'll confirm with Dana and call you right back."],
      [{ kind: "lost", winnerFirstName: "Rosa" }, "lost", "Thank you, but someone else just took it. Want me to note you're free later today?"],
      [{ kind: "lost", winnerFirstName: null }, "lost", "Thank you, but I can't book you for this one right now. Want me to note you're free later today?"],
      [{ kind: "ineligible", reasons: ["overlapping shift"] }, "cannot_book", "I'm sorry, I can't book you for this one after all. Dana can tell you more."],
      [{ kind: "closed", status: "CANCELLED" }, "no_longer_needed", "Good news: this shift isn't needed anymore. Thanks for picking up."],
      // Covered stopped the calls itself (a Try it limit, a restart): the shift is still open, so the line claims nothing about it.
      [{ kind: "stopped" }, "stopped", "I'm sorry, I have to stop here. Thanks for picking up."],
    ];
    for (const [out, result, say] of outcomes) {
      it(`${out.kind} -> ${result}`, async () => {
        const { ctx } = await rig();
        const actions: CandidateActions = { accept: async () => out, decline: vi.fn(), partial: vi.fn(), optOut: vi.fn() };
        const reg = new ToolRegistry(candidateTools({ actions }));
        const r = await reg.execute("accept_shift", {}, ctx("cg_minh", "Minh"));
        expect(r).toMatchObject({ ok: true, data: { result }, say });
      });
    }

    const declineOf = (d: DeclineResult) => async () => {
      const { ctx } = await rig();
      const actions: CandidateActions = { accept: vi.fn(), decline: async () => d, partial: vi.fn(), optOut: vi.fn() };
      return new ToolRegistry(candidateTools({ actions })).execute("decline_shift", { reason: null, availability_change: null }, ctx("cg_minh", "Minh"));
    };
    it("decline of a booked caregiver is refused: already_booked, never declined:true", async () => {
      expect(await declineOf({ result: "already_booked", recorded: false, laneState: "won", proposalId: null })()).toEqual({
        ok: false, error: "already_booked", retryable: false, say: "You're already booked for this one. I've flagged it for Dana to follow up.",
      });
    });
    it("decline on a decided lane only says thanks", async () => {
      expect(await declineOf({ result: "noted", recorded: false, laneState: "lost_race", proposalId: "pr_1" })()).toEqual({
        ok: true, data: { noted: true, suggested_rule: true }, say: "Thanks, noted.",
      });
    });
    it("decline that withdrew a hold is a plain decline", async () => {
      expect(await declineOf({ result: "hold_withdrawn", recorded: true, laneState: "held", proposalId: null })()).toEqual({
        ok: true, data: { declined: true, suggested_rule: false }, say: "No problem, thanks for letting me know.",
      });
    });

    it("a decline whose availability change was invalid does not claim it was passed on", async () => {
      const { ctx } = await rig();
      const actions: CandidateActions = { accept: vi.fn(), decline: async () => ({ result: "declined", recorded: true, laneState: "talking", proposalId: null }), partial: vi.fn(), optOut: vi.fn() };
      const reg = new ToolRegistry(candidateTools({ actions }));
      const r = await reg.execute("decline_shift", { reason: null, availability_change: { unavailable_windows: [{ start: "06:00", end: "12:00" }], until: null } }, ctx("cg_minh", "Minh"));
      expect(r).toEqual({ ok: true, data: { declined: true, suggested_rule: false }, say: "No problem, thanks for letting me know." });
    });

    it("a thrown coordinator error surfaces as internal_error, never as success", async () => {
      const { ctx } = await rig();
      const actions: CandidateActions = { accept: async () => { throw new Error("db down"); }, decline: vi.fn(), partial: vi.fn(), optOut: vi.fn() };
      const reg = new ToolRegistry(candidateTools({ actions }));
      expect(await reg.execute("accept_shift", {}, ctx("cg_minh", "Minh"))).toMatchObject({ ok: false, error: "internal_error" });
    });
  });
});
