// @vitest-environment node
// Older eyes (spec §3.1): Board body text is at least 17 px.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Board type size", () => {
  it("sets the Board's body to at least 17 px", () => {
    const css = readFileSync(new URL("../src/board/board.module.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.board\s*\{[^}]*font-size:\s*max\(var\(--step-body\),\s*1\.0625rem\)/);
  });
});

describe("Board wide layout (review Minor 1)", () => {
  it("lets the shift card span two rows, so What happened starts right under Needs you", () => {
    const css = readFileSync(new URL("../src/board/board.module.css", import.meta.url), "utf8");
    expect(css).toMatch(/grid-template-areas:\s*"shift needs"\s*"shift side"\s*"main side"\s*"why side"\s*"tech tech"/);
  });
});
