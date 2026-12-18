import { describe, expect, it, vi } from "vitest";
import { ManualClock } from "../../src/coordination/clock.js";
import { FakeDialer } from "../../src/telephony/fake-dialer.js";
import { RoutingDialer } from "../../src/telephony/routing-dialer.js";
import type { DialRequest } from "../../src/telephony/dialer.js";

const req = (attemptId: string, sandboxId: string): DialRequest => ({ attemptId, campaignId: "c", sandboxId, caregiverId: "cg", to: "+15550100002", ringTimeoutSeconds: 25, playedByAi: false });

describe("FakeDialer.pickUp", () => {
  it("answers a ringing leg and its no_answer timer never fires", async () => {
    const clock = new ManualClock(new Date("2026-12-12T10:00:00Z"));
    const d = new FakeDialer({ clock, script: () => ({ kind: "no_answer" }) });
    const ended = vi.fn(), answered = vi.fn();
    d.setHandlers({ ringing: () => {}, answered, ended });
    await d.dial(req("a1", "run"));
    expect(await d.pickUp("a1", "human")).toBe(true);
    await clock.advance(60_000);
    expect(answered).toHaveBeenCalledTimes(1);
    expect(answered).toHaveBeenCalledWith("a1", "human");
    expect(ended).not.toHaveBeenCalled();
    expect(await d.pickUp("a1", "human")).toBe(false); // already answered
    expect(await d.pickUp("nope", "human")).toBe(false);
  });

  it("a later hangup completes an answered leg normally", async () => {
    const clock = new ManualClock(new Date("2026-12-12T10:00:00Z"));
    const d = new FakeDialer({ clock, script: () => ({ kind: "no_answer" }) });
    const ended = vi.fn();
    d.setHandlers({ ringing: () => {}, answered: () => {}, ended });
    await d.dial(req("a1", "run"));
    await d.pickUp("a1", "human");
    await d.hangup("a1");
    await clock.advance(1);
    expect(ended).toHaveBeenCalledWith("a1", "completed");
  });

  it("refuses a leg whose ring timed out", async () => {
    const clock = new ManualClock(new Date("2026-12-12T10:00:00Z"));
    const d = new FakeDialer({ clock, script: () => ({ kind: "no_answer" }) });
    d.setHandlers({ ringing: () => {}, answered: () => {}, ended: () => {} });
    await d.dial(req("a1", "run"));
    await clock.advance(25_000);
    expect(await d.pickUp("a1", "human")).toBe(false);
  });
});

describe("RoutingDialer", () => {
  it("sends judge sandboxes to the judge dialer, the rest to the other, and hangs up where it dialed", async () => {
    const judge = { setHandlers: vi.fn(), dial: vi.fn(async () => ({ ok: true as const, callSid: "J" })), hangup: vi.fn(async () => {}) };
    const other = { setHandlers: vi.fn(), dial: vi.fn(async () => ({ ok: true as const, callSid: "T" })), hangup: vi.fn(async () => {}) };
    const r = new RoutingDialer({ judge, other, isJudge: (sb) => sb.startsWith("run_") });
    const h = { ringing: () => {}, answered: () => {}, ended: () => {} };
    r.setHandlers(h);
    expect(judge.setHandlers).toHaveBeenCalledWith(h);
    expect(other.setHandlers).toHaveBeenCalledWith(h);
    await r.dial(req("a1", "run_x"));
    await r.dial(req("a2", "demo"));
    expect(judge.dial).toHaveBeenCalledTimes(1);
    expect(other.dial).toHaveBeenCalledTimes(1);
    await r.hangup("a1");
    await r.hangup("a2");
    expect(judge.hangup).toHaveBeenCalledWith("a1");
    expect(other.hangup).toHaveBeenCalledWith("a2");
  });
});

describe("RoutingDialer: what it remembers of a leg", () => {
  const dialers = () => ({
    judge: { setHandlers: vi.fn(), dial: vi.fn(async () => ({ ok: true as const, callSid: "J" })), hangup: vi.fn(async () => {}) },
    other: { setHandlers: vi.fn(), dial: vi.fn(async () => ({ ok: true as const, callSid: "T" })), hangup: vi.fn(async () => {}) },
  });

  it("forgets a leg whose dial failed or threw, so nothing is kept for an attempt that never rang", async () => {
    const { judge, other } = dialers();
    judge.dial.mockResolvedValueOnce({ ok: false, error: "cap" } as never);
    other.dial.mockRejectedValueOnce(new Error("network"));
    const r = new RoutingDialer({ judge, other, isJudge: (sb) => sb.startsWith("run_") });
    expect(await r.dial(req("a1", "run_x"))).toEqual({ ok: false, error: "cap" });
    await expect(r.dial(req("a2", "demo"))).rejects.toThrow("network");
    // Neither attempt is remembered: a later hang-up falls back to the sandbox lookup (none here: the other dialer).
    await r.hangup("a1");
    await r.hangup("a2");
    expect(judge.hangup).not.toHaveBeenCalled();
    expect(other.hangup).toHaveBeenCalledTimes(2);
  });

  it("a leg it never placed (dialed before a restart) is hung up by its sandbox's dialer, so a judge leg never reaches the carrier", async () => {
    const { judge, other } = dialers();
    const sandboxOf = (attemptId: string) => (attemptId === "old_judge" ? "run_x" : attemptId === "old_demo" ? "demo" : null);
    const r = new RoutingDialer({ judge, other, isJudge: (sb) => sb.startsWith("run_"), sandboxOf });
    await r.hangup("old_judge");
    await r.hangup("old_demo");
    await r.hangup("unknown");
    expect(judge.hangup.mock.calls).toEqual([["old_judge"]]);
    expect(other.hangup.mock.calls).toEqual([["old_demo"], ["unknown"]]);
  });
});

describe("RoutingDialer: a phone run", () => {
  const recordingDialer = () => {
    const dialed: string[] = [], hungUp: string[] = [];
    return {
      dialed, hungUp,
      setHandlers: () => {},
      dial: async (r: DialRequest) => { dialed.push(r.attemptId); return { ok: true as const, callSid: "CA1" }; },
      hangup: async (id: string) => { hungUp.push(id); },
    };
  };

  it("a phone run's Minh leg goes to the other dialer; the rest of the judge sandbox to the judge phone; hang-ups follow", async () => {
    const judge = recordingDialer(), other = recordingDialer();
    const phoneLegs = new Set(["a_minh"]);
    const mk = () => new RoutingDialer({ judge, other, isJudge: (sb) => sb.startsWith("run_"), isPhoneLeg: (a) => phoneLegs.has(a), sandboxOf: () => "run_x" });
    const r = mk();
    await r.dial(req("a_minh", "run_x"));
    await r.dial(req("a_rosa", "run_x"));
    expect(other.dialed).toEqual(["a_minh"]);
    expect(judge.dialed).toEqual(["a_rosa"]);
    // A process that did not dial it (a restart) routes the hang-up the same way.
    await mk().hangup("a_minh");
    expect(other.hungUp).toEqual(["a_minh"]);
  });
});

describe("RoutingDialer: a phone leg the carrier refuses", () => {
  it("reports the error of a judge sandbox's phone leg (e.g. Twilio 21216), and nothing for other legs", async () => {
    const refused = vi.fn();
    const judge = { setHandlers: vi.fn(), dial: vi.fn(async () => ({ ok: false as const, error: "cap" })), hangup: vi.fn(async () => {}) };
    const other = { setHandlers: vi.fn(), dial: vi.fn(async () => ({ ok: false as const, error: "twilio_21216" })), hangup: vi.fn(async () => {}) };
    const r = new RoutingDialer({ judge, other, isJudge: (sb) => sb.startsWith("run_"), isPhoneLeg: (a) => a === "a_minh", onPhoneLegRefused: refused });
    expect(await r.dial(req("a_minh", "run_x"))).toEqual({ ok: false, error: "twilio_21216" });
    await r.dial(req("a_rosa", "run_x")); // the judge's fake phone at its cap: not the carrier
    await r.dial(req("a_demo", "demo")); // a demo leg: not a judge's run
    expect(refused.mock.calls).toEqual([["a_minh", "twilio_21216"]]);
  });
});
