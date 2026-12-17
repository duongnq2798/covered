import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DEMO_VIDEO_ID, demoEmbedUrl } from "../src/site";
import { DemoVideo } from "../src/ui/demo-video";
import { SiteHeader } from "../src/ui/site-header";

describe("demoEmbedUrl", () => {
  it("builds the privacy-enhanced embed for an 11-character id and refuses anything else", () => {
    expect(demoEmbedUrl("dQw4w9WgXcQ")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&modestbranding=1");
    for (const bad of [null, "", "short", "dQw4w9WgXcQ1", "dQw4w9WgX/Q", "dQw4w9WgX\"Q"]) expect(demoEmbedUrl(bad), String(bad)).toBeNull();
  });

  it("the site's own id, once set, is a real one", () => {
    if (DEMO_VIDEO_ID !== null) expect(demoEmbedUrl(DEMO_VIDEO_ID)).not.toBeNull();
  });
});

describe("DemoVideo", () => {
  it("draws nothing without a video", () => {
    const { container } = render(<DemoVideo videoId={null} />);
    expect(container.innerHTML).toBe("");
  });

  it("loads the player only when opened, and removes it on close", () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event("close")); };
    render(<DemoVideo videoId="dQw4w9WgXcQ" />);
    expect(document.querySelector("iframe")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /watch the demo/i }));
    const frame = document.querySelector("iframe")!;
    expect(frame.getAttribute("src")).toContain("youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(frame.getAttribute("referrerpolicy")).toBe("strict-origin-when-cross-origin");
    fireEvent.click(screen.getByRole("button", { name: "Close", hidden: true }));
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("the header's form opens the same player, named by its word", () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    render(<SiteHeader videoId="dQw4w9WgXcQ" />);
    const button = screen.getByRole("button", { name: "Watch demo" });
    expect(button.getAttribute("aria-haspopup")).toBe("dialog");
    fireEvent.click(button);
    expect(document.querySelector("iframe")?.getAttribute("src")).toContain("youtube-nocookie.com/embed/dQw4w9WgXcQ");
  });

  it("the header draws no button while there is no video", () => {
    render(<SiteHeader videoId={null} />);
    expect(screen.queryByRole("button", { name: /watch/i })).toBeNull();
  });
});
