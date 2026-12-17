// @vitest-environment node
// The moment of covering replaces the 2a Snap (spec §3.5, ruling B10; preflight D7 moved this test into Task 10).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../src/board/board.module.css", import.meta.url), "utf8");

describe("the moment of covering (ruling B10)", () => {
  it("settles the winner row and the status stamp only while data-snap is on, with the settle token", () => {
    expect(css).toMatch(/\.board\[data-snap="on"\] li\[data-key\]\[data-state="covered"\][^{]*\{[^}]*animation:\s*settle var\(--dur-settle\)/);
    expect(css).toMatch(/\.board\[data-snap="on"\] \.stamp\[data-state="covered"\][^{]*\{[^}]*animation:\s*settle var\(--dur-settle\)/);
    expect(css).toMatch(/\.board\[data-snap="on"\] \[data-receipt\][^{]*\{[^}]*animation:\s*rise var\(--dur-slow\)/);
  });
  it("crossfades instead under reduced motion", () => {
    expect(css).toMatch(/prefers-reduced-motion: reduce\)[\s\S]*\.board\[data-snap="on"\][\s\S]*animation:\s*fade-in var\(--dur-reduced\)/);
  });
  it("no longer carries the 2a snap keyframes", () => {
    expect(css).not.toMatch(/snap-win|snap-dim|snap-fill|snap-rise|@keyframes crossfade/);
  });
});
