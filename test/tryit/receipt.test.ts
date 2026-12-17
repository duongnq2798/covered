import { describe, expect, it } from "vitest";
import type { CampaignEvent } from "../../src/shared/events.js";
import { buildReceipt, percentiles } from "../../src/tryit/receipt.js";
import { tryRig } from "./rig.js";

describe("percentiles (nearest rank)", () => {
  it("none, one, and several", () => {
    expect(percentiles([])).toEqual({ turns: 0, p50Ms: null, p95Ms: null, singleMs: null });
    expect(percentiles([900])).toEqual({ turns: 1, p50Ms: null, p95Ms: null, singleMs: 900 });
    expect(percentiles([1200, 800, 2400])).toEqual({ turns: 3, p50Ms: 1200, p95Ms: 2400, singleMs: null });
  });
});

describe("buildReceipt", () => {
  it("a booked run: steps in event order with real ids, the booking as the tool returned it, timed turns", async () => {
    const r = tryRig({}, { judgeSteps: "accept" });
    const res = await r.runs.create("1.1.1.1");
    if (!res.ok) throw new Error();
    const run = r.runsRepo.find(res.runId)!;
    await r.answerMinh(run);
    r.runs.say(run, "Yes, I can take it");
    await r.settle();
    const receipt = buildReceipt({ run: r.runsRepo.find(res.runId)!, events: r.events.forCampaign(run.campaignId), turns: r.repo.turnTimings(r.minhCallId(run)), tz: "America/New_York" });
    const ids = receipt.steps.map((x) => x.eventId);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expect(receipt.booking).toEqual({ result: "won", firstName: "Minh" });
    // One judge message, one timed reply: the synthetic offer line is never counted (it has t_first_send = t_prompt).
    const callId = r.minhCallId(run);
    const real = r.db.prepare("SELECT t_prompt, t_first_send FROM turns WHERE call_id = ? AND synthetic = 0 AND t_first_send IS NOT NULL ORDER BY idx").all(callId) as { t_prompt: number; t_first_send: number }[];
    const synthetic = r.db.prepare("SELECT spoken FROM turns WHERE call_id = ? AND synthetic = 1").all(callId) as { spoken: string }[];
    expect(synthetic.length).toBeGreaterThan(0); // a synthetic turn existed and was left out of the latency
    for (const t of synthetic) expect(receipt.transcript).toContainEqual({ speaker: "agent", text: t.spoken, at: expect.any(String) });
    expect(receipt.latency.turns).toBe(1);
    expect(real).toHaveLength(1);
    expect(receipt.latency.singleMs).toBe(real[0]!.t_first_send - real[0]!.t_prompt);
    expect(receipt.latency.singleMs).not.toBe(0);
    expect(receipt.transcript.some((t) => t.speaker === "agent")).toBe(true);
    expect(receipt.transcript.some((t) => t.speaker === "person" && t.text === "Yes, I can take it")).toBe(true);
    expect(receipt.tz).toBe("America/New_York");
    expect(receipt.runId).toBe(res.runId);
  });

  it("a run where nobody answered Minh: no booking, no timed turns", async () => {
    const r = tryRig();
    const res = await r.runs.create("1.1.1.1");
    if (!res.ok) throw new Error();
    await r.clock.advance(30_000);
    const run = r.runsRepo.find(res.runId)!;
    const receipt = buildReceipt({ run, events: r.events.forCampaign(run.campaignId), turns: [], tz: "America/New_York" });
    expect(receipt.booking).toBeNull();
    expect(receipt.latency).toEqual({ turns: 0, p50Ms: null, p95Ms: null, singleMs: null });
  });

  it("masks a phone number said in a turn, and carries the run's mode", async () => {
    const r = tryRig();
    const res = await r.runs.create("1.1.1.1");
    if (!res.ok) throw new Error();
    const run = r.runsRepo.find(res.runId)!;
    const minh = r.runs.minhAttempt(run)!;
    await r.coord.laneTurn(minh, { speaker: "person", text: "my number is +1 201 555 0123" });
    const receipt = buildReceipt({ run, events: r.events.forCampaign(run.campaignId), turns: [], tz: "America/New_York" });
    expect(receipt.transcript.map((t) => t.text)).toContain("my number is ***23");
    expect(receipt.mode).toBe(run.mode);
  });

  it("masks a phone number in the steps too (final review M1)", async () => {
    const r = tryRig();
    const res = await r.runs.create("1.1.1.1");
    if (!res.ok) throw new Error();
    const run = r.runsRepo.find(res.runId)!;
    const minh = r.runs.minhAttempt(run)!;
    const events = r.events.forCampaign(run.campaignId);
    const last = events[events.length - 1]!;
    // A reason is free text the engine passes on (a decline's words): a number in it reaches a step's sentence.
    const said: CampaignEvent = {
      id: last.id + 1, sandboxId: last.sandboxId, campaignId: last.campaignId, at: last.at,
      type: "attempt.outcome", attemptId: minh, outcome: "declined", reason: "call me at 201 555 0123 instead",
    };
    const receipt = buildReceipt({ run, events: [...events, said], turns: [], tz: "America/New_York" });
    const steps = receipt.steps.map((t) => t.text).join("\n");
    expect(steps).toContain("call me at ***23 instead");
    expect(steps).not.toContain("555 0123");
  });
});
