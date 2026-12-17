import { describe, expect, it } from "vitest";
import { ManualClock } from "../../src/coordination/clock.js";
import type { DialRequest } from "../../src/telephony/dialer.js";
import { FakeDialer, type FakeScript } from "../../src/telephony/fake-dialer.js";

const T0 = new Date("2026-12-10T10:02:00Z");
const req = (attemptId: string, to: string): DialRequest => ({
  attemptId, campaignId: "cmp_1", sandboxId: "demo", caregiverId: `cg_${attemptId}`, to, ringTimeoutSeconds: 25, playedByAi: true,
});

function rig(scripts: Record<string, FakeScript>, echo = false) {
  const clock = new ManualClock(T0);
  const log: string[] = [];
  const d = new FakeDialer({ clock, script: (r) => scripts[r.to] ?? { kind: "no_answer" }, echo });
  const t = () => (clock.now().getTime() - T0.getTime()) / 1000;
  d.setHandlers({
    ringing: (id) => { log.push(`${t()} ${id} ringing`); },
    answered: (id, by) => { log.push(`${t()} ${id} answered ${by}`); },
    ended: (id, result) => { log.push(`${t()} ${id} ended ${result}`); },
  });
  return { clock, d, log };
}

describe("FakeDialer", () => {
  it("plays each phone's script on the injected clock", async () => {
    const { clock, d, log } = rig({
      "+1": { kind: "answer", by: "human", ringMs: 4000, hangupAfterMs: 30_000 },
      "+2": { kind: "no_answer" },
      "+3": { kind: "busy" },
      "+4": { kind: "answer", by: "machine", ringMs: 6000, hangupAfterMs: 20_000 },
      "+5": { kind: "failed" },
    });
    for (const [i, to] of ["+1", "+2", "+3", "+4", "+5"].entries()) {
      expect(await d.dial(req(`a${i + 1}`, to))).toEqual({ ok: true, callSid: `FAKE00000${i + 1}` });
    }
    await clock.advance(60_000);
    expect(log.filter((l) => !l.includes("ringing"))).toEqual([
      "0.5 a3 ended busy", "0.5 a5 ended failed", "4 a1 answered human", "6 a4 answered machine",
      "25 a2 ended no_answer", "26 a4 ended completed", "34 a1 ended completed",
    ]);
    expect(d.live()).toEqual([]);
    expect(d.dialed.map((r) => r.to)).toEqual(["+1", "+2", "+3", "+4", "+5"]);
  });

  it("reports a dial error without any callbacks", async () => {
    const { clock, d, log } = rig({ "+1": { kind: "dial_error", error: "invalid number" } });
    expect(await d.dial(req("a1", "+1"))).toEqual({ ok: false, error: "invalid number" });
    await clock.advance(60_000);
    expect(log).toEqual([]);
  });

  it("ends a ringing leg as cancelled and an answered leg as completed when hung up, exactly once", async () => {
    const { clock, d, log } = rig({ "+1": { kind: "answer", by: "human", ringMs: 5000 }, "+2": { kind: "no_answer" } });
    await d.dial(req("a1", "+1"));
    await d.dial(req("a2", "+2"));
    await clock.advance(6000);
    await d.hangup("a1");
    await d.hangup("a2");
    await d.hangup("a2");
    await clock.advance(60_000);
    expect(log.filter((l) => l.includes("ended"))).toEqual(["6 a1 ended completed", "6 a2 ended cancelled"]);
    expect(d.hungUp).toEqual(["a1", "a2", "a2"]);
  });

  it("can stay silent, echo every callback, or deliver a late callback by hand", async () => {
    const { clock, d, log } = rig({ "+1": { kind: "silent" }, "+2": { kind: "busy" } }, true);
    await d.dial(req("a1", "+1"));
    await d.dial(req("a2", "+2"));
    await clock.advance(120_000);
    expect(log).toEqual(["0 a1 ringing", "0 a1 ringing", "0 a2 ringing", "0 a2 ringing", "0.5 a2 ended busy", "0.5 a2 ended busy"]);
    expect(d.live()).toEqual(["a1"]);
    await d.deliver("a2", { kind: "answered", by: "human" });
    expect(log.at(-1)).toBe("120 a2 answered human");
  });

  it("refuses to dial before handlers are set", async () => {
    const d = new FakeDialer({ clock: new ManualClock(T0) });
    await expect(d.dial(req("a1", "+1"))).rejects.toThrow("setHandlers before dial");
  });
});
