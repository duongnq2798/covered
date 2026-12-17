// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

describe("the hold's CSS", () => {
  const css = readFileSync(fileURLToPath(new URL("../src/approval/approval.module.css", import.meta.url)), "utf8");
  const block = (start: string): string => {
    const from = css.indexOf(start);
    expect(from, start).toBeGreaterThanOrEqual(0);
    let depth = 0;
    for (let i = css.indexOf("{", from); i < css.length; i++) {
      if (css[i] === "{") depth++;
      if (css[i] === "}" && --depth === 0) return css.slice(from, i + 1);
    }
    throw new Error(`unclosed ${start}`);
  };

  it("fills and shakes only when motion is allowed", () => {
    const motion = block("@media (prefers-reduced-motion: no-preference)");
    expect(motion).toContain("var(--dur-hold)");
    expect(motion).toContain("nudge-a");
    expect(motion).toContain("nudge-b");
    // Nothing outside that block animates or transitions the fill or the shake.
    const outside = css.replace(motion, "");
    expect(outside).not.toMatch(/animation\s*:/);
    expect(outside).not.toContain("--dur-hold");
  });

  it("under reduced motion nothing moves: progress is an opacity change, with no transform or animation", () => {
    const reduced = block("@media (prefers-reduced-motion: reduce)");
    expect(reduced).toContain("opacity");
    expect(reduced).not.toMatch(/animation|translate|scale/);
    expect(reduced).toContain("var(--dur-reduced)");
  });

  it("keeps the label in the base colour in every phase, and reveals an on-covered copy with the fill", () => {
    expect(block(".hold {")).toMatch(/color:\s*var\(--covered\)/);
    expect(css).not.toMatch(/\[data-phase="(?:holding|booking|confirming|notifying|done)"\]\s*\.hold\s*\{[^}]*color/);
    expect(block(".wipeLabel {")).toMatch(/color:\s*var\(--on-covered\)/);
    expect(block(".wipe {")).toContain("overflow: hidden");
    const motion = block("@media (prefers-reduced-motion: no-preference)");
    // The window and the label inside it travel the same distance in opposite directions, on the same clock: only transform moves.
    expect(block(".wipe {")).toContain("translateX(-100%)");
    expect(block(".wipeLabel {")).toContain("translateX(100%)");
    expect(motion).toContain(".wipeLabel");
    expect(motion).toMatch(/\.wipeLabel\s*\{[^}]*transition: transform var\(--dur-hold\) linear/);
  });

  it("is as wide as its column up to 28rem, and has no touch callout", () => {
    const hold = block(".hold {");
    expect(hold).toMatch(/width:\s*100%/);
    expect(hold).toMatch(/max-width:\s*28rem/);
    expect(hold).toContain("-webkit-touch-callout: none");
  });

  it("stacks the hint and the status in one grid cell, so the idle live region leaves no void", () => {
    expect(block(".notes {")).toMatch(/display:\s*grid/);
    expect(block(".hint {")).toMatch(/grid-area:\s*1\s*\/\s*1/);
    expect(block(".status {")).toMatch(/grid-area:\s*1\s*\/\s*1/);
    expect(block(".status {")).not.toMatch(/min-height/);
    expect(block('.hint[data-covered="true"] {')).toMatch(/visibility:\s*hidden/);
  });
});
