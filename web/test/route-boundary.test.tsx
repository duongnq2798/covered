import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/app";
import { navigate } from "../src/router";

vi.mock("../src/pages/board-page", () => { throw new Error("Failed to fetch dynamically imported module"); });
vi.mock("../src/pages/replay-page", () => ({ ReplayPage: ({ campaignId }: { campaignId: string }) => <h1>Replay of {campaignId}</h1> }));
vi.mock("../src/pages/status-page", () => ({ StatusPage: () => <h1>Status page</h1> }));

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => {
  vi.restoreAllMocks();
  window.history.pushState(null, "", "/");
});

describe("the chunk-error boundary resets when the route changes", () => {
  it("shows a working page after a failed one, without a reload", async () => {
    window.history.pushState(null, "", "/board/cmp_x");
    render(<App />);
    expect(await screen.findByRole("heading", { level: 1, name: "This page did not load" })).toBeTruthy();
    act(() => navigate("/campaigns/cmp_y/replay"));
    expect(await screen.findByText("Replay of cmp_y")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    act(() => navigate("/board/cmp_x"));
    expect(await screen.findByRole("heading", { level: 1, name: "This page did not load" })).toBeTruthy();
    act(() => navigate("/status"));
    expect(await screen.findByText("Status page")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
