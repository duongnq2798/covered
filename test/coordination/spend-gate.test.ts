import { describe, expect, it } from "vitest";
import { CampaignCoordinator } from "../../src/coordination/campaign.js";
import { OffersLedger, weekKey } from "../../src/domain/fairness.js";
import { harness, NOW, TZ } from "./harness.js";

describe("spend gate (spec §2.7)", () => {
  it("escalates instead of dialing a wave the budget refuses, and tells the caller plainly", async () => {
    const h = harness();
    const coord = new CampaignCoordinator({ db: h.db, events: h.events, dialer: h.dialer, clock: h.clock, tz: TZ, spendGate: () => ({ ok: false, reason: "daily_ceiling" }) });
    const id = h.callout();
    expect(await coord.start(id)).toEqual({ calling: [] });
    const b = coord.board(id);
    expect(b.escalation?.reason).toBe("spend_ceiling");
    expect(b.lanes).toEqual([]);
    expect(b.callerHears?.text).toBe("I can't place any more calls today, so I've passed this to Dana.");
    expect(h.dialer.dialed).toEqual([]);
    coord.stop();
  });

  it("passes the wave size to the dialer as the per-campaign leg cap (twice the wave size)", async () => {
    const h = harness();
    const id = h.callout();
    await h.coord.start(id);
    expect(h.dialer.dialed.map((r) => r.legCap)).toEqual([6, 6, 6]);
  });
});

describe("a dial the cap refuses does not burn the caregiver", () => {
  it("records the attempt as cap and dials that caregiver in a later wave", async () => {
    const probe = harness();
    await probe.coord.start(probe.callout());
    const target = probe.dialer.dialed[0]!.caregiverId;
    probe.coord.stop();
    const h = harness({ scripts: { [target]: { kind: "dial_error", error: "cap" } } });
    const id = h.callout();
    await h.coord.start(id);
    const first = h.dialer.dialed.map((r) => r.caregiverId);
    const refused = h.dialer.dialed.find((r) => r.caregiverId === target);
    expect(refused).toBeDefined();
    const b = h.coord.board(id);
    expect(b.lanes.find((l) => l.caregiverId === target && l.attemptId === refused!.attemptId)?.state).toBe("failed");
    // Let the first wave run out; the refused caregiver is dialed again in a later wave.
    await h.clock.advance(5 * 60_000);
    const again = h.dialer.dialed.filter((r) => r.caregiverId === target);
    expect(first.length).toBeGreaterThan(0);
    expect(again.length).toBeGreaterThan(1);
    h.coord.stop();
  });
});

describe("ledger and cap refusals", () => {
  it("does not count a cap-refused attempt in the weekly offers ledger", async () => {
    const week = weekKey(NOW, TZ);
    const probe = harness();
    const target = (await (async () => { await probe.coord.start(probe.callout()); return probe.dialer.dialed[0]!.caregiverId; })());
    const counted = new OffersLedger(probe.db).count(target, week);
    probe.coord.stop();
    const h = harness({ scripts: { [target]: { kind: "dial_error", error: "cap" } } });
    await h.coord.start(h.callout());
    expect(new OffersLedger(h.db).count(target, week)).toBe(counted - 1);
    h.coord.stop();
  });
});
