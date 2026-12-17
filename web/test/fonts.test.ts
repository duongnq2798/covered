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
    for (const name of ["geist", "geist-mono", "instrument-serif"]) {
      expect(readFileSync(join(ROOT, "web", "public", "fonts", `OFL-${name}.txt`), "utf8")).toContain("SIL Open Font License");
    }
  });

  it("match the generated fonts.css, so the fallback metrics come from the real files", async () => {
    const committed = readFileSync(join(WEB_SRC, "styles", "fonts.css"), "utf8").replace(/\r\n/g, "\n");
    expect(committed).toBe(await buildFontsCss());
  });

  it("give every fallback face its size and vertical metric overrides", async () => {
    const css = await buildFontsCss();
    for (const family of ["Geist Fallback", "Geist Mono Fallback", "Instrument Serif Fallback"]) {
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

  it("size the Geist fallbacks from measured widths: Arial Bold already matches Geist 600", async () => {
    const css = await buildFontsCss();
    const sizes = [...css.matchAll(/font-family: "Geist Fallback";[^}]*?font-weight: (\d+);[^}]*?size-adjust: ([\d.]+)%/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(sizes.map(([w]) => w)).toEqual([400, 600]);
    for (const [, pct] of sizes) expect(pct).toBeGreaterThan(98);
    for (const [, pct] of sizes) expect(pct).toBeLessThan(104);
  });

  it("also stand in for Geist on Linux and ChromeOS, with the metric-compatible Arimo and Liberation Sans", async () => {
    const css = await buildFontsCss();
    const faces = css.split("@font-face").filter((f) => f.includes(String.fromCharCode(34) + "Geist Fallback" + String.fromCharCode(34)));
    expect(faces).toHaveLength(2);
    for (const face of faces) expect(face).toMatch(/local\(.Liberation Sans( Bold)?.\).*local\(.Arimo( Bold)?.\)/);
  });

  it("stands in for Geist 600 with the Bold faces on Linux, never the Regular ones", async () => {
    const css = await buildFontsCss();
    const faces = css.split("@font-face").filter((f) => f.includes(String.fromCharCode(34) + "Geist Fallback" + String.fromCharCode(34)));
    const bold = faces.find((f) => f.includes("font-weight: 600"))!;
    const regular = faces.find((f) => f.includes("font-weight: 400"))!;
    expect(bold).toContain("local('Liberation Sans Bold')");
    expect(bold).toContain("local('Arimo Bold')");
    expect(bold).not.toMatch(/local\('(?:Liberation Sans|Arimo)'\)/);
    expect(regular).toMatch(/local\('Liberation Sans'\)/);
    expect(regular).not.toContain("Bold");
    expect(bold).toContain("size-adjust: 99.9000%");
  });

  it("never swap a preloaded face after the first paint; the faces no page preloads still swap in", async () => {
    // A late Geist moved the header (Lighthouse CLS 0.0002 on the replay): the fallback is matched on average widths only.
    const css = await buildFontsCss();
    for (const f of FONT_FILES) {
      const face = css.split("@font-face").find((b) => b.includes(`url("../fonts/${f.file}.woff2")`))!;
      expect(face, f.file).toContain(FIRST_PAINT_FONTS.includes(f.file) ? "font-display: optional;" : "font-display: swap;");
    }
  });

  it("preload only first-paint files that exist", () => {
    expect(FIRST_PAINT_FONTS.every((name) => FONT_FILES.some((f) => f.file === name))).toBe(true);
  });

  it("cover every character in our own source, copy and recorded runs", () => {
    const ranges = parseRanges(latinRange("@fontsource/geist"));
    const inRange = (cp: number) => ranges.some(([a, b]) => cp >= a && cp <= b);
    const bad: string[] = [];
    for (const file of walk(WEB_SRC)) {
      for (const ch of new Set(readFileSync(file, "utf8"))) {
        const cp = ch.codePointAt(0)!;
        if (!inRange(cp)) bad.push(`${relative(WEB_SRC, file)}: U+${cp.toString(16).toUpperCase().padStart(4, "0")} ${ch}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
