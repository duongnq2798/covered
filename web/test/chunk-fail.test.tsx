import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/app";
import { reloadOnceOnPreloadError } from "../src/chunk-reload";

vi.mock("../src/pages/board-page", () => { throw new Error("Failed to fetch dynamically imported module"); });
vi.mock("../src/pages/replay-page", () => { throw new Error("Unable to preload CSS"); });
vi.mock("../src/pages/status-page", () => { throw new Error("error loading dynamically imported module"); });

beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => {
  vi.restoreAllMocks();
  window.history.pushState(null, "", "/");
});

describe("a route whose code does not load (offline, a stale deploy)", () => {
  for (const [path, name] of [["/board/cmp_x", "Board"], ["/campaigns/cmp_y/replay", "replay"], ["/status", "status page"]] as const) {
    it(`keeps the page frame and says so for the ${name}`, async () => {
      window.history.pushState(null, "", path);
      const { container } = render(<App />);
      expect(await screen.findByRole("heading", { level: 1, name: "This page did not load" })).toBeTruthy();
      expect(container.querySelector("[data-proof]")).not.toBeNull();
      expect(container.querySelector("header")).not.toBeNull();
      expect(container.querySelector("footer")).not.toBeNull();
      expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
      expect(screen.getByRole("alert").textContent).toContain("Check your connection, then reload.");
      expect(screen.getByRole("alert").textContent).toContain("chunk_load");
      expect(screen.getByRole("button", { name: /reload/i })).toBeTruthy();
    });
  }
});

describe("reloadOnceOnPreloadError", () => {
  const mk = () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    const reload = vi.fn();
    const ev = { preventDefault: vi.fn() };
    return { storage, reload, ev };
  };
  it("reloads once, holds off a second failure right after, and allows a later one", () => {
    const { storage, reload, ev } = mk();
    reloadOnceOnPreloadError(ev, storage, reload, true, 1_000_000);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(ev.preventDefault).toHaveBeenCalled();
    reloadOnceOnPreloadError(ev, storage, reload, true, 1_000_000 + 9_999);
    expect(reload).toHaveBeenCalledTimes(1);
    reloadOnceOnPreloadError(ev, storage, reload, true, 1_000_000 + 10_000);
    expect(reload).toHaveBeenCalledTimes(2);
  });
  it("leaves the designed error alone when the browser is offline", () => {
    const { storage, reload, ev } = mk();
    reloadOnceOnPreloadError(ev, storage, reload, false);
    expect(reload).not.toHaveBeenCalled();
    expect(ev.preventDefault).not.toHaveBeenCalled();
  });
  it("does not loop when storage is unavailable", () => {
    const { reload, ev } = mk();
    const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
    reloadOnceOnPreloadError(ev, broken, reload);
    expect(reload).not.toHaveBeenCalled();
  });
});
