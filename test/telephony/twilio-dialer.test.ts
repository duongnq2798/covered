import { describe, expect, it, vi } from "vitest";
import type { DialRequest } from "../../src/telephony/dialer.js";
import { followupKey, TwilioDialer } from "../../src/telephony/twilio-dialer.js";
import { FakeTwilioRest } from "../../src/telephony/fake-twilio-rest.js";

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const req = (attemptId: string, campaignId = "camp_1", legCap = 3): DialRequest => ({
  attemptId, campaignId, sandboxId: "demo", caregiverId: "cg_x", to: "+15550100002", ringTimeoutSeconds: 25, playedByAi: false, legCap,
});

function rig(o: { maxLegs?: number; amdFallbackMs?: number } = {}) {
  const rest = new FakeTwilioRest();
  const seen: string[] = [];
  const dialer = new TwilioDialer({ rest, from: "+15550001111", baseUrl: "https://h.example", maxLegs: o.maxLegs ?? 6, amdFallbackMs: o.amdFallbackMs ?? 35_000, log });
  dialer.setHandlers({
    ringing: (id) => { seen.push(`ringing ${id}`); },
    answered: (id, by) => { seen.push(`answered ${id} ${by}`); },
    ended: (id, r) => { seen.push(`ended ${id} ${r}`); },
  });
  dialer.setFollowupHandlers({
    answered: (id, by) => { seen.push(`fu answered ${id} ${by}`); },
    ended: (id, r) => { seen.push(`fu ended ${id} ${r}`); },
  });
  return { rest, dialer, seen };
}

describe("TwilioDialer", () => {
  it("creates the call with signed-webhook URLs, the ring timeout, a time limit and async AMD", async () => {
    const { rest, dialer } = rig();
    const r = await dialer.dial(req("att_1"));
    expect(r).toEqual({ ok: true, callSid: rest.created[0]!.sid });
    expect(rest.created[0]).toMatchObject({
      to: "+15550100002", from: "+15550001111", method: "POST", timeout: 25, timeLimit: 300,
      url: "https://h.example/twiml/outbound?attempt=att_1",
      statusCallback: "https://h.example/twilio/status?attempt=att_1", statusCallbackMethod: "POST",
      statusCallbackEvent: ["initiated", "ringing", "answered", "completed"],
      machineDetection: "DetectMessageEnd", machineDetectionTimeout: 30, asyncAmd: "true",
      asyncAmdStatusCallback: "https://h.example/twilio/amd?attempt=att_1", asyncAmdStatusCallbackMethod: "POST",
    });
  });

  it("refuses legs past the process cap and the campaign's wave size, and frees the slot when a leg ends", async () => {
    const { rest, dialer } = rig({ maxLegs: 2 });
    expect((await dialer.dial(req("a", "c1", 1))).ok).toBe(true);
    expect(await dialer.dial(req("b", "c1", 1))).toEqual({ ok: false, error: "cap" });
    expect((await dialer.dial(req("c", "c2"))).ok).toBe(true);
    expect(await dialer.dial(req("d", "c3"))).toEqual({ ok: false, error: "cap" });
    await dialer.onStatus("a", { callSid: rest.sidFor("a"), status: "no-answer", durationSec: 0 });
    expect((await dialer.dial(req("d", "c3"))).ok).toBe(true);
    expect(dialer.liveLegs()).toBe(2);
  });

  it("maps statuses and AMD once each, ignoring duplicates, a foreign CallSid and anything after the end", async () => {
    const { rest, dialer, seen } = rig();
    await dialer.dial(req("att_1"));
    const sid = rest.sidFor("att_1");
    expect(await dialer.onStatus("att_1", { callSid: "CAother", status: "ringing", durationSec: 0 })).toEqual({ known: false });
    await dialer.onStatus("att_1", { callSid: sid, status: "ringing", durationSec: 0 });
    await dialer.onStatus("att_1", { callSid: sid, status: "ringing", durationSec: 0 });
    await dialer.onStatus("att_1", { callSid: sid, status: "in-progress", durationSec: 0 });
    expect(await dialer.onAmd("att_1", { callSid: sid, answeredBy: "machine_end_beep" })).toBe(true);
    expect(await dialer.onAmd("att_1", { callSid: sid, answeredBy: "human" })).toBe(false);
    expect(await dialer.onStatus("att_1", { callSid: sid, status: "completed", durationSec: 61 }))
      .toEqual({ known: true, ended: { answered: true, durationSec: 61, sandboxId: "demo", campaignId: "camp_1" } });
    expect(await dialer.onStatus("att_1", { callSid: sid, status: "completed", durationSec: 61 })).toEqual({ known: false });
    expect(await dialer.onAmd("att_1", { callSid: sid, answeredBy: "human" })).toBe(false);
    expect(seen).toEqual(["ringing att_1", "answered att_1 machine", "ended att_1 completed"]);
  });

  it("takes a short greeting before the verdict as a person, and ignores the AMD verdict that comes late (live run 2026-12-17)", async () => {
    const { rest, dialer, seen } = rig();
    await dialer.dial(req("att_1"));
    const sid = rest.sidFor("att_1");
    await dialer.onStatus("att_1", { callSid: sid, status: "in-progress", durationSec: 0 });
    expect(await dialer.assumeHuman("att_1")).toBe(true);
    expect(await dialer.assumeHuman("att_1")).toBe(false);
    // A noisy line: DetectMessageEnd never hears silence after "Hello?" and says machine at its 30 s timeout.
    expect(await dialer.onAmd("att_1", { callSid: sid, answeredBy: "machine_end_other" })).toBe(false);
    expect(seen).toEqual(["answered att_1 human"]);
  });

  it("never overrides a verdict that already came, nor a leg it does not know", async () => {
    const { rest, dialer, seen } = rig();
    await dialer.dial(req("att_1"));
    const sid = rest.sidFor("att_1");
    await dialer.onAmd("att_1", { callSid: sid, answeredBy: "machine_end_beep" });
    expect(await dialer.assumeHuman("att_1")).toBe(false);
    expect(await dialer.assumeHuman("att_unknown")).toBe(false);
    expect(seen).toEqual(["answered att_1 machine"]);
  });

  it("maps Twilio's words: no-answer, busy, failed, canceled", async () => {
    const { rest, dialer, seen } = rig();
    for (const [id, status] of [["a", "no-answer"], ["b", "busy"], ["c", "failed"], ["d", "canceled"]] as const) {
      await dialer.dial(req(id, `c_${id}`));
      await dialer.onStatus(id, { callSid: rest.sidFor(id), status, durationSec: 0 });
    }
    expect(seen).toEqual(["ended a no_answer", "ended b busy", "ended c failed", "ended d cancelled"]);
  });

  it("counts an answered leg as human when no AMD result arrives in time, exactly once", async () => {
    const { rest, dialer, seen } = rig({ amdFallbackMs: 20 });
    await dialer.dial(req("att_1"));
    const sid = rest.sidFor("att_1");
    await dialer.onStatus("att_1", { callSid: sid, status: "in-progress", durationSec: 0 });
    await new Promise((r) => setTimeout(r, 40));
    expect(await dialer.onAmd("att_1", { callSid: sid, answeredBy: "machine_start" })).toBe(false);
    expect(seen).toEqual(["answered att_1 human"]);
  });

  it("hangs up by state: cancel while ringing, complete while talking, cancel after an in-flight create, never throws", async () => {
    const { rest, dialer } = rig();
    await dialer.dial(req("ring"));
    await dialer.onStatus("ring", { callSid: rest.sidFor("ring"), status: "ringing", durationSec: 0 });
    await dialer.hangup("ring");
    await dialer.dial(req("talk", "c2"));
    await dialer.onStatus("talk", { callSid: rest.sidFor("talk"), status: "in-progress", durationSec: 0 });
    await dialer.hangup("talk");
    let open!: () => void;
    rest.gate = new Promise((r) => { open = r; });
    const pending = dialer.dial(req("slow", "c3"));
    await dialer.hangup("slow");
    rest.gate = null;
    open();
    await pending;
    rest.updateFails = true;
    await expect(dialer.hangup("talk")).resolves.toBeUndefined();
    await expect(dialer.hangup("nobody")).resolves.toBeUndefined();
    expect(rest.updates.slice(0, 3)).toEqual([
      { sid: rest.sidFor("ring"), update: { status: "canceled" } },
      { sid: rest.sidFor("talk"), update: { status: "completed" } },
      { sid: rest.sidFor("slow"), update: { status: "canceled" } },
    ]);
  });

  it("reports a failed create by Twilio error code only, and frees the slot", async () => {
    const { rest, dialer } = rig({ maxLegs: 1 });
    rest.failNext = Object.assign(new Error("The 'To' number +15550100002 is not a valid phone number."), { code: 21211 });
    const r = await dialer.dial(req("att_1"));
    expect(r).toEqual({ ok: false, error: "twilio_21211" });
    expect(JSON.stringify(r)).not.toContain("555");
    expect((await dialer.dial(req("att_2"))).ok).toBe(true);
  });

  it("places follow-up legs with their own URLs and handlers", async () => {
    const { rest, dialer, seen } = rig();
    const r = await dialer.placeFollowup({ followupId: 7, sandboxId: "demo", campaignId: "camp_1", to: "+15550100040" });
    expect(r.ok).toBe(true);
    expect(rest.created[0]!.url).toBe("https://h.example/twiml/outbound?followup=7");
    const sid = rest.sidFor(followupKey(7));
    await dialer.onStatus(followupKey(7), { callSid: sid, status: "in-progress", durationSec: 0 });
    await dialer.onAmd(followupKey(7), { callSid: sid, answeredBy: "human" });
    await dialer.leaveMessage(followupKey(7), "<Response><Hangup/></Response>");
    await dialer.onStatus(followupKey(7), { callSid: sid, status: "completed", durationSec: 20 });
    expect(seen).toEqual(["fu answered 7 human", "fu ended 7 completed"]);
    expect(rest.updates).toEqual([{ sid, update: { twiml: "<Response><Hangup/></Response>" } }]);
  });
});

describe("TwilioDialer lifecycle backstops", () => {
  it("ends a queued leg itself on hangup (Twilio sends no callback for a cancelled queued call), once", async () => {
    const { rest, dialer, seen } = rig({ maxLegs: 1 });
    await dialer.dial(req("q"));
    await dialer.hangup("q");
    expect(rest.updates).toEqual([{ sid: rest.sidFor("q"), update: { status: "canceled" } }]);
    expect(seen).toEqual(["ended q cancelled"]);
    expect(dialer.liveLegs()).toBe(0);
    expect(await dialer.onStatus("q", { callSid: rest.sidFor("q"), status: "canceled", durationSec: 0 })).toEqual({ known: false });
    expect(seen).toEqual(["ended q cancelled"]);
    expect((await dialer.dial(req("next"))).ok).toBe(true);
  });

  it("remembers a hangup during an in-flight create, cancels that SID when it resolves, and ends once", async () => {
    const { rest, dialer, seen } = rig();
    let open!: () => void;
    rest.gate = new Promise<void>((r) => { open = r; });
    const pending = dialer.dial(req("slow"));
    await dialer.hangup("slow");
    expect(seen).toEqual([]);
    rest.gate = null;
    open();
    await pending;
    expect(rest.updates).toEqual([{ sid: rest.sidFor("slow"), update: { status: "canceled" } }]);
    expect(seen).toEqual(["ended slow cancelled"]);
    expect(dialer.liveLegs()).toBe(0);
  });

  it("reclaims a leg whose final callback never arrives, after ring + time limit + 60 s", async () => {
    vi.useFakeTimers();
    try {
      const { rest, dialer, seen } = rig({ maxLegs: 1 });
      await dialer.dial(req("lost"));
      await dialer.onStatus("lost", { callSid: rest.sidFor("lost"), status: "in-progress", durationSec: 0 });
      await vi.advanceTimersByTimeAsync((25 + 300 + 60) * 1000 - 1);
      expect(dialer.liveLegs()).toBe(1);
      await vi.advanceTimersByTimeAsync(2);
      expect(dialer.liveLegs()).toBe(0);
      expect(rest.updates).toContainEqual({ sid: rest.sidFor("lost"), update: { status: "completed" } });
      expect(seen.filter((s) => s.startsWith("ended"))).toEqual(["ended lost failed"]);
    } finally { vi.useRealTimers(); }
  });

  it("clears the watchdog on a final callback", async () => {
    vi.useFakeTimers();
    try {
      const { rest, dialer, seen } = rig();
      await dialer.dial(req("a"));
      await dialer.onStatus("a", { callSid: rest.sidFor("a"), status: "no-answer", durationSec: 0 });
      await vi.advanceTimersByTimeAsync(1_000_000);
      expect(seen).toEqual(["ended a no_answer"]);
      expect(rest.updates).toEqual([]);
    } finally { vi.useRealTimers(); }
  });

  it("completes a call that was answered after hangup was requested, without starting its conversation", async () => {
    const { rest, dialer, seen } = rig();
    await dialer.dial(req("r"));
    const sid = rest.sidFor("r");
    await dialer.onStatus("r", { callSid: sid, status: "ringing", durationSec: 0 });
    await dialer.hangup("r");
    await dialer.onStatus("r", { callSid: sid, status: "in-progress", durationSec: 0 });
    expect(await dialer.onAmd("r", { callSid: sid, answeredBy: "human" })).toBe(false);
    expect(rest.updates).toEqual([
      { sid, update: { status: "canceled" } },
      { sid, update: { status: "completed" } },
    ]);
    await dialer.onStatus("r", { callSid: sid, status: "completed", durationSec: 3 });
    expect(seen).toEqual(["ringing r", "ended r completed"]);
  });

  it("survives a throwing answered handler in the AMD fallback timer and ends the leg", async () => {
    vi.useFakeTimers();
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      const rest = new FakeTwilioRest();
      const ended: string[] = [];
      const dialer = new TwilioDialer({ rest, from: "+15550001111", baseUrl: "https://h.example", maxLegs: 3, amdFallbackMs: 20, log });
      dialer.setHandlers({ ringing() {}, answered() { throw new Error("db down"); }, ended: (id, r) => { ended.push(`${id} ${r}`); } });
      await dialer.dial(req("t"));
      await dialer.onStatus("t", { callSid: rest.sidFor("t"), status: "in-progress", durationSec: 0 });
      await vi.advanceTimersByTimeAsync(50);
      await vi.advanceTimersByTimeAsync(0);
      expect(unhandled).not.toHaveBeenCalled();
      expect(ended).toEqual(["t failed"]);
      expect(dialer.liveLegs()).toBe(0);
      expect(rest.updates).toContainEqual({ sid: rest.sidFor("t"), update: { status: "completed" } });
    } finally { process.off("unhandledRejection", unhandled); vi.useRealTimers(); }
  });
});
