// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildFontsCss, FIRST_PAINT_FONTS, FONT_FILES, latinRange } from "../scripts/fonts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const WEB_SRC = join(ROOT, "web", "src");

function parseRanges(range: string): [number, number][] {
  return range.split(",").map((part) => {
    const [a, b] = part.trim().replace(/^U\+/i, "").split("-");
    return [Number.parseInt(a!, 16), Number.parseInt(b ?? a!, 16)];
  });
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx|css|json)$/.test(name) ? [p] : [];
  });
}

describe("self-hosted fonts", () => {
  it("are byte-for-byte the files published in the @fontsource packages", () => {
    for (const f of FONT_FILES) {
      const ours = readFileSync(join(WEB_SRC, "fonts", `${f.file}.woff2`));
      const theirs = readFileSync(join(ROOT, "node_modules", f.pkg, "files", `${f.file}.woff2`));
      expect(ours.equals(theirs), f.file).toBe(true);
    }
  });

  it("ship each family's SIL Open Font License", () => {
    for (const name of ["schibsted-grotesk", "instrument-sans", "dm-mono"]) {
      expect(readFileSync(join(ROOT, "web", "public", "fonts", `OFL-${name}.txt`), "utf8")).toContain("SIL Open Font License");
    }
  });

  it("match the generated fonts.css, so the fallback metrics come from the real files", async () => {
    const committed = readFileSync(join(WEB_SRC, "styles", "fonts.css"), "utf8").replace(/\r\n/g, "\n");
    expect(committed).toBe(await buildFontsCss());
  });

  it("give every fallback face its size and vertical metric overrides", async () => {
    const css = await buildFontsCss();
    for (const family of ["Schibsted Grotesk Fallback", "Instrument Sans Fallback", "DM Mono Fallback"]) {
      const faces = css.split("@font-face").filter((f) => f.includes(`font-family: "${family}"`));
      expect(faces.length, family).toBeGreaterThan(0);
      for (const face of faces) for (const prop of ["size-adjust", "ascent-override", "descent-override"]) expect(face, `${family} ${prop}`).toContain(prop);
    }
  });

  it("generate a metric-adjusted face for every Fallback family the tokens.css font stacks name", async () => {
    const tokens = readFileSync(join(WEB_SRC, "styles", "tokens.css"), "utf8");
    const css = await buildFontsCss();
    const families = new Set<string>();
    for (const decl of tokens.matchAll(/--font-[\w-]+:\s*([^;]+);/g)) {
      for (const m of decl[1]!.matchAll(/"([^"]+)"/g)) if (m[1]!.endsWith("Fallback")) families.add(m[1]!);
    }
    expect(families.size).toBeGreaterThanOrEqual(3);
    for (const family of families) {
      const faces = css.split("@font-face").filter((f) => f.includes(`font-family: "${family}";`));
      expect(faces.length, family).toBeGreaterThan(0);
      for (const face of faces) for (const prop of ["size-adjust", "ascent-override", "descent-override"]) expect(face, `${family} ${prop}`).toContain(prop);
    }
    expect(css).not.toMatch(/Fallback: /);
  });

  it("give every shipped face a fallback of the same weight and style", async () => {
    const css = await buildFontsCss();
    for (const f of FONT_FILES) {
      const faces = css.split("@font-face").filter((b) => b.includes(`font-family: "${f.family} Fallback";`)
        && b.includes(`font-weight: ${f.weight};`) && b.includes(`font-style: ${f.style};`));
      expect(faces, `${f.family} ${f.weight} ${f.style}`).toHaveLength(1);
    }
  });

  it("also stand in for the sans faces on Linux and ChromeOS, with the metric-compatible Arimo and Liberation Sans", async () => {
    const css = await buildFontsCss();
    const faces = css.split("@font-face").filter((f) => /font-family: "(?:Schibsted Grotesk|Instrument Sans) Fallback"/.test(f));
    expect(faces).toHaveLength(4);
    for (const face of faces) expect(face).toMatch(/local\(.Liberation Sans( Bold| Italic)?.\).*local\(.Arimo( Bold| Italic)?.\)/);
  });

  it("stands in for the 600 and 700 weights with the Bold faces on Linux, never the Regular ones", async () => {
    const css = await buildFontsCss();
    const faces = css.split("@font-face").filter((f) => /font-family: "(?:Schibsted Grotesk|Instrument Sans) Fallback"/.test(f));
    const bold = faces.filter((f) => /font-weight: (?:600|700);/.test(f));
    const regular = faces.filter((f) => f.includes("font-weight: 400") && f.includes("font-style: normal"));
    const italic = faces.filter((f) => f.includes("font-style: italic"));
    expect([bold.length, regular.length, italic.length]).toEqual([2, 1, 1]);
    for (const face of bold) {
      expect(face).toContain("local('Liberation Sans Bold')");
      expect(face).toContain("local('Arimo Bold')");
      expect(face).not.toMatch(/local\('(?:Liberation Sans|Arimo)'\)/);
    }
    for (const face of regular) {
      expect(face).toMatch(/local\('Liberation Sans'\)/);
      expect(face).not.toMatch(/Bold|Italic/);
    }
    for (const face of italic) {
      expect(face).toContain("local('Liberation Sans Italic')");
      expect(face).not.toContain("Bold");
    }
  });

  it("never swap a face after the first paint: every face is there by then or not at all", async () => {
    // A late face moved text (a button changed width when it arrived): the fallback is matched on average widths only.
    const css = await buildFontsCss();
    for (const f of FONT_FILES) {
      const face = css.split("@font-face").find((b) => b.includes(`url("../fonts/${f.file}.woff2")`))!;
      expect(face, f.file).toContain("font-display: optional;");
    }
    expect(css).not.toContain("font-display: swap");
  });

  it("preload only first-paint files that exist", () => {
    expect(FIRST_PAINT_FONTS.every((name) => FONT_FILES.some((f) => f.file === name))).toBe(true);
  });

  it("put the heading face and the body faces (400 and 600) on every first paint, nothing else", () => {
    expect(FIRST_PAINT_FONTS).toEqual(["schibsted-grotesk-latin-700-normal", "instrument-sans-latin-400-normal", "instrument-sans-latin-600-normal"]);
  });

  it("cover every character in our own source, copy and recorded runs", () => {
    const ranges = [...new Set(FONT_FILES.map((f) => f.pkg))].map((pkg) => parseRanges(latinRange(pkg)));
    const inRange = (cp: number) => ranges.every((r) => r.some(([a, b]) => cp >= a && cp <= b));
    const bad: string[] = [];
    for (const file of walk(WEB_SRC)) {
      for (const ch of new Set(readFileSync(file, "utf8"))) {
        const cp = ch.codePointAt(0)!;
        if (!inRange(cp)) bad.push(`${relative(WEB_SRC, file).replace(/\\/g, "/")}: U+${cp.toString(16).toUpperCase().padStart(4, "0")} ${ch}`);
      }
    }
    // The one Vietnamese phrase (the #hear quote, lang="vi"): the shipped faces have no Vietnamese subset, so the whole
    // phrase is set in --font-vi, a system face with every Vietnamese letter (base.css :lang(vi)). Anything else fails.
    const VIETNAMESE = ["landing/sections.tsx: U+1EA1 ạ", "landing/sections.tsx: U+1ECB ị", "landing/sections.tsx: U+1ED1 ố"];
    expect(bad.sort()).toEqual(VIETNAMESE);
    expect(readFileSync(join(WEB_SRC, "landing/sections.tsx"), "utf8")).toContain('<span lang="vi"');
    expect(readFileSync(join(WEB_SRC, "styles/base.css"), "utf8")).toMatch(/:lang\(vi\),\s*\.voice-human:lang\(vi\) \{\s*font-family: var\(--font-vi\);/);
  });
});
