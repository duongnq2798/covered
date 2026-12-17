import type { StreamSnapshot } from "@shared/api";
import { foldEvents } from "@shared/board-reducer";
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardPage } from "../src/pages/board-page";
import { LandingPage } from "../src/pages/landing-page";
import { NotFoundPage } from "../src/pages/not-found";
import { ReplayPage } from "../src/pages/replay-page";
import { demoRun } from "../src/runs/demo-run";
import { FakeEventSource, fakeDeps } from "./fake-event-source";

const NBSP = String.fromCharCode(0xa0);
beforeEach(() => {
  document.title = "stale";
  FakeEventSource.instances = [];
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => vi.unstubAllGlobals());

describe("document titles (set in an effect, never while rendering)", () => {
  it("names the Board by its client and shift once the snapshot is in", () => {
    render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    expect(document.title).toBe("Board · Covered");
    const snap: StreamSnapshot = { board: foldEvents(demoRun.events), serverNow: demoRun.events.at(-1)!.at, canApprove: false, source: "sim" };
    act(() => FakeEventSource.latest().emit("snapshot", snap));
    expect(document.title).toBe(`Board · Mrs. Alvarez, 8:00${NBSP}a.m. · Covered`);
  });

  it("names the replay by what the run is, not by the whole sentence the page prints", async () => {
    render(<ReplayPage campaignId="cmp_demo_run" fetchImpl={(async () => { throw new Error("none"); }) as unknown as typeof fetch} />);
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(document.title).toBe("Replay · Simulated run · Covered");
  });

  it("names the not-found page, and the landing restores its own title", () => {
    render(<NotFoundPage />);
    expect(document.title).toBe("Not found · Covered");
    render(<LandingPage />);
    expect(document.title).toBe("Covered: call in sick, go back to bed");
  });
});
