import { foldEvents, type BoardState } from "@shared/board-reducer";
import type { CampaignEvent, ShiftPart } from "@shared/events";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { statusSentence } from "../src/board/board-view";
import { bookingFacts } from "../src/board/booking-facts";
import { orderLanes } from "../src/board/people";
import { ReceiptCard } from "../src/board/receipt-card";
import { rosterLabel } from "../src/board/roster";
import { shiftStatusLine } from "../src/board/shift-card";
import { demoRun } from "../src/runs/demo-run";
import { COACH, coachLine } from "../src/tryit/coach";

/** The recorded run with its booking shared: Rosa until 10, then Minh. */
function splitBoard(): BoardState {
  const done = foldEvents(demoRun.events);
  const lane = (name: string) => done.lanes.find((l) => l.firstName === name)!;
  const mid = new Date((Date.parse(done.shift!.startAt) + Date.parse(done.shift!.endAt)) / 2).toISOString();
  const part = (name: string, startAt: string, endAt: string): ShiftPart => ({ caregiverId: lane(name).caregiverId, firstName: name, attemptId: lane(name).attemptId, startAt, endAt });
  const parts = [part("Rosa", done.shift!.startAt, mid), part("Minh", mid, done.shift!.endAt)];
  const events = demoRun.events.map((e): CampaignEvent => (e.type === "shift.filled" ? { ...e, caregiverId: parts[0]!.caregiverId, firstName: "Rosa", attemptId: parts[0]!.attemptId, parts } : e));
  return foldEvents(events);
}

describe("a shift two people share", () => {
  const board = splitBoard();

  it("names both wherever the booking is said", () => {
    expect(shiftStatusLine(board)).toBe("Covered by Rosa and Minh");
    expect(rosterLabel(board)).toMatch(/Covered by Rosa and Minh\.$/);
    expect(statusSentence(board)).toBe(`Covered. Rosa and Minh are booked for ${board.shift!.clientName}.`);
  });

  it("the receipt says who does which hours, and that it was two part offers, not a first yes", () => {
    const { container } = render(<ReceiptCard board={board} />);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(`Booked: Rosa and Minh for ${board.shift!.clientName}`);
    const text = container.textContent!.replace(/\u00A0/g, " ");
    expect(text).toMatch(/Rosa, 8:00 a\.m\.–10:00 a\.m\./);
    expect(text).toMatch(/Minh, 10:00 a\.m\.–12:00 p\.m\./);
    expect(text).toContain("Booked automatically: their hours cover the whole shift.");
    expect(text).not.toContain("first yes");
  });

  it("both calls read as booked and come first", () => {
    const lanes = orderLanes(board);
    expect(lanes.slice(0, 2).map((l) => l.firstName).sort()).toEqual(["Minh", "Rosa"]);
    for (const l of lanes.slice(0, 2)) expect(bookingFacts(l, board)).toEqual({ laneBooked: true, shiftTaken: true });
    expect(coachLine(board, { ...board.lanes.find((l) => l.firstName === "Minh")!, state: "won" })).toBe(COACH.won);
  });
});
