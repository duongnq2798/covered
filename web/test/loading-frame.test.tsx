import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/app";

// Its own file: React.lazy caches a loaded page for the module's life, so each route here is loaded for the first time.
vi.mock("../src/pages/board-page", () => ({ BoardPage: ({ campaignId }: { campaignId: string }) => <h1>Board of {campaignId}</h1> }));
vi.mock("../src/pages/replay-page", () => ({ ReplayPage: ({ campaignId }: { campaignId: string }) => <h1>Replay of {campaignId}</h1> }));
vi.mock("../src/pages/status-page", () => ({ StatusPage: () => <h1>Status of the server</h1> }));

afterEach(() => window.history.pushState(null, "", "/"));

describe("a page's loading frame", () => {
  // Lighthouse measured CLS 0.55 on the replay: the footer sat under a short skeleton and was pushed down when the page
  // arrived, and the nav moved when the chip appeared. A loading frame holds the chip's slot and has no footer yet.
  for (const [path, label] of [["/board/cmp_x", "Loading the Board"], ["/campaigns/cmp_y/replay", "Loading the replay"], ["/status", "Loading the status page"]] as const) {
    it(`while ${path}'s code loads, holds the staff chip's slot and leaves the footer out`, async () => {
      window.history.pushState(null, "", path);
      const { container } = render(<App />);
      expect(screen.getByRole("status", { name: label })).toBeTruthy();
      expect(container.querySelector("header [data-account] [data-sizer]")).toBeTruthy();
      expect(container.querySelector("footer")).toBeNull();
      // The page itself (mocked here) brings its own frame and footer; the page tests check that footer.
      await screen.findByRole("heading", { level: 1, name: /of / });
    });
  }
});
