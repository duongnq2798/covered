import { describe, expect, it } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { CampaignCoordinator } from "../../src/coordination/campaign.js";
import { ManualClock } from "../../src/coordination/clock.js";
import { EventStore } from "../../src/coordination/events.js";
import { openDb } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import type { Dialer, DialerHandlers, DialRequest, DialResult } from "../../src/telephony/dialer.js";
import { harness, NOW, TZ } from "./harness.js";

/** A dialer whose dials never settle: start() must not wait for them past its cap (R2). */
class HangingDialer implements Dialer {
  readonly dialed: string[] = [];
  setHandlers(_h: DialerHandlers): void {}
  dial(r: DialRequest): Promise<DialResult> {
    this.dialed.push(r.attemptId);
    return new Promise(() => {});
  }
  async hangup(): Promise<void> {}
}

describe("start() (R2)", () => {
  it("returns after startWaitMs when its own dials never settle", async () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: NOW });
    const dialer = new HangingDialer();
    const coord = new CampaignCoordinator({ db, events: new EventStore(db), dialer, clock: new ManualClock(NOW), tz: TZ, startWaitMs: 50 });
    const r = new Repo(db).createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW });
    if (!r.ok) throw new Error(r.error);
    const t0 = Date.now();
    const out = await coord.start(r.campaign.id);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(out.calling).toEqual(["Minh", "Grace", "Rosa"]);
    expect(dialer.dialed).toHaveLength(3);
    coord.stop();
  });

  it("still waits for its own dials, so a failed dial is on the board when it returns", async () => {
    const h = harness({ scripts: { cg_minh: { kind: "dial_error", error: "boom" } } });
    const id = h.callout();
    await h.coord.start(id);
    expect(h.coord.board(id).lanes.find((l) => l.firstName === "Minh")?.state).toBe("failed");
  });
});
