import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/app";

vi.mock("../src/pages/board-page", () => ({ BoardPage: ({ campaignId }: { campaignId: string }) => <h1>Board of {campaignId}</h1> }));
vi.mock("../src/pages/replay-page", () => ({ ReplayPage: ({ campaignId }: { campaignId: string }) => <h1>Replay of {campaignId}</h1> }));

vi.mock("../src/pages/status-page", () => ({ StatusPage: () => <h1>Status of the server</h1> }));

afterEach(() => window.history.pushState(null, "", "/"));

describe("route-level code splitting", () => {
  it("shows a designed fallback with the page's one h1 while the Board's code loads, then the page", async () => {
    window.history.pushState(null, "", "/board/cmp_x");
    render(<App />);
    expect(screen.getByRole("status", { name: "Loading the Board" })).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("main")).toBeTruthy();
    expect(await screen.findByText("Board of cmp_x")).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("does the same for the replay", async () => {
    window.history.pushState(null, "", "/campaigns/cmp_y/replay");
    render(<App />);
    expect(screen.getByRole("status", { name: "Loading the replay" })).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(await screen.findByText("Replay of cmp_y")).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("does the same for the status page", async () => {
    window.history.pushState(null, "", "/status");
    render(<App />);
    expect(screen.getByRole("status", { name: "Loading the status page" })).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(await screen.findByText("Status of the server")).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("keeps the landing and the not-found page out of the lazy path", () => {
    window.history.pushState(null, "", "/nowhere");
    render(<App />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Nothing here");
  });
});
