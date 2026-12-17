// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../src/ui/site-header.module.css", import.meta.url), "utf8");
const block = (source: string, head: string) => {
  const at = source.indexOf(head);
  if (at < 0) return "";
  const open = source.indexOf("{", at);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    if (source[i] === "}" && --depth === 0) return source.slice(open + 1, i);
  }
  return "";
};

// At 150% text zoom on a 360 px phone the nav measured 368 px wide, and 481 px at 200% (WCAG 1.4.4, 1.4.10): the header
// must reflow instead of scrolling sideways. The real-browser proof is web/e2e/zoom.spec.ts; this pins the mechanism.
describe("the site header reflows under text zoom", () => {
  it("lets the brand and the nav wrap onto two lines, and the nav's own links wrap too", () => {
    expect(block(css, ".row ")).toMatch(/flex-wrap:\s*wrap/);
    expect(block(css, ".nav ul")).toMatch(/flex-wrap:\s*wrap/);
  });

  it("never fixes the header's height or hides its overflow, so wrapped lines are never clipped", () => {
    expect(block(css, ".row ")).toMatch(/min-height:/);
    expect(block(css, ".row ")).not.toMatch(/(?<!min-)height:/);
    expect(css).not.toMatch(/overflow(?:-x)?:\s*(?:hidden|clip)/);
  });
});
