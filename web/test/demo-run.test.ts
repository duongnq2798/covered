import { foldEvents } from "@shared/board-reducer";
import { describe, expect, it } from "vitest";
import { demoRun } from "../src/runs/demo-run";

describe("the web's copy of the recorded run", () => {
  it("folds with the shared reducer into a covered shift", () => {
    const board = foldEvents(demoRun.events);
    expect(board.status).toBe("FILLED");
    expect(board.campaignId).toBe(demoRun.campaignId);
    expect(board.receipt?.timeToFillMs).toBeGreaterThan(0);
  });
});
