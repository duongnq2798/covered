import { describe, expect, it, vi } from "vitest";
import { FollowupDispatcher } from "../../src/app/followups.js";
import { Repo } from "../../src/domain/repo.js";
import { schedulerNews } from "../../src/llm/prompts/scheduler.js";
import type { Rule } from "../../src/rules/catalog.js";
import { schedulerTools } from "../../src/tools/scheduler.js";
import { ToolRegistry } from "../../src/tools/registry.js";
import { answer, harness, TZ } from "../coordination/harness.js";
import { schedulerKit } from "../../src/app/kits/scheduler-kit.js";
import type { DialResult } from "../../src/telephony/dialer.js";
import type { FollowupLegHandlers } from "../../src/telephony/twilio-dialer.js";
import { sentenceCount } from "../../src/eval/contracts.js";
import { liveTestConfig } from "../support/twilio-driver.js";

/** Client, caregiver or shift-time details that must never be on a voicemail: "8 a.m.", "8:30", "08:00". */
const LEAK = /Alvarez|Minh|\d{1,2}(:\d{2})?\s?(a\.m\.|p\.m\.)|\b\d{1,2}:\d{2}\b/;
const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const askFirst: Rule = { id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 10, onTimeout: "keep_waiting" } };

async function held() {
  const h = harness({ scripts: { cg_minh: answer() }, rules: [askFirst] });
  const id = h.callout();
  await h.coord.start(id);
  await h.clock.advance(4000);
  await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") });
  return { h, id, repo: new Repo(h.db) };
}

const ctx = (h: ReturnType<typeof harness>, campaignId: string) => ({
  sandboxId: "demo", callId: "call_s", role: "scheduler" as const, personId: "st_dana", campaignId, now: () => h.clock.now(), repo: new Repo(h.db), requestEnd: () => {},
});

describe("scheduler call", () => {
  it("once a person answers, names the shift and asks one question about the hold", async () => {
    const { h, id } = await held();
    expect(schedulerNews({ scheduler: "Dana", board: h.coord.board(id), tz: TZ }))
      .toBe("Dana, it's about Mrs. Alvarez's 8 a.m. shift. Minh said yes and is waiting for your okay: shall I book Minh?");
  });

  it("approves the hold only on a matching, confirmed read-back", async () => {
    const { h, id } = await held();
    const tools = new ToolRegistry(schedulerTools({ coordinator: h.coord }));
    expect(await tools.execute("approve_pending", { caregiver_first_name: "Rosa", read_back_confirmed: true }, ctx(h, id))).toMatchObject({ ok: false, error: "name_mismatch" });
    expect(await tools.execute("approve_pending", { caregiver_first_name: "Minh", read_back_confirmed: false }, ctx(h, id))).toMatchObject({ ok: false, error: "not_confirmed" });
    expect(await tools.execute("approve_pending", { caregiver_first_name: "minh", read_back_confirmed: true }, ctx(h, id))).toMatchObject({ ok: true, data: { result: "won" } });
    expect(h.types(id)).toContain("shift.filled");
    expect(await tools.execute("approve_pending", { caregiver_first_name: "Minh", read_back_confirmed: true }, ctx(h, id))).toMatchObject({ ok: false, error: "nothing_pending" });
  });

  it("explains a decision from the board, and summarises the campaign", async () => {
    const { h, id } = await held();
    const tools = new ToolRegistry(schedulerTools({ coordinator: h.coord }));
    const why = await tools.execute("explain_decision", { first_name: "Minh" }, ctx(h, id));
    expect(why).toMatchObject({ ok: true });
    expect(JSON.stringify(why)).toMatch(/worked with Mrs\. Alvarez/);
    expect(await tools.execute("get_campaign_summary", {}, ctx(h, id))).toMatchObject({ ok: true, data: { status: "PENDING_APPROVAL", pending: "Minh" } });
  });

  it("is placed once per campaign, whatever planned it first", async () => {
    const { h, id, repo } = await held();
    const placed: number[] = [];
    const d = new FollowupDispatcher({
      db: h.db, repo, events: h.events, config: liveTestConfig(), clock: h.clock, log, boardOf: (c) => h.coord.board(c),
      dialer: { setFollowupHandlers: () => {}, leaveMessage: async () => {}, placeFollowup: async (i) => { placed.push(i.followupId); return { ok: true, callSid: "CAs" }; } },
    });
    for (const e of h.events.forCampaign(id)) await d.consider(e);
    await d.consider({ id: 90_010, sandboxId: "demo", campaignId: id, at: h.clock.now().toISOString(), type: "campaign.escalated", reason: "timer" });
    expect(placed).toHaveLength(1);
    expect(d.schedulerCall(placed[0]!)).toMatchObject({ role: "scheduler", personId: "st_dana", greeting: "Hi, this is Covered, the AI scheduling line for Northfield Home Care.", news: expect.stringMatching(/^Dana, it's about/) });
  });
});

class FakeDialer {
  placed: { followupId: number; to: string }[] = [];
  messages: string[] = [];
  handlers: FollowupLegHandlers | null = null;
  setFollowupHandlers(h: FollowupLegHandlers) { this.handlers = h; }
  async placeFollowup(i: { followupId: number; to: string }): Promise<DialResult> { this.placed.push({ followupId: i.followupId, to: i.to }); return { ok: true, callSid: "CAs" }; }
  async leaveMessage(_k: string, twiml: string) { this.messages.push(twiml); }
}

async function placedHold() {
  const { h, id, repo } = await held();
  const fd = new FakeDialer();
  const d = new FollowupDispatcher({ db: h.db, repo, events: h.events, config: liveTestConfig(), clock: h.clock, log, boardOf: (c) => h.coord.board(c), dialer: fd });
  for (const e of h.events.forCampaign(id)) await d.consider(e);
  return { h, id, repo, fd, d, fid: fd.placed[0]!.followupId };
}

describe("scheduler call: planning, voicemail, gating", () => {
  it("is not planned for a caller's own scheduler request, and speaks the spend-ceiling reason plainly", async () => {
    const { h, id, repo } = await held();
    const fd = new FakeDialer();
    const d = new FollowupDispatcher({ db: h.db, repo, events: h.events, config: liveTestConfig(), clock: h.clock, log, boardOf: (c) => h.coord.board(c), dialer: fd });
    await d.consider({ id: 90_020, sandboxId: "demo", campaignId: id, at: h.clock.now().toISOString(), type: "campaign.escalated", reason: "request" });
    expect(fd.placed).toHaveLength(0);
    const board = { ...h.coord.board(id), pending: null, escalation: { reason: "spend_ceiling" as const, at: "x" } };
    const line = schedulerNews({ scheduler: "Dana", board, tz: TZ })!;
    expect(line).toMatch(/^Dana, it's about Mrs\. Alvarez's 8 a\.m\. shift\./);
    expect(line).toMatch(/calling limit/);
    expect(sentenceCount(line)).toBeLessThanOrEqual(2);
  });

  it("computes the opening once per leg: the relay session is seeded with what the TwiML route gave Twilio", async () => {
    const { h, id, repo } = await held();
    const fd = new FakeDialer();
    let reads = 0;
    const d = new FollowupDispatcher({ db: h.db, repo, events: h.events, config: liveTestConfig(), clock: h.clock, log, dialer: fd, boardOf: (c) => { reads++; return h.coord.board(c); } });
    for (const e of h.events.forCampaign(id)) await d.consider(e);
    const fid = fd.placed[0]!.followupId;
    reads = 0; // placing the call reads the board too (is the campaign still open?); the opening is what is counted
    const spoken = d.schedulerCall(fid); // the TwiML route, when Twilio fetches the leg's TwiML
    expect(spoken).not.toBeNull();
    const kit = schedulerKit({ dispatcher: d, coordinator: h.coord, repo, config: liveTestConfig(), now: () => h.clock.now() });
    const s = kit.open({ id: "call_s", followupId: fid, role: "scheduler", sandboxId: "demo" } as never, {} as never)!;
    expect(s.greeting).toBe(spoken!.greeting);
    expect(s.context).toContain(spoken!.news);
    expect(reads).toBe(1);
    await fd.handlers!.ended(fid, "completed", 30);
    expect(d.schedulerCall(fid)).toBeNull(); // the leg is over: nothing is served from the old opening
  });

  it("serves no opening (and frees the slot) when the campaign ended before the call connected", async () => {
    const { h, id, fid, d } = await placedHold();
    await h.coord.approve({ campaignId: id });
    expect(d.schedulerCall(fid)).toBeNull();
    expect(d.row(fid)?.status).toBe("skipped");
  });

  it("after a restart, places no scheduler call for a campaign that has already ended", async () => {
    const { h, id, repo } = await held();
    const first = new FakeDialer();
    first.placeFollowup = async () => ({ ok: false, error: "twilio_500" });
    const before = new FollowupDispatcher({ db: h.db, repo, events: h.events, config: liveTestConfig(), clock: h.clock, log, boardOf: (c) => h.coord.board(c), dialer: first });
    for (const e of h.events.forCampaign(id)) await before.consider(e);
    h.db.prepare("UPDATE followups SET status = 'planned' WHERE kind = 'scheduler'").run(); // the process died before dialing
    await h.coord.approve({ campaignId: id }); // approved on the Board while the process was down
    expect(h.coord.board(id).status).toBe("FILLED");
    const fd = new FakeDialer();
    const after = new FollowupDispatcher({ db: h.db, repo, events: h.events, config: liveTestConfig(), clock: h.clock, log, boardOf: (c) => h.coord.board(c), dialer: fd });
    await after.recover();
    expect(fd.placed.filter((p) => p.to === "+15550100009")).toEqual([]);
    expect(h.db.prepare("SELECT status FROM followups WHERE kind = 'scheduler'").all()).toEqual([{ status: "skipped" }]);
  });

  it("a call that connects with nothing to say gets one short polite line, AI first, naming nobody", async () => {
    const { h, id, fid, d } = await placedHold();
    expect(d.schedulerFarewell(fid)).toBeNull(); // still owed: the call has something to say
    await h.coord.approve({ campaignId: id });
    expect(d.schedulerCall(fid)).toBeNull();
    const line = d.schedulerFarewell(fid)!;
    expect(line).toBe("Hi, this is Covered, the AI scheduling line for Northfield Home Care. Nothing needs you right now, so I'll let you go.");
    expect(sentenceCount(line)).toBeLessThanOrEqual(2);
    expect(line).not.toMatch(LEAK);
    expect(line).not.toMatch(/Dana/);
  });

  it("leaves a non-identifying voicemail for the scheduler", async () => {
    const { fd, fid } = await placedHold();
    await fd.handlers!.answered(fid, "machine");
    expect(fd.messages[0]).toContain("this is Covered, the AI scheduling line");
    expect(fd.messages[0]).not.toMatch(LEAK);
  });

  it("never runs a tool on voicemail audio, speaks one filler while AMD is slow, and refuses another sandbox's call", async () => {
    const { h, id, repo, fd, d, fid } = await placedHold();
    const kit = schedulerKit({ dispatcher: d, coordinator: h.coord, repo, config: liveTestConfig(), now: () => h.clock.now(), fillerAfterMs: 20, verdictMs: 1000 });
    expect(kit.open({ followupId: fid, role: "scheduler", sandboxId: "other" } as never, {} as never)).toBeNull();
    const run = vi.fn(async () => {});
    const engine = { handleUtterance: run, dispose: vi.fn() } as never;
    const said: string[] = [];
    const s = kit.open({ followupId: fid, role: "scheduler", sandboxId: "demo" } as never, {} as never)!;
    expect(s.campaignId).toBe(id);
    await s.bound!(engine, { say: (t: string) => { said.push(t); } } as never);
    const slow = (engine as { handleUtterance(t: string): Promise<void> }).handleUtterance("yes book Minh");
    await new Promise((r) => setTimeout(r, 60));
    expect(said).toEqual(["One moment."]);
    await fd.handlers!.answered(fid, "machine");
    await slow;
    expect(run).not.toHaveBeenCalled();
    expect(h.types(id)).not.toContain("shift.filled");
  });
});

describe("scheduler call: the ask waits for the AMD verdict (ruling I2)", () => {
  async function bound() {
    const { h, id, repo, fd, d, fid } = await placedHold();
    const kit = schedulerKit({ dispatcher: d, coordinator: h.coord, repo, config: liveTestConfig(), now: () => h.clock.now(), fillerAfterMs: 5000, verdictMs: 5000 });
    d.schedulerCall(fid); // the TwiML route
    const s = kit.open({ id: "call_s", followupId: fid, role: "scheduler", sandboxId: "demo" } as never, {} as never)!;
    const speakLine = vi.fn();
    await s.bound!({ handleUtterance: vi.fn(async () => {}), dispose: vi.fn(), speakLine } as never, { say: () => {} } as never);
    return { h, id, fd, fid, s, speakLine };
  }

  it("the greeting names nobody", async () => {
    const { s } = await bound();
    expect(s.greeting).toBe("Hi, this is Covered, the AI scheduling line for Northfield Home Care.");
    expect(s.greeting).not.toMatch(LEAK);
    expect(s.greeting).not.toMatch(/Dana/);
  });

  it("a machine verdict never produces the ask", async () => {
    const { fd, fid, speakLine } = await bound();
    await fd.handlers!.answered(fid, "machine");
    await new Promise((r) => setTimeout(r, 10));
    expect(speakLine).not.toHaveBeenCalled();
  });

  it("a human verdict produces the ask once", async () => {
    const { fd, fid, speakLine } = await bound();
    await fd.handlers!.answered(fid, "human");
    await fd.handlers!.answered(fid, "human");
    await new Promise((r) => setTimeout(r, 10));
    expect(speakLine.mock.calls).toEqual([["Dana, it's about Mrs. Alvarez's 8 a.m. shift. Minh said yes and is waiting for your okay: shall I book Minh?"]]);
  });
});

describe("test guards catch bad lines", () => {
  it("flags times and counts sentences the way the spoken-line contract does", () => {
    for (const bad of ["Hi, about the 8 a.m. shift.", "Call at 8:30 please.", "Shift at 08:00.", "It is for Mrs. Alvarez."]) expect(bad).toMatch(LEAK);
    expect("Hi Dana, this is Covered, the AI scheduling line for Northfield Home Care. A shift needs you; it's on the board.").not.toMatch(LEAK);
    expect(sentenceCount("One. Two. Three.")).toBe(3);
    expect(sentenceCount("Hi, about Mrs. Alvarez's 8 a.m. shift. Shall I book Minh?")).toBe(2);
  });
});

describe("scheduler call: slot, and approval of the right person", () => {
  it("does not claim the shift is the scheduler's when the hold went before the answer, and frees the slot for a real escalation", async () => {
    const { h, id, fd, d, fid } = await placedHold();
    await h.coord.reject({ campaignId: id, reason: "test" });
    expect(h.coord.board(id).pending).toBeNull();
    expect(d.schedulerCall(fid)).toBeNull();
    expect(d.row(fid)?.status).toBe("skipped");
    expect(fd.placed).toHaveLength(1);
    await d.consider({ id: 90_030, sandboxId: "demo", campaignId: id, at: h.clock.now().toISOString(), type: "campaign.escalated", reason: "timer" });
    expect(fd.placed).toHaveLength(2);
    expect(fd.placed[1]!.followupId).toBe(90_030);
    expect(h.db.prepare("SELECT COUNT(*) AS n FROM followups WHERE campaign_id = ? AND kind = 'scheduler'").get(id)).toEqual({ n: 1 });
  });

  it("refuses to book someone other than the person read back, even with the same first name", async () => {
    const { h, id } = await held();
    const swapped = { value: false };
    const coordinator = {
      approve: h.coord.approve.bind(h.coord) as typeof h.coord.approve,
      board: (c: string) => {
        const b = h.coord.board(c);
        return swapped.value && b.pending ? { ...b, pending: { ...b.pending, caregiverId: "cg_minh2" } } : b;
      },
    };
    const tools = new ToolRegistry(schedulerTools({ coordinator }));
    expect(await tools.execute("approve_pending", { caregiver_first_name: "Minh", read_back_confirmed: false }, ctx(h, id))).toMatchObject({ error: "not_confirmed" });
    // The hold changes between the read-back and the yes: another caregiver, also called Minh, is now held.
    h.db.prepare("INSERT INTO caregivers (id, sandbox_id, first_name, phone) VALUES ('cg_minh2', 'demo', 'Minh', '+15550100099')").run();
    swapped.value = true;
    const out = await tools.execute("approve_pending", { caregiver_first_name: "Minh", read_back_confirmed: true }, ctx(h, id));
    expect(out).toMatchObject({ ok: false, error: "hold_changed" });
    expect(JSON.stringify(out)).toMatch(/different caregiver, also named Minh/);
    expect(h.types(id)).not.toContain("shift.filled");
    // The coordinator refuses too when the board the tool read was stale.
    swapped.value = false;
    h.db.prepare("UPDATE campaigns SET held_for = 'cg_minh2' WHERE id = ?").run(id);
    expect(await h.coord.approve({ campaignId: id, expectedCaregiverId: "cg_minh" })).toEqual({ kind: "hold_changed" });
    expect(await h.coord.approve({ campaignId: id, expectedCaregiverId: "cg_minh2" })).not.toEqual({ kind: "hold_changed" });
  });

  it("refuses an approval with no read-back and a hold that is gone", async () => {
    const { h, id } = await held();
    const tools = new ToolRegistry(schedulerTools({ coordinator: h.coord }));
    expect(await tools.execute("approve_pending", { caregiver_first_name: "Minh", read_back_confirmed: true }, ctx(h, id))).toMatchObject({ error: "not_confirmed" });
    await tools.execute("approve_pending", { caregiver_first_name: "Minh", read_back_confirmed: false }, ctx(h, id));
    await h.coord.reject({ campaignId: id, reason: "no" });
    expect(await tools.execute("approve_pending", { caregiver_first_name: "Minh", read_back_confirmed: true }, ctx(h, id))).toMatchObject({ error: "nothing_pending" });
    expect(h.types(id)).not.toContain("shift.filled");
  });
});
