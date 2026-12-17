// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const hero = readFileSync(new URL("../src/landing/hero.module.css", import.meta.url), "utf8");
const line = readFileSync(new URL("../src/status/live-line.module.css", import.meta.url), "utf8");
const block = (css: string, head: string) => {
  const at = css.indexOf(head);
  if (at < 0) return "";
  const open = css.indexOf("{", at);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}" && --depth === 0) return css.slice(open + 1, i);
  }
  return "";
};

describe("the live line's reserved slot (nothing moves when it arrives)", () => {
  it("reserves one line, and two lines under 20em (em, so text zoom counts; the longest line, about 16em, fits one line above it)", () => {
    expect(block(hero, ".live ")).toMatch(/min-height:\s*1\.5rem/);
    expect(block(hero, ".live ")).not.toMatch(/(?<!min-)height:\s*1\.5rem/);
    const narrow = block(hero, "@media (max-width: 20em)");
    expect(block(narrow, ".live")).toMatch(/min-height:\s*3rem/);
  });
  it("does not wrap above 20em, wraps under it, with the dot on the first line", () => {
    expect(block(line, ".line ")).toMatch(/white-space:\s*nowrap/);
    expect(block(block(line, "@media (max-width: 20em)"), ".line")).toMatch(/white-space:\s*normal/);
    expect(block(line, ".line > svg")).toMatch(/margin-top:/);
    expect(block(line, ".line ")).toMatch(/align-items:\s*flex-start/);
  });
});
