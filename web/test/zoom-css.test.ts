// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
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

// Real-browser proof is web/e2e/zoom.spec.ts (a 32 px root at 320/360/390 px). These pin the mechanisms that proof found.
describe("text zoom never widens the landing", () => {
  it("lets the scrubber's readout drop to its own row under an em query (em follows the zoom, px does not)", () => {
    const css = read("../src/replay/scrubber.module.css");
    const narrow = block(css, "@media (max-width: 22em)");
    expect(narrow).toMatch(/\.readout\s*\{[^}]*grid-column:\s*1 \/ -1/);
    expect(block(narrow, ".bar")).toMatch(/grid-template-columns:\s*auto minmax\(0, 1fr\)/);
  });

  it("lets a person row in the frame wrap its words instead of widening a narrow phone", () => {
    const css = read("../src/landing/product-frame.module.css");
    expect(block(css, ".person {")).toMatch(/grid-template-columns:\s*auto minmax\(0, 1fr\)/);
    expect(block(css, ".name {")).toMatch(/min-inline-size:\s*0/);
    // At 200 % text on a phone (an em query, so the root font size counts) a person is a ruled row, and the word may wrap.
    expect(block(css, "@media (max-width: 15em)")).toMatch(/grid-template-areas:\s*"avatar" "name" "pill"/);
    // From 125 % text on a phone (20em or narrower) a word may wrap; its invisible copies keep the pill's height fixed.
    expect(block(read("../src/ui/crossfade-word.module.css"), "@media (max-width: 20em)")).toMatch(/white-space:\s*normal/);
    expect(block(css, "@media (max-width: 20em)")).toMatch(/grid-template-areas:\s*"avatar name" "pill pill"/);
    // The phase tabs wrap as boxes as wide as their words, never into columns narrower than a time.
    expect(block(read("../src/landing/hero.module.css"), ".phases {")).toMatch(/flex-wrap:\s*wrap/);
  });
});
