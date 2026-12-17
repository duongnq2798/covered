import { foldEvents } from "@shared/board-reducer";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardPage } from "../src/pages/board-page";
import { demoRun } from "../src/runs/demo-run";
import { FakeEventSource, fakeDeps } from "./fake-event-source";

// No act() here: act flushes passive effects and hides the first painted frame. A MutationObserver sees every commit.
const events = demoRun.events;
const opened = Date.parse(foldEvents(events).openedAt!);
const settle = () => new Promise((r) => setTimeout(r, 20));
let root: Root | null = null;
let host: HTMLElement | null = null;

beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false; FakeEventSource.instances = []; });
afterEach(() => {
  root?.unmount();
  host?.remove();
  vi.useRealTimers();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

describe("the first frame after a snapshot", () => {
  it.each([10 * 60_000, -10 * 60_000, 5 * 365 * 86_400_000])("already shows the server's time with the device clock %i ms off", async (skew) => {
    const serverNow = opened + 38_000;
    // performance.now is faked too: the elapsed time the clock adds is then exactly what the test advances, never a loaded machine's real delay.
    vi.useFakeTimers({ toFake: ["Date", "performance", "setInterval"], now: new Date(serverNow + skew) });
    host = document.createElement("div");
    document.body.append(host);
    const seen: string[] = [];
    new MutationObserver(() => {
      const t = host!.querySelector("p[data-status] time");
      if (t) seen.push(t.textContent!);
    }).observe(host, { subtree: true, childList: true, characterData: true });
    root = createRoot(host);
    root.render(createElement(BoardPage, { campaignId: "cmp_demo_run", deps: fakeDeps() }));
    for (let i = 0; i < 10 && FakeEventSource.instances.length === 0; i++) await settle();
    FakeEventSource.latest().emit("snapshot", { board: foldEvents(events.slice(0, 12)), serverNow: new Date(serverNow).toISOString(), canApprove: false, source: "sim" });
    for (let i = 0; i < 3; i++) await settle();
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[0]).toBe("0:38");
    expect(new Set(seen)).toEqual(new Set(["0:38"]));
  });

  it("is not moved by the device clock being changed after the snapshot (NTP step, user edit)", async () => {
    const serverNow = opened + 38_000;
    vi.useFakeTimers({ toFake: ["Date", "performance", "setInterval"], now: new Date(serverNow) });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    root.render(createElement(BoardPage, { campaignId: "cmp_demo_run", deps: fakeDeps() }));
    for (let i = 0; i < 10 && FakeEventSource.instances.length === 0; i++) await settle();
    FakeEventSource.latest().emit("snapshot", { board: foldEvents(events.slice(0, 12)), serverNow: new Date(serverNow).toISOString(), canApprove: false, source: "sim" });
    await settle();
    vi.setSystemTime(new Date(serverNow + 3_600_000)); // the device clock jumps an hour
    await vi.advanceTimersByTimeAsync(1_100); // one tick of the clock, by the fake clock
    await settle();
    const shown = host.querySelector("p[data-status] time")!.textContent!;
    expect(shown).toBe("0:39");
  });
});
