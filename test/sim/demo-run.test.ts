import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { foldEvents } from "../../src/shared/board-reducer.js";
import { DEMO_RUN_ID, normalizeRunIds } from "../../src/shared/recorded-run.js";
import type { CampaignEvent } from "../../src/shared/events.js";
import { recordDemoRun, serializeRun } from "../../src/sim/demo-run.js";

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
const A = "att_0b6f8f43-6b38-4f1e-9a54-5d3c2b1a0f9e";
const B = "att_9c1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
const CMP = "cmp_11111111-2222-4333-8444-555555555555";

describe("normalizeRunIds", () => {
  it("renames uuid ids by kind in order of first appearance, renumbers event ids and changes nothing else", () => {
    const events = [
      { id: 40, sandboxId: "demo", campaignId: CMP, at: "2026-12-10T10:02:01.000Z", type: "attempt.ringing", attemptId: B },
      { id: 12, sandboxId: "demo", campaignId: CMP, at: "2026-12-10T10:02:00.000Z", type: "attempt.dialing", attemptId: A, caregiverId: "cg_minh", firstName: "Minh", wave: 1, rank: 1, playedByAi: true, ringTimeoutAt: "2026-12-10T10:02:25.000Z" },
      { id: 41, sandboxId: "demo", campaignId: CMP, at: "2026-12-10T10:02:09.000Z", type: "shift.filled", caregiverId: "cg_minh", firstName: "Minh", attemptId: A, bookingId: "bk_aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", via: "auto" },
    ] as CampaignEvent[];
    const out = normalizeRunIds(events);
    expect(out.map((e) => e.id)).toEqual([1, 2, 3]);
    expect(out.map((e) => e.campaignId)).toEqual([DEMO_RUN_ID, DEMO_RUN_ID, DEMO_RUN_ID]);
    expect(out[0]).toMatchObject({ type: "attempt.dialing", attemptId: "att_1", caregiverId: "cg_minh" });
    expect(out[1]).toMatchObject({ type: "attempt.ringing", attemptId: "att_2" });
    expect(out[2]).toMatchObject({ attemptId: "att_1", bookingId: "bk_1" });
    expect(JSON.stringify(out)).not.toMatch(UUID);
    expect(foldEvents(out).status).toBe(foldEvents(events).status);
  });
});

describe("the recorded demo run", () => {
  it("is deterministic: two SIM runs give the same file", async () => {
    expect(serializeRun(await recordDemoRun())).toBe(serializeRun(await recordDemoRun()));
  });

  it("is exactly what the SIM produces (regenerate with npm run web:record-run, never edit by hand)", async () => {
    const committed = readFileSync(new URL("../../web/src/runs/demo-run.json", import.meta.url), "utf8").replace(/\r\n/g, "\n");
    expect(committed).toBe(serializeRun(await recordDemoRun()));
  });

  it("tells spec §3.0's story and says it is simulated", async () => {
    const run = await recordDemoRun();
    expect(run).toMatchObject({ format: 1, source: "sim", campaignId: DEMO_RUN_ID, tz: "America/New_York" });
    expect(run.label).toMatch(/^Simulated run/);
    const board = foldEvents(run.events);
    expect(board.status).toBe("FILLED");
    expect(board.receipt?.firstName).toBe("Minh");
    expect(Object.fromEntries(board.lanes.map((l) => [l.firstName, l.state]))).toEqual({ Minh: "won", Grace: "voicemail", Rosa: "declined" });
    expect(board.lanes.every((l) => l.playedByAi)).toBe(true);
    expect(board.lastEventId).toBe(run.events.length);
    expect(JSON.stringify(run)).not.toMatch(UUID);
  });

  it("is honest: labelled sim, and every tool event keeps its recorded ms of 0 (simulated, not timed)", async () => {
    const run = await recordDemoRun();
    expect(run.source).toBe("sim");
    const tools = run.events.filter((e) => "ms" in e);
    expect(tools.length).toBeGreaterThan(0);
    expect(tools.every((e) => (e as { ms: number }).ms === 0)).toBe(true);
  });

  it("pins the values the landing and e2e hard-code, so an engine or seed change breaks here first", async () => {
    const run = await recordDemoRun();
    const ev = run.events;
    expect(ev).toHaveLength(34);
    expect(ev.map((e) => e.id)).toEqual(ev.map((_, i) => i + 1));
    expect(ev.every((e, i) => i === 0 || e.at >= ev[i - 1]!.at)).toBe(true);
    expect(ev[0]!.at).toBe("2026-12-10T10:02:00.000Z");
    expect(ev.at(-1)!.at).toBe("2026-12-10T10:02:28.500Z");
    const board = foldEvents(ev);
    expect(board.receipt?.via).toBe("auto");
    expect(board.receipt?.timeToFillMs).toBe(18000);
    expect(board.proposals).toHaveLength(1);
    expect(board.flags ?? []).toHaveLength(0);
    expect(board.lanes.find((l) => l.firstName === "Rosa")).toMatchObject({ state: "declined" });
    const ranked = ev.find((e) => e.type === "campaign.ranked");
    expect(ranked).toMatchObject({ type: "campaign.ranked" });
    if (ranked?.type === "campaign.ranked") {
      expect([ranked.candidates.length, ranked.excluded.length, ranked.needsApproval.length]).toEqual([16, 8, 1]);
      expect(ranked.excluded[0]).toMatchObject({ firstName: "Amara", rule: "hazard_exclusion", reason: "can't be around dog" });
    }
    expect(JSON.stringify(ev)).toContain("I can't do mornings now");
    expect(JSON.stringify(ev)).toContain("can't be around dog");
    expect(JSON.stringify(ev)).toContain("hazard_exclusion");
    expect(JSON.stringify(ev)).toContain("Sofia");
    expect(JSON.stringify(ev)).toContain("Lan");
  });
});
