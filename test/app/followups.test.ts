import { describe, expect, it, vi } from "vitest";
import { FollowupDispatcher } from "../../src/app/followups.js";
import { Repo } from "../../src/domain/repo.js";
import { followupKit } from "../../src/app/kits/followup-kit.js";
import { followupNews } from "../../src/llm/prompts/followup.js";
import type { DialResult } from "../../src/telephony/dialer.js";
import type { FollowupLegHandlers } from "../../src/telephony/twilio-dialer.js";
import { answer, harness } from "../coordination/harness.js";
import { liveTestConfig } from "../support/twilio-driver.js";

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

class FakeFollowupDialer {
  placed: { followupId: number; to: string }[] = [];
  messages: string[] = [];
  handlers: FollowupLegHandlers | null = null;
  next: DialResult[] = [];
  setFollowupHandlers(h: FollowupLegHandlers) { this.handlers = h; }
  async placeFollowup(i: { followupId: number; to: string }): Promise<DialResult> {
    const r = this.next.shift() ?? { ok: true, callSid: `CA${i.followupId}` };
    if (r.ok) this.placed.push({ followupId: i.followupId, to: i.to });
    return r;
  }
  async leaveMessage(_k: string, twiml: string) { this.messages.push(twiml); }
}

async function filledWithCallback() {
  const h = harness({ scripts: { cg_minh: answer() } });
  const id = h.callout();
  h.db.prepare("UPDATE campaigns SET followup_preference = 'callback' WHERE id = ?").run(id);
  await h.coord.start(id);
  await h.clock.advance(4000);
  await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") });
  await h.coord.idle();
  return { h, id };
}

function dispatcher(h: ReturnType<typeof harness>, dialer = new FakeFollowupDialer(), extra: { retryMs?: number; skipSandbox?: (sandboxId: string) => boolean } = {}) {
  const d = new FollowupDispatcher({ db: h.db, repo: new Repo(h.db), events: h.events, dialer, config: liveTestConfig(), clock: h.clock, log, ...extra });
  return { d, dialer };
}

describe("follow-up wording", () => {
  it("the news is said once a person answers: two sentences at most, the person's name, never why someone is absent", () => {
    expect(followupNews({ kind: "family", toName: "Sofia", line: "Lan can't make it today, so Minh will be with Mrs. Alvarez at 8 a.m." }))
      .toBe("Sofia, Lan can't make it today, so Minh will be with Mrs. Alvarez at 8 a.m.");
    expect(followupNews({ kind: "callback", toName: "Lan", line: "Good news: Minh is covering Mrs. Alvarez at 8 a.m. You're all set." }))
      .toBe("I'm calling you back, Lan. Good news: Minh is covering Mrs. Alvarez at 8 a.m.");
    expect(followupNews({ kind: "hold_released", toName: "Minh", line: "Thanks for saying yes, Minh. Mrs. Alvarez's shift won't go ahead with you after all, so you're free." }))
      .toBe("I'm calling you back, Minh. Mrs. Alvarez's shift won't go ahead with you after all, so you're free.");
    expect(followupNews({ kind: "replacement", toName: "Minh", line: "Good news, Minh: Dana confirmed it, so you're booked for Mrs. Alvarez today at 8 a.m." }))
      .toBe("I'm calling you back. Good news, Minh: Dana confirmed it, so you're booked for Mrs. Alvarez today at 8 a.m.");
  });
});

/** A stand-in engine: records what the gate lets through and what it speaks. */
function fakeEngine() {
  const run = vi.fn(async (_text: string) => {});
  const speakLine = vi.fn();
  return { run, speakLine, engine: { handleUtterance: run, dispose: vi.fn(), speakLine } as never };
}

describe("follow-up legs: the news waits for the AMD verdict (ruling I2)", () => {
  async function placed() {
    const { h, id } = await filledWithCallback();
    const fd = new FakeFollowupDialer();
    const { d } = dispatcher(h, fd);
    for (const e of h.events.forCampaign(id)) await d.consider(e);
    const family = (h.db.prepare("SELECT event_id FROM followups WHERE kind = 'family'").get() as { event_id: number }).event_id;
    const info = d.opening(family)!;
    const kit = followupKit({ dispatcher: d, config: liveTestConfig(), fillerAfterMs: 5000, verdictMs: 5000 });
    const s = kit.open({ followupId: family, role: "family" } as never, {} as never)!;
    return { h, d, fd, family, info, s };
  }

  it("the greeting names nobody; the news carries the names", async () => {
    const { info, s } = await placed();
    expect(info.greeting).toBe("Hi, this is Covered, the AI scheduling line for Northfield Home Care.");
    expect(s.greeting).toBe(info.greeting);
    expect(info.news).toBe("Sofia, Lan can't make it today, so Minh will be with Mrs. Alvarez at 8 a.m.");
  });

  it("a machine verdict after the greeting never produces the news", async () => {
    const { fd, family, s } = await placed();
    const e = fakeEngine();
    await s.bound!(e.engine, { say: () => {} } as never);
    await fd.handlers!.answered(family, "machine");
    await new Promise((r) => setTimeout(r, 10));
    expect(e.speakLine).not.toHaveBeenCalled();
  });

  it("a human verdict produces the news once, before the person's words run", async () => {
    const { fd, family, s } = await placed();
    const e = fakeEngine();
    const order: string[] = [];
    e.speakLine.mockImplementation((line: string) => { order.push(`news: ${line}`); });
    e.run.mockImplementation(async (t: string) => { order.push(`run: ${t}`); });
    await s.bound!(e.engine, { say: () => {} } as never);
    const heard = (e.engine as { handleUtterance(t: string): Promise<void> }).handleUtterance("Hello?");
    await fd.handlers!.answered(family, "human");
    await fd.handlers!.answered(family, "human");
    await heard;
    expect(order).toEqual(["news: Sofia, Lan can't make it today, so Minh will be with Mrs. Alvarez at 8 a.m.", "run: Hello?"]);
  });
});

describe("FollowupDispatcher", () => {
  it("places the family and callback calls once each, even when the events are seen again", async () => {
    const { h, id } = await filledWithCallback();
    const { d, dialer } = dispatcher(h);
    for (const e of h.events.forCampaign(id)) await d.consider(e);
    for (const e of h.events.forCampaign(id)) await d.consider(e);
    expect(dialer.placed.map((p) => p.to).sort()).toEqual(["+15550100001", "+15550100040"]);
    const rows = h.db.prepare("SELECT kind, to_name, status FROM followups ORDER BY kind").all();
    expect(rows).toEqual([{ kind: "callback", to_name: "Lan", status: "dialing" }, { kind: "family", to_name: "Sofia", status: "dialing" }]);
    const family = h.db.prepare("SELECT event_id FROM followups WHERE kind = 'family'").get() as { event_id: number };
    expect(d.opening(family.event_id))
      .toMatchObject({ role: "family", personId: null, greeting: "Hi, this is Covered, the AI scheduling line for Northfield Home Care.", news: expect.stringMatching(/^Sofia, Lan can't make it/) });
  });

  it("never plans or places a follow-up in a sandbox it skips (a Try it run never reaches the carrier), even after a restart", async () => {
    const { h, id } = await filledWithCallback();
    const { d, dialer } = dispatcher(h, new FakeFollowupDialer(), { skipSandbox: (sb) => sb === "demo" });
    for (const e of h.events.forCampaign(id)) await d.consider(e);
    expect(dialer.placed).toEqual([]);
    expect(h.db.prepare("SELECT COUNT(*) AS n FROM followups").get()).toEqual({ n: 0 });
    // A row owed from before (planned by a process that did not skip it) is skipped, never dialed, on recovery.
    const { d: before } = dispatcher(h, Object.assign(new FakeFollowupDialer(), { next: [{ ok: false, error: "twilio_500" }, { ok: false, error: "twilio_500" }] }));
    for (const e of h.events.forCampaign(id)) await before.consider(e);
    h.db.prepare("UPDATE followups SET status = 'planned'").run();
    const fresh = dispatcher(h, new FakeFollowupDialer(), { skipSandbox: (sb) => sb === "demo" });
    await fresh.d.recover();
    expect(fresh.dialer.placed).toEqual([]);
    expect(h.db.prepare("SELECT DISTINCT status FROM followups").all()).toEqual([{ status: "skipped" }]);
  });

  it("skips opted-out caregivers for replacement and hold-released calls (Review Focus 4), but honours a callback requested after an older opt-out", async () => {
    const { h, id } = await filledWithCallback();
    const dayBefore = new Date(h.clock.now().getTime() - 86_400_000).toISOString();
    h.db.prepare("UPDATE caregivers SET calls_opt_in = 0, opted_out_at = ? WHERE id IN ('cg_lan', 'cg_grace')").run(dayBefore);
    const { d, dialer } = dispatcher(h);
    const at = h.clock.now().toISOString();
    const planned = (eid: number, kind: "replacement" | "hold_released", toId: string, to: string) =>
      ({ id: eid, sandboxId: "demo", campaignId: id, at, type: "followup.planned", kind, to, toId, line: "Thanks for saying yes, Grace. x." }) as const;
    await d.consider(planned(90_001, "hold_released", "cg_grace", "Grace"));
    for (const e of h.events.forCampaign(id)) await d.consider(e);
    expect(h.db.prepare("SELECT status FROM followups WHERE event_id = 90001").get()).toEqual({ status: "skipped" });
    // Lan opted out long ago but asked for this callback in this very call: the later wish wins.
    expect(dialer.placed.map((p) => p.to)).toContain("+15550100001");
  });

  it("recover places each unconsumed follow-up once after a restart and expires stale ones (Review Focus 5)", async () => {
    const { h, id } = await filledWithCallback();
    const first = dispatcher(h, Object.assign(new FakeFollowupDialer(), { next: [{ ok: false, error: "twilio_500" }, { ok: false, error: "twilio_500" }] }));
    for (const e of h.events.forCampaign(id)) await first.d.consider(e);
    h.db.prepare("UPDATE followups SET status = 'planned'").run(); // as if the process died before dialing
    const fresh = dispatcher(h);
    await fresh.d.recover();
    await fresh.d.recover();
    expect(fresh.dialer.placed).toHaveLength(2);
    h.db.prepare("UPDATE followups SET status = 'planned', created_at = '2026-12-10T09:00:00.000Z'").run();
    const late = dispatcher(h);
    await late.d.recover();
    expect(late.dialer.placed).toHaveLength(0);
    expect(h.db.prepare("SELECT DISTINCT status FROM followups").all()).toEqual([{ status: "expired" }]);
  });

  it("waits until the caller has hung up before ringing them back (live run 2026-12-17: the callback rang Lan's phone while she was still on her call-out)", async () => {
    const { h, id } = await filledWithCallback();
    h.db.prepare(`INSERT INTO calls (id, sandbox_id, call_sid, role, direction, person_id, from_number, to_number, started_at)
      VALUES ('call_lan_in', 'demo', 'CAin', 'callout', 'inbound', 'cg_lan', '+15550100001', '+15550000000', ?)`).run(h.clock.now().toISOString());
    const { d, dialer } = dispatcher(h, new FakeFollowupDialer(), { retryMs: 1000 });
    d.start();
    for (const e of h.events.forCampaign(id)) await d.consider(e);
    expect(dialer.placed.map((p) => p.to)).toEqual(["+15550100040"]);
    const cb = h.db.prepare("SELECT status FROM followups WHERE kind = 'callback'").get() as { status: string };
    expect(cb.status).toBe("planned");
    await h.clock.advance(3000);
    expect(dialer.placed).toHaveLength(1);
    h.db.prepare("UPDATE calls SET ended_at = ? WHERE id = 'call_lan_in'").run(h.clock.now().toISOString());
    await h.clock.advance(4000);
    expect(dialer.placed.map((p) => p.to).sort()).toEqual(["+15550100001", "+15550100040"]);
    d.stop();
  });

  it("retries a follow-up the leg cap refused, and leaves a voicemail when a machine answers", async () => {
    const { h, id } = await filledWithCallback();
    const fd = Object.assign(new FakeFollowupDialer(), { next: [{ ok: false, error: "cap" } as DialResult] });
    const { d } = dispatcher(h, fd, { retryMs: 1000 });
    d.start();
    for (const e of h.events.forCampaign(id)) await d.consider(e);
    expect(fd.placed).toHaveLength(1);
    await h.clock.advance(1000);
    expect(fd.placed).toHaveLength(2);
    const fid = fd.placed[0]!.followupId;
    await fd.handlers!.answered(fid, "machine");
    expect(fd.messages[0]).toContain("this is Covered, the AI scheduling line");
    expect(fd.messages[0]).not.toContain("Alvarez");
    expect(fd.messages[0]).not.toMatch(/\d\s?(a\.m\.|p\.m\.)|Lan|Minh|Sofia/);
    await fd.handlers!.ended(fid, "completed", 20);
    expect(d.row(fid)?.status).toBe("no_answer");
    d.stop();
  });

  it("says a replacement call is planned, for the approve route's `notifying`", async () => {
    const { h, id } = await filledWithCallback();
    const { d } = dispatcher(h);
    expect(d.hasReplacement(id)).toBe(false);
    await d.consider({ id: 90_002, sandboxId: "demo", campaignId: id, at: h.clock.now().toISOString(), type: "followup.planned", kind: "replacement", to: "Minh", toId: "cg_minh", line: "Good news, Minh: Dana confirmed it, so you're booked for Mrs. Alvarez today at 8 a.m." });
    expect(d.hasReplacement(id)).toBe(true);
  });

  it("never counts a voicemail greeting as the person hearing the news", async () => {
    const { h, id } = await filledWithCallback();
    const fd = new FakeFollowupDialer();
    const { d } = dispatcher(h, fd);
    for (const e of h.events.forCampaign(id)) await d.consider(e);
    const fid = fd.placed[0]!.followupId;
    const pending = d.whenVerdict(fid);
    await fd.handlers!.answered(fid, "machine");
    expect(await pending).toBe("machine");
    d.heard(fid); // confirm_heard fired on the greeting
    expect(d.row(fid)?.status).toBe("dialing");
    const other = fd.placed[1]!.followupId;
    await fd.handlers!.answered(other, "human");
    expect(await d.whenVerdict(other)).toBe("human");
    d.heard(other);
    expect(d.row(other)?.status).toBe("done");
  });

  it("re-checks consent right before a retry dial and never resolves another sandbox's person", async () => {
    const { h, id } = await filledWithCallback();
    const at = h.clock.now().toISOString();
    const fd = Object.assign(new FakeFollowupDialer(), { next: [{ ok: false, error: "cap" } as DialResult] });
    const { d } = dispatcher(h, fd, { retryMs: 1000 });
    d.start();
    await d.consider({ id: 91_001, sandboxId: "demo", campaignId: id, at, type: "followup.planned", kind: "replacement", to: "Grace", toId: "cg_grace", line: "Good news, Grace: you're booked. x." });
    expect(fd.placed).toHaveLength(0); // refused by the cap, retry pending
    h.db.prepare("UPDATE caregivers SET calls_opt_in = 0, opted_out_at = ? WHERE id = 'cg_grace'").run(at);
    await h.clock.advance(1000);
    expect(fd.placed).toHaveLength(0);
    expect(h.db.prepare("SELECT status FROM followups WHERE event_id = 91001").get()).toEqual({ status: "skipped" });
    // a row whose sandbox does not own the person gets no call
    h.db.prepare("INSERT INTO sandboxes (id, kind, created_at) SELECT 'other', kind, created_at FROM sandboxes WHERE id = 'demo'").run();
    h.db.prepare("UPDATE followups SET sandbox_id = 'other', status = 'planned' WHERE event_id = 91001").run();
    h.db.prepare("UPDATE caregivers SET calls_opt_in = 1, opted_out_at = NULL WHERE id = 'cg_grace'").run();
    await d.recover();
    expect(fd.placed.some((p) => p.followupId === 91_001)).toBe(false);
    expect(h.db.prepare("SELECT status FROM followups WHERE event_id = 91001").get()).toEqual({ status: "skipped" });
    d.stop();
  });

  it("speaks one filler when the AMD verdict is slow, and stays silent after a machine verdict", async () => {
    const { h, id } = await filledWithCallback();
    const fd = new FakeFollowupDialer();
    const { d } = dispatcher(h, fd);
    for (const e of h.events.forCampaign(id)) await d.consider(e);
    const fid = fd.placed[0]!.followupId;
    const said: string[] = [];
    const kit = followupKit({ dispatcher: d, config: liveTestConfig(), fillerAfterMs: 20, verdictMs: 1000 });
    const engine = { handleUtterance: vi.fn(async () => {}), dispose: vi.fn() } as never;
    const s = kit.open({ followupId: fid, role: "family" } as never, {} as never)!;
    await s.bound!(engine, { say: (t: string) => { said.push(t); } } as never);
    const slow = (engine as { handleUtterance(t: string): Promise<void> }).handleUtterance("hello");
    await new Promise((r) => setTimeout(r, 60));
    expect(said).toEqual(["One moment."]);
    await fd.handlers!.answered(fid, "machine");
    await slow;
    expect(said).toHaveLength(1);
  });

  it("skips a callback whose caregiver opts out at or after asking for it", async () => {
    const { h, id } = await filledWithCallback();
    const fd = new FakeFollowupDialer();
    const { d } = dispatcher(h, fd);
    h.db.prepare("UPDATE caregivers SET calls_opt_in = 0, opted_out_at = ? WHERE id = 'cg_lan'").run(h.clock.now().toISOString());
    for (const e of h.events.forCampaign(id)) await d.consider(e);
    expect(h.db.prepare("SELECT status FROM followups WHERE kind = 'callback'").get()).toEqual({ status: "skipped" });
    expect(fd.placed.map((p) => p.to)).toEqual(["+15550100040"]); // only the family call
  });
});
