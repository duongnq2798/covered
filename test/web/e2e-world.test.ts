import { describe, expect, it } from "vitest";
import { ManualClock } from "../../src/coordination/clock.js";
import { EventStore } from "../../src/coordination/events.js";
import { openDb } from "../../src/domain/db.js";
import { RulesRepo } from "../../src/domain/rules-repo.js";
import { foldEvents } from "../../src/shared/board-reducer.js";
import { buildE2eWorld, continuingClock, E2E_SANDBOX_ID } from "../../scripts/e2e-world.js";

describe("the e2e world", () => {
  it("holds one campaign per layout the gates look at", async () => {
    const db = openDb(":memory:");
    const world = await buildE2eWorld(db);
    const events = new EventStore(db);
    const board = (id: string) => foldEvents(events.forCampaign(id));
    expect(board(world.filled).status).toBe("FILLED");
    expect(board(world.filled).receipt?.firstName).toBe("Minh");
    expect(board(world.escalated).status).toBe("ESCALATED");
    for (const id of [world.holdPointer, world.holdEnter, world.holdStays]) {
      const b = board(id);
      expect(b.status).toBe("PENDING_APPROVAL");
      expect(b.pending?.onTimeout).toBe("keep_waiting");
      // A hold ends by the shift's start (owner, 2026-12-12): a 240-minute timeout past it is cut there, still past any run.
      expect(Date.parse(b.pending!.holdUntil)).toBeLessThanOrEqual(Date.parse(b.shift!.startAt));
      expect(Date.parse(b.pending!.holdUntil) - Date.parse(b.asOf!)).toBeGreaterThan(60 * 60_000);
      // P16: the escalation deadline runs during a hold, so it must outlive the run too (the seed's 8 minutes would not).
      expect(Date.parse(b.escalateAt!) - Date.parse(b.asOf!)).toBeGreaterThan(60 * 60_000);
    }
    expect(new Set(Object.values(world)).size).toBe(5);
  }, 30_000);

  it("changes the seed's own approval and wave rules by id, so no second rule shares an id", async () => {
    const db = openDb(":memory:");
    await buildE2eWorld(db);
    const rules = new RulesRepo(db).ruleSet(E2E_SANDBOX_ID).rules;
    const ids = rules.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(rules.find((r) => r.id === "r_approval")?.params).toMatchObject({ mode: "ask_first", timeoutMinutes: 240, onTimeout: "keep_waiting" });
    expect(rules.find((r) => r.id === "r_waves")?.params).toEqual({ waveSize: 3, maxWaves: 2, ringTimeoutSeconds: 25, escalateAfterMinutes: 120, urgencyScaling: false });
    expect(ids).not.toContain("r_e2e_approval");
  }, 30_000);

  it("seeds the one sandbox the server's DEMO_SANDBOX_ID names", () => {
    expect(E2E_SANDBOX_ID).toBe("demo");
  });
});

describe("continuingClock", () => {
  it("starts one second after the last event and maps timers back to the wall clock", async () => {
    const wall = new ManualClock(new Date("2030-01-01T00:00:00.000Z"));
    const clock = continuingClock("2026-12-10T11:33:00.000Z", wall, () => wall.now().getTime());
    expect(clock.now().toISOString()).toBe("2026-12-10T11:33:01.000Z");
    let fired = "";
    clock.setTimer(new Date("2026-12-10T11:33:11.000Z"), () => { fired = clock.now().toISOString(); });
    await wall.advance(10_000);
    expect(fired).toBe("2026-12-10T11:33:11.000Z");
  });
});
