import { describe, expect, it } from "vitest";
import { boardAt, foldEvents, initialBoardState, reduceBoard } from "../../src/shared/board-reducer.js";
import type { CampaignEvent } from "../../src/shared/events.js";
import { answer, harness } from "../coordination/harness.js";

async function run() {
  const h = harness({ scripts: { cg_minh: answer() } });
  const id = h.callout();
  await h.coord.start(id);
  await h.clock.advance(4000);
  return { h, id, events: h.events.forCampaign(id) };
}

const deepFreeze = <T>(o: T): T => {
  if (o && typeof o === "object") { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); }
  return o;
};

describe("board fold", () => {
  it("defaults source to sim and carries a live source from campaign.created", async () => {
    const { events } = await run();
    expect(foldEvents(events).source).toBe("sim");
    const live = events.map((e) => (e.type === "campaign.created" ? { ...e, source: "live" as const } : e));
    expect(foldEvents(live).source).toBe("live");
  });

  it("boardAt folds the id-ordered prefix up to the first event after `at` (C10)", async () => {
    const { events } = await run();
    const [a, b, c] = events;
    const skewed: CampaignEvent[] = [a!, { ...b!, at: "2026-12-10T10:09:00.000Z" }, { ...c!, at: "2026-12-10T10:03:00.000Z" }];
    expect(boardAt(skewed, "2026-12-10T10:05:00.000Z").lastEventId).toBe(a!.id);
  });

  it("folds like step-by-step reduceBoard, never mutates its input, and stays linear", { retry: 2 }, async () => {
    const { events, h, id } = await run();
    const minh = h.attemptOf(id, "Minh");
    // Up to Minh's answer, so his lane is live: attempt.answered then appends a timeline line and rewrites a lane on every event,
    // which is the work the old fold copied each time (quadratic).
    const seed = events.slice(0, events.findIndex((e) => e.type === "attempt.answered" && e.attemptId === minh));
    const base = seed.at(-1)!;
    const all = (n: number) => [...seed, ...Array.from({ length: n }, (_, i) => ({
      id: base.id + 1 + i, sandboxId: "demo", campaignId: id, at: base.at, type: "attempt.answered", attemptId: minh, by: "human",
    }) as CampaignEvent)];
    const timed = (n: number) => {
      const evs = all(n);
      let best = Infinity;
      for (let r = 0; r < 3; r++) { const t0 = performance.now(); foldEvents(evs, deepFreeze(initialBoardState())); best = Math.min(best, performance.now() - t0); }
      return best;
    };
    const small = timed(10_000), big = timed(20_000);
    expect(foldEvents(all(20_000)).timeline.length).toBeGreaterThan(20_000);
    expect(big / small).toBeLessThan(4);
    expect(big).toBeLessThan(1500);
    const few = all(500);
    expect(foldEvents(few, deepFreeze(initialBoardState()))).toEqual(few.reduce(reduceBoard, initialBoardState()));
    expect(() => reduceBoard(deepFreeze(foldEvents(seed)), all(1).at(-1)!)).not.toThrow();
  });
});
