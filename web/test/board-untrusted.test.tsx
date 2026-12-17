import { foldEvents, type BoardState } from "@shared/board-reducer";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BoardView, statusSentence } from "../src/board/board-view";
import { rosterLabel } from "../src/board/roster";
import { RosterStrip } from "../src/board/roster-strip";
import { demoRun } from "../src/runs/demo-run";

const filled = foldEvents(demoRun.events);
const BIDI = new RegExp(String.raw`[\u202A-\u202E\u2066-\u2069\u200B]`);
const EVIL = "Eve" + String.fromCharCode(0x202e) + "nihtyna" + String.fromCharCode(0x200b);
const LONG = "N".repeat(300);
const named = (name: string): BoardState => ({
  ...filled,
  shift: { ...filled.shift!, clientName: name },
  callout: { ...filled.callout!, firstName: name },
  receipt: { ...filled.receipt!, firstName: name },
});
const pending = (name: string): BoardState => ({
  ...filled, status: "PENDING_APPROVAL", receipt: null,
  pending: { attemptId: "a1", caregiverId: "cg_1", firstName: name, holdUntil: "2026-12-10T13:00:00.000Z", onTimeout: "keep_waiting" },
});

describe("outside names on the Board are cleaned (the same rule as every other untrusted text)", () => {
  it("shows the client and caller names in the h1 and the call-out line as cleaned text in <bdi>", () => {
    const { container } = render(<BoardView board={named(EVIL)} now={new Date(filled.asOf!)} snapping={false} source="sim" campaignId="cmp_demo_run" />);
    const h1 = container.querySelector("h1")!;
    expect(h1.querySelector("bdi")).not.toBeNull();
    expect(h1.textContent).not.toMatch(BIDI);
    expect(h1.textContent).toContain("Evenihtyna");
    const meta = container.querySelector("[class*=callout]")!;
    expect(meta.querySelector("bdi")).not.toBeNull();
    expect(meta.textContent).not.toMatch(BIDI);
  });

  it("truncates an over-long name in the h1", () => {
    const { container } = render(<BoardView board={named(LONG)} now={new Date(filled.asOf!)} snapping={false} source="sim" campaignId="cmp_demo_run" />);
    expect(container.querySelector("h1")!.textContent!.length).toBeLessThan(120);
  });

  it("cleans the names in the live-region sentence", () => {
    expect(statusSentence(named(EVIL))).not.toMatch(BIDI);
    expect(statusSentence(named(EVIL))).toContain("Evenihtyna is booked for Evenihtyna.");
    expect(statusSentence(pending(EVIL))).not.toMatch(BIDI);
    expect(statusSentence(pending(LONG)).length).toBeLessThan(120);
    expect(statusSentence(named(LONG)).length).toBeLessThan(200);
  });

  it("cleans every name in the roster's aria-label and the block's title", () => {
    for (const board of [named(EVIL), pending(EVIL), named(LONG), pending(LONG)]) {
      const label = rosterLabel(board);
      expect(label).not.toMatch(BIDI);
      expect(label.length).toBeLessThan(260);
    }
    const { container } = render(<RosterStrip board={named(EVIL)} />);
    const block = container.querySelector("[data-roster-state]")!;
    expect(block.getAttribute("title")).not.toMatch(BIDI);
    const long = render(<RosterStrip board={named(LONG)} />);
    expect(long.container.querySelector("[data-roster-state]")!.getAttribute("title")!.length).toBeLessThan(80);
  });
});
