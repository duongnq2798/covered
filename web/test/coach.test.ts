import { describe, expect, it } from "vitest";
import { coachLine, quickReplies } from "../src/tryit/coach";
import ringing from "./fixtures/tryit-ringing.json";
import offered from "./fixtures/tryit-offered.json";
import partial from "./fixtures/tryit-partial.json";
import won from "./fixtures/tryit-won.json";
import declined from "./fixtures/tryit-declined.json";
import missed from "./fixtures/tryit-missed.json";
import dropped from "./fixtures/tryit-dropped.json";
import type { BoardState } from "@shared/board-reducer";

const minh = (b: BoardState) => b.lanes.find((l) => l.firstName === "Minh")!;
describe("coachLine", () => {
  it.each([
    ["ringing", ringing, null],
    ["after the offer", offered, "Ask where it is, or say you can only come at 9 a.m."],
    ["after a partial offer", partial, "Covered checks the rules before it agrees to part of a shift."],
    ["after won", won, "That booking is real in this run: watch the Board."],
    ["after a decline", declined, "Watch Covered move on to the next people."],
    ["a missed call", missed, null],
    ["a dropped call", dropped, null],
  ])("%s", (_name, board, line) => {
    const b = board as unknown as BoardState;
    expect(coachLine(b, minh(b))).toBe(line);
  });

  it("after the judge has replied, and before any outcome, it stays quiet", () => {
    const b = offered as unknown as BoardState;
    const lane = minh(b);
    const replied = { ...lane, turns: [...lane.turns, { speaker: "person" as const, text: "Where is it?", interrupted: false, at: lane.turns.at(-1)!.at }] };
    expect(coachLine(b, replied)).toBeNull();
  });

  it("says booked only once accept_shift has won: a yes still waiting for the receipt gets no booking line", () => {
    const b = won as unknown as BoardState;
    const lane = minh(b);
    expect(coachLine({ ...b, receipt: null, status: "DIALING" }, { ...lane, state: "held" })).not.toBe("That booking is real in this run: watch the Board.");
  });

  it("no lane: nothing", () => {
    expect(coachLine(ringing as unknown as BoardState, null)).toBeNull();
  });

  // The fixture's shift is 8:00 a.m.-12:00 p.m. in New York. A run's shift can start at another hour (the VPS run started
  // at 10 a.m.), so the late time is always an hour after this run's start, never a fixed "9".
  describe("the late arrival it suggests follows this run's shift", () => {
    const base = offered as unknown as BoardState;
    const shiftAt = (startAt: string, endAt: string): BoardState => ({ ...base, shift: { ...base.shift!, startAt, endAt } });

    it.each([
      ["8:00 a.m. start", "2026-12-10T13:00:00.000Z", "2026-12-10T17:00:00.000Z", "9 a.m."],
      ["10:00 a.m. start", "2026-12-10T15:00:00.000Z", "2026-12-10T19:00:00.000Z", "11 a.m."],
      ["9:30 a.m. start", "2026-12-10T14:30:00.000Z", "2026-12-10T18:30:00.000Z", "10:30 a.m."],
      ["11:00 a.m. start", "2026-12-10T16:00:00.000Z", "2026-12-10T20:00:00.000Z", "12 p.m."],
    ])("%s", (_name, startAt, endAt, late) => {
      const b = shiftAt(startAt, endAt);
      expect(coachLine(b, minh(b))).toBe(`Ask where it is, or say you can only come at ${late}`); // the time's "a.m." is the full stop
      expect(quickReplies(b)).toEqual(["Yes, I can take it", `I can only come at ${late}`, "No, sorry"]);
    });

    it("a shift too short to join an hour late offers no late arrival", () => {
      const b = shiftAt("2026-12-10T13:00:00.000Z", "2026-12-10T14:00:00.000Z");
      expect(coachLine(b, minh(b))).toBe("Ask where it is.");
      expect(quickReplies(b)).toEqual(["Yes, I can take it", "No, sorry"]);
    });

    it("no shift on the Board yet: no late arrival is named", () => {
      const b: BoardState = { ...base, shift: null };
      expect(quickReplies(b)).toEqual(["Yes, I can take it", "No, sorry"]);
      expect(quickReplies(null)).toEqual(["Yes, I can take it", "No, sorry"]);
    });

    it("the reply is plain text: no non-breaking space goes into the chat", () => {
      expect(quickReplies(base).join("")).not.toContain(String.fromCharCode(0xa0));
    });
  });
});
