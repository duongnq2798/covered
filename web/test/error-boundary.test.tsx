import type { StreamSnapshot } from "@shared/api";
import { foldEvents } from "@shared/board-reducer";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardPage } from "../src/pages/board-page";
import { ErrorBoundary } from "../src/ui/error-boundary";
import { PageFrame } from "../src/ui/page-frame";
import { demoRun } from "../src/runs/demo-run";
import { FakeEventSource, fakeDeps } from "./fake-event-source";

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.spyOn(console, "error").mockImplementation(() => {}); // React logs the caught render error
});
afterEach(() => vi.restoreAllMocks());

function Boom(): never {
  throw new Error("render failed");
}

describe("ErrorBoundary", () => {
  it("keeps the frame and gives the page an h1 and a designed error when a child throws while rendering", () => {
    const { container } = render(<PageFrame><ErrorBoundary heading="The Board" title="Couldn't draw this" hint="Something in the data is unusable." code="draw_failed"><Boom /></ErrorBoundary></PageFrame>);
    expect(screen.getByRole("heading", { level: 1, name: "The Board" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("draw_failed");
    expect(container.textContent).toContain("Every step here is written down");
    expect(document.getElementById("main")).not.toBeNull();
  });

  it("clears itself when the reset key changes", () => {
    let boom = true;
    const Maybe = () => { if (boom) throw new Error("x"); return <p>fine now</p>; };
    const ui = (k: number) => <ErrorBoundary heading="H" title="T" hint="h" code="c" resetKey={k}><Maybe /></ErrorBoundary>;
    const { rerender } = render(ui(1));
    expect(screen.getByRole("alert")).toBeTruthy();
    boom = false;
    rerender(ui(2));
    expect(screen.getByText("fine now")).toBeTruthy();
  });

  it("offers Try again only when asked to, and it re-renders the child", () => {
    let boom = true;
    const Maybe = () => { if (boom) throw new Error("x"); return <p>fine now</p>; };
    const { rerender } = render(<ErrorBoundary heading="H" title="T" hint="h" code="c"><Maybe /></ErrorBoundary>);
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    rerender(<ErrorBoundary heading="H" title="T" hint="h" code="c" retry><Maybe /></ErrorBoundary>);
    boom = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByText("fine now")).toBeTruthy();
  });
});

describe("the live Board under the boundary", () => {
  it("keeps the page frame and an h1 when the Board's data cannot be drawn", () => {
    const board = { ...foldEvents(demoRun.events.slice(0, 12)), tz: "Mars/Olympus" };
    const { container } = render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    const snapshot: StreamSnapshot = { board, serverNow: demoRun.events[11]!.at, canApprove: false, source: "sim" };
    act(() => FakeEventSource.latest().emit("snapshot", snapshot));
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(container.textContent).toContain("Every step here is written down");
  });
});
