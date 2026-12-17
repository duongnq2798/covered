import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StaffChip } from "../src/staff/staff-chip";

const answer = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("StaffChip", () => {
  it("reserves its place while checking (no layout shift), then shows the person", async () => {
    const { container } = render(<StaffChip fetchImpl={answer(200, { session: { name: "Dana", role: "owner", sandboxId: "demo" } })} />);
    expect(container.querySelector("[data-state='checking']")).toBeTruthy();
    expect(await screen.findByRole("link", { name: "Signed in as Dana" })).toBeTruthy();
  });
  // Lighthouse: the session request went out with the page's own and delayed its first content; it now waits for a paint.
  it("asks who is signed in only after the first paint", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
    try {
      const fetchImpl = answer(200, { session: null });
      const view = render(<StaffChip fetchImpl={fetchImpl} />);
      expect(fetchImpl).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(40); // a frame (16 ms), then a task
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      view.unmount();
      const early = answer(200, { session: null });
      render(<StaffChip fetchImpl={early} />).unmount();
      await vi.advanceTimersByTimeAsync(40); // a frame (16 ms), then a task
      expect(early).not.toHaveBeenCalled(); // gone before the paint: never asked
    } finally {
      vi.useRealTimers();
    }
  });
  it("offers sign-in when signed out, and nothing at all when the server has no sign-in", async () => {
    render(<StaffChip fetchImpl={answer(200, { session: null })} />);
    expect(await screen.findByRole("link", { name: "Staff sign-in" })).toBeTruthy();
    const off = render(<StaffChip fetchImpl={answer(404, {})} />);
    await vi.waitFor(() => expect(off.container.querySelector("[data-state='off']")).toBeTruthy());
    expect(off.container.querySelector("a")).toBeNull();
  });
});

describe("the header's account slot", () => {
  it("shows what a page passes, inside the header, and nothing when it passes nothing", async () => {
    const { PageFrame } = await import("../src/ui/page-frame");
    const withChip = render(<PageFrame account={<span data-testid="acct">chip</span>}><h1>Page</h1></PageFrame>);
    expect(withChip.container.querySelector("header [data-testid='acct']")).toBeTruthy();
    withChip.unmount();
    const without = render(<PageFrame><h1>Page</h1></PageFrame>);
    expect(without.container.querySelector("header")!.querySelectorAll("[data-testid='acct']")).toHaveLength(0);
  });

  // Lighthouse measured CLS on /status and the replay: the nav moved when the chip changed from checking (empty) to
  // "Staff sign-in", and when the page's code arrived with a chip its loading frame had not reserved.
  it("holds the signed-out label's width under the chip in every state, so the nav never moves when the chip fills in", async () => {
    const { PageFrame } = await import("../src/ui/page-frame");
    const { container } = render(<PageFrame account={<StaffChip fetchImpl={vi.fn(() => new Promise<Response>(() => {})) as unknown as typeof fetch} />}><h1>Page</h1></PageFrame>);
    const slot = container.querySelector("header [data-account]")!;
    expect(slot.querySelector("[data-state='checking']")).toBeTruthy();
    const sizer = slot.querySelector("[data-sizer]")!;
    expect(sizer.textContent).toBe("Staff sign-in");
    expect(sizer.getAttribute("aria-hidden")).toBe("true");
  });
});
