// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { forbiddenInEntry, linkedStylesheets } from "../scripts/prerender";

const SRC = join(__dirname, "..", "src");
const read = (f: string) => readFileSync(join(SRC, f), "utf8");

describe("the landing's entry chunk carries no Board-only code", () => {
  it("imports the words from a pure module, not from the Board's components", () => {
    // Every landing module may take words from board/words (pure) or words/, never a Board component.
    for (const f of readdirSync(join(SRC, "landing")).filter((n) => /\.tsx?$/.test(n))) {
      const text = read(`landing/${f}`);
      for (const m of text.matchAll(/from "\.\.\/board\/([\w-]+)"/g)) expect(m[1], `landing/${f}`).toBe("words");
      for (const heavy of ["board/people", "board/why-panel", "board/shift-card", "board/needs-you", "board/board-view"]) expect(text, `landing/${f}: ${heavy}`).not.toContain(heavy);
    }
    expect(read("landing/sections.tsx")).toMatch(/from "\.\.\/words\/vocabulary"/);
    expect(read("words/vocabulary.ts")).not.toMatch(/\.css["']|from "react|<\/\w+>/);
    const words = read("board/words.ts");
    expect(words).not.toMatch(/\.css["']|from "react|<\/\w+>/);
    for (const board of ["why-panel.tsx", "shift-card.tsx", "needs-you.tsx"]) expect(read(`board/${board}`)).toContain('from "./words"');
  });

  it("finds Board copy and Board classes in a built entry", () => {
    expect(forbiddenInEntry("var a='Auto-book the first yes'", "")).toEqual(["Auto-book the first yes"]);
    expect(forbiddenInEntry("x", "._turns_ab12{}")).toEqual([]);
    expect(forbiddenInEntry("Tool calls Covered before the deadline", ".a{}")).toEqual(["Tool calls", "Covered before the deadline"]);
    expect(forbiddenInEntry("clean", ".x{}")).toEqual([]);
  });

  it("reads the stylesheets linked from index.html, not every css file", () => {
    const html = '<link rel="stylesheet" crossorigin href="/assets/index-A1.css"><link rel="modulepreload" href="/assets/x.js">';
    expect(linkedStylesheets(html)).toEqual(["index-A1.css"]);
  });
});
