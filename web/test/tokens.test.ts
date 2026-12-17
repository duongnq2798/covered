// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DURATION, EASING } from "../src/motion";
import { markupColourViolations, monoOutsideDisclosures, motionViolations, namedColourViolations, orangeStateViolations, parseTokens, tsColourViolations, unstatedAnimations } from "./guards";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const TOKENS_FILE = join(SRC, "styles", "tokens.css");
const css = readFileSync(TOKENS_FILE, "utf8");
const { all: declared, hex: tokens } = parseTokens(css);

const channel = (c: number) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
const hex = (name: string) => {
  const v = tokens.get(name);
  if (!v) throw new Error(`token --${name} is missing from tokens.css`);
  return v;
};

const LIGHT_SURFACES = ["paper", "surface", "sunken", "sunrise-wash", "sunrise-wash-deep"];
const LIGHT_TEXT = ["ink", "muted", "covered", "alert"];
const LIGHT_EDGES = ["line-strong", "focus", "covered", "alert"];
/** --sunrise is text only on these (spec §3.0): 4.88 on paper, 5.18 on white, 4.68 on the peach band. */
const SUNRISE_GROUNDS = ["paper", "surface", "sunrise-wash"];
const EMBER_TEXT = ["on-ember", "ember-accent", "on-ember-muted"];
const ON_FILLS: [string, string][] = [["on-ink", "ink"], ["on-covered", "covered"], ["on-alert", "alert"], ["on-sunrise", "sunrise"], ["on-spark", "spark"]];
const TEXT_TOKENS = new Set([...LIGHT_TEXT, "sunrise", ...EMBER_TEXT, ...ON_FILLS.map(([t]) => t)]);

function pairs(fg: string[], bg: string[]) {
  return fg.flatMap((f) => bg.map((b) => ({ pair: `--${f} on --${b}`, ratio: Math.round(contrast(hex(f), hex(b)) * 100) / 100 })));
}

describe("the §3.0 palette (spec 2b §3.0, ruling 15)", () => {
  it("keeps the approved colours verbatim", () => {
    expect(Object.fromEntries(BRAND.map((n) => [n, hex(n)]))).toEqual({
      ink: "#0F1B2D", paper: "#FAF8F3", covered: "#0E6B50", sunrise: "#C2410C", alert: "#C42B3B",
    });
    expect(Object.fromEntries(["surface", "sunrise-wash", "spark", "ember", "ember-accent"].map((n) => [n, hex(n)]))).toEqual({
      surface: "#FFFFFF", "sunrise-wash": "#FFF1E6", spark: "#F26B1D", ember: "#3A1206", "ember-accent": "#FF8A4C",
    });
  });

  it.each([
    ["on-sunrise", "sunrise", "5.18"], ["sunrise", "paper", "4.88"], ["sunrise", "sunrise-wash", "4.68"],
    ["on-spark", "spark", "5.68"], ["on-ember", "ember", "16.5"], ["ember-accent", "ember", "7.09"],
  ])("--%s on --%s measures the %s:1 that spec §3.0 states", (fg, bg, stated) => {
    expect(contrast(hex(fg), hex(bg)).toFixed(stated.split(".")[1]!.length)).toBe(stated);
  });

  it("gives every text token at least 4.5:1 on every surface it can sit on", () => {
    const failing = [
      ...pairs(LIGHT_TEXT, LIGHT_SURFACES), ...pairs(["sunrise"], SUNRISE_GROUNDS), ...pairs(EMBER_TEXT, ["ember"]),
    ].filter((p) => p.ratio < 4.5);
    expect(failing).toEqual([]);
  });

  it("gives body text at least 7:1 on the page, the band and the dark band", () => {
    for (const bg of ["paper", "sunrise-wash", "sunrise-wash-deep"]) expect(contrast(hex("ink"), hex(bg)), bg).toBeGreaterThanOrEqual(7);
    expect(contrast(hex("on-ember"), hex("ember"))).toBeGreaterThanOrEqual(7);
  });

  it("gives control borders, the focus ring and state edges at least 3:1", () => {
    const failing = [...pairs(LIGHT_EDGES, LIGHT_SURFACES), ...pairs(["ember-accent"], ["ember"])].filter((p) => p.ratio < 3);
    expect(failing).toEqual([]);
  });

  it("gives text on filled controls at least 4.5:1", () => {
    const failing = ON_FILLS.map(([t, f]) => ({ pair: `--${t} on --${f}`, ratio: contrast(hex(t), hex(f)) })).filter((p) => p.ratio < 4.5);
    expect(failing).toEqual([]);
  });

  it("never lets --sunrise be text on --sunken or the deep wash, and never puts white on --spark (why those rules exist)", () => {
    expect(contrast(hex("sunrise"), hex("sunken"))).toBeLessThan(4.5);
    expect(contrast(hex("sunrise"), hex("sunrise-wash-deep"))).toBeLessThan(4.5);
    expect(contrast(hex("on-sunrise"), hex("spark"))).toBeLessThan(4.5);
    expect(contrast("#FFFFFF", "#FF6719")).toBeLessThan(3); // writesonic's own orange under a white label: ruling 15's reason
  });
});

describe("orange never means a state (spec §3.0, ruling B16)", () => {
  const sheets = walkAll(SRC, /\.css$/);
  it("paints no state-keyed rule with --sunrise, --spark or --ember-accent", () => {
    expect(sheets.flatMap((f) => orangeStateViolations(readFileSync(f, "utf8")).map((v) => `${relative(SRC, f)}: ${v}`))).toEqual([]);
  });
  it("catches planted violations and passes the allowed ones", () => {
    expect(orangeStateViolations('.a[data-tone="live"] { color: var(--sunrise); }')).toEqual(['.a[data-tone="live"]']);
    expect(orangeStateViolations('.b[data-state="ringing"] svg { border-color: var(--spark); }')).toEqual(['.b[data-state="ringing"] svg']);
    expect(orangeStateViolations('.c[data-covered="true"] { background: var(--sunrise); } .d[data-tone="good"] { color: var(--covered); }')).toEqual([]);
  });
});

describe("Geist Mono only inside the disclosures (spec §3.0, §3.5)", () => {
  // tokens.css declares --font-mono; fonts.css declares the face. Neither sets a rule's type.
  const sheets = walkAll(SRC, /\.css$/).filter((f) => !/styles[\\/](?:tokens|fonts)\.css$/.test(f));
  it("sets no rule in Geist Mono outside [data-technical] or [data-engineers]", () => {
    expect(sheets.flatMap((f) => monoOutsideDisclosures(readFileSync(f, "utf8")).map((v) => `${relative(SRC, f)}: ${v}`))).toEqual([]);
  });
  it("catches planted violations and passes the allowed ones", () => {
    expect(monoOutsideDisclosures(".a { font-family: var(--font-mono); } @media (min-width: 1px) { .b { font: 400 1rem/1 var(--font-mono); } }")).toEqual([".a", ".b"]);
    expect(monoOutsideDisclosures("[data-technical] .voice-machine, [data-engineers] > .body { font-family: var(--font-mono); } .c { font-variant-numeric: tabular-nums; }")).toEqual([]);
  });
});

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : /\.(css|tsx|ts)$/.test(name) ? [p] : [];
  });
}

describe("tokens replace the palette (no colour may creep in)", () => {
  const files = walk(SRC).filter((f) => f !== TOKENS_FILE);

  it("has no raw colour values outside tokens.css", () => {
    const raw = /(?:^|[\s:("'=,])#[0-9A-Fa-f]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch)\(/;
    const bad = files.filter((f) => {
      const text = readFileSync(f, "utf8");
      return f.endsWith(".css") ? raw.test(text) : /(?:fill|stroke|color|background)\s*[:=]\s*["']?#[0-9A-Fa-f]{3,8}/.test(text) || /\b(?:rgb|hsl|oklch)\(/.test(text);
    }).map((f) => relative(SRC, f));
    expect(bad).toEqual([]);
  });

  it("uses only text tokens for text colour", () => {
    const bad: string[] = [];
    for (const f of files.filter((x) => x.endsWith(".css"))) {
      for (const m of readFileSync(f, "utf8").matchAll(/(?<![-\w])color:\s*var\(--([a-z0-9-]+)\)/g)) {
        if (!TEXT_TOKENS.has(m[1]!)) bad.push(`${relative(SRC, f)}: --${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

const WEB = fileURLToPath(new URL("../", import.meta.url));
const BRAND = ["ink", "paper", "covered", "sunrise", "alert"];
// Tokens that repeat a brand hex literally must keep equalling their source.
const REPEATS: Record<string, string> = { focus: "ink", "on-ink": "paper", "on-covered": "paper", "on-spark": "ink" };

function walkAll(dir: string, re: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walkAll(p, re) : re.test(name) ? [p] : [];
  });
}

describe("token file hygiene", () => {
  it("throws on a duplicate custom property instead of keeping the last", () => {
    expect(() => parseTokens(":root { --a: #000000; --a: #111111; }")).toThrow(/duplicate declaration of --a/);
    expect(declared.size).toBeGreaterThan(50);
  });

  it("keeps every literal repeat of a brand colour equal to its source, and lists them all", () => {
    for (const [name, src] of Object.entries(REPEATS)) expect(hex(name), `--${name}`).toBe(hex(src));
    const brandValues = new Map(BRAND.map((b) => [hex(b), b]));
    const unlisted = [...tokens].filter(([n, v]) => !BRAND.includes(n) && brandValues.has(v) && !(n in REPEATS)).map(([n]) => n);
    expect(unlisted).toEqual([]);
  });
});

describe("motion tokens", () => {
  it("are the same numbers in CSS and in JS", () => {
    for (const [name, ms] of Object.entries(DURATION)) expect(css, name).toContain(`--dur-${name}: ${ms}ms;`);
    for (const [name, value] of Object.entries(EASING)) expect(css, name).toContain(`--ease-${kebab(name)}: ${value};`);
  });

  it("carries the spring both ways, and the spring is the physics it claims (stiffness 380, damping 32, mass 1)", () => {
    expect(css).toContain(`--ease-spring: ${EASING.spring};`);
    const stops = EASING.spring.slice("linear(".length, -1).split(",").map(Number);
    expect(stops).toHaveLength(25);
    const k = 380, c = 32, zw = c / 2, wd = Math.sqrt(k - zw * zw);
    stops.forEach((v, i) => {
      const t = (i / 24) * (DURATION.spring / 1000);
      const x = 1 - Math.exp(-zw * t) * (Math.cos(wd * t) + (zw / wd) * Math.sin(wd * t));
      expect(Math.abs(v - x), `stop ${i}`).toBeLessThan(0.01);
    });
    expect(Math.max(...stops)).toBeLessThan(1.02); // a calm overshoot, never a bounce
  });

  it("rings at 2 Hz and settles in about 0.6 s", () => {
    expect(1000 / (DURATION.ring * 2)).toBe(2);
    expect(DURATION.settle).toBeGreaterThanOrEqual(DURATION.quick + DURATION.spring - 5);
  });

  it("exist in both places: nothing in CSS is missing from motion.ts and the other way round", () => {
    const cssDur = [...declared.keys()].filter((k) => k.startsWith("dur-")).map((k) => k.slice(4)).sort();
    const cssEase = [...declared.keys()].filter((k) => k.startsWith("ease-")).map((k) => k.slice(5)).sort();
    expect(cssDur).toEqual(Object.keys(DURATION).sort());
    expect(cssEase).toEqual(Object.keys(EASING).map(kebab).sort());
  });

  it("make reduced motion a 120 ms crossfade and the hold 600 ms (spec §2.2, §3.1)", () => {
    expect(DURATION.reduced).toBe(120);
    expect(DURATION.hold).toBe(600);
    expect(DURATION.snap).toBe(1200);
  });
});

describe("motion animates only transform and opacity", () => {
  const sheets = walkAll(SRC, /\.css$/);

  it("has no transition or keyframe on any other property in web/src", () => {
    expect(sheets.flatMap((f) => motionViolations(readFileSync(f, "utf8")).map((v) => `${relative(SRC, f)}: ${v}`))).toEqual([]);
  });

  it("catches planted violations", () => {
    expect(motionViolations(".a { transition: background 200ms ease; }")).not.toEqual([]);
    expect(motionViolations(".a { transition: all 200ms; }")).not.toEqual([]);
    expect(motionViolations(".a { transition: opacity 90ms, box-shadow 90ms; }")).not.toEqual([]);
    expect(motionViolations(".a { transition-property: color; }")).not.toEqual([]);
    expect(motionViolations("@keyframes k { from { opacity: 0; } to { opacity: 1; background: red; } }")).not.toEqual([]);
    expect(motionViolations(".a { transition: transform var(--dur-quick) var(--ease-out-expo), opacity 90ms linear; } @keyframes k { 0% { transform: none; opacity: 0 } }")).toEqual([]);
  });

  it("lets a keyframe set its own timing function (the settle uses two curves)", () => {
    expect(motionViolations("@keyframes s { 0% { transform: scale(1); animation-timing-function: var(--ease-out-expo); } 100% { transform: scale(1); } }")).toEqual([]);
  });

  it("makes base.css shorten animations under prefers-reduced-motion and leave transitions to each component (colours must not interpolate)", () => {
    const base = readFileSync(join(SRC, "styles", "base.css"), "utf8");
    const at = base.indexOf("@media (prefers-reduced-motion: reduce)");
    expect(at).toBeGreaterThan(-1);
    const block = base.slice(at);
    expect(block).toMatch(/animation-duration:\s*var\(--dur-reduced\)\s*!important/);
    expect(block).toMatch(/animation-delay:\s*0s\s*!important/);
    expect(block).not.toMatch(/transition-(duration|delay)/);
  });
});

describe("every animation starts from a named state (spec §3.8)", () => {
  const sheets = walkAll(SRC, /\.css$/);
  it("has no animated rule without a [data-…] part in its selector", () => {
    expect(sheets.flatMap((f) => unstatedAnimations(readFileSync(f, "utf8")).map((v) => `${relative(SRC, f)}: ${v}`))).toEqual([]);
  });
  it("catches planted violations and passes stated ones", () => {
    expect(unstatedAnimations(".a { animation: k 1s; }")).toEqual([".a"]);
    expect(unstatedAnimations("@media (prefers-reduced-motion: no-preference) { .a, .b[data-state=\"x\"] { animation-name: k; } }")).toEqual([".a"]);
    expect(unstatedAnimations(".a[data-state=\"ringing\"] { animation: k 1s; } .b { animation: none; } @keyframes k { to { opacity: 1; } }")).toEqual([]);
  });
});

describe("no raw colour anywhere in web (ruling W2)", () => {
  const brand = new Set(BRAND.map(hex));
  const tsFiles = walkAll(SRC, /\.tsx?$/);
  const cssFiles = walkAll(SRC, /\.css$/).filter((f) => f !== TOKENS_FILE);
  const markup = [join(WEB, "index.html"), ...walkAll(join(WEB, "public"), /\.svg$/)];

  it("has no hex or colour function in any ts/tsx file", () => {
    expect(tsFiles.flatMap((f) => tsColourViolations(readFileSync(f, "utf8")).map((v) => `${relative(SRC, f)}: ${v}`))).toEqual([]);
  });

  it("has no named colour or literal color-mix in css outside tokens.css", () => {
    expect(cssFiles.flatMap((f) => namedColourViolations(readFileSync(f, "utf8")).map((v) => `${relative(SRC, f)}: ${v}`))).toEqual([]);
  });

  it("uses only brand hex values in index.html and public svgs", () => {
    expect(markup.length).toBeGreaterThan(1);
    expect(markup.flatMap((f) => markupColourViolations(readFileSync(f, "utf8"), brand).map((v) => `${relative(WEB, f)}: ${v}`))).toEqual([]);
  });

  it("catches planted violations", () => {
    expect(tsColourViolations('const c = "#FF0000";')).not.toEqual([]);
    expect(tsColourViolations('const a = ["#abc", "#aabbccdd"];')).not.toEqual([]);
    expect(tsColourViolations('const s = "fill: #00ff00";')).not.toEqual([]);
    expect(tsColourViolations('const s = "rgb(1,2,3)"; const t = "oklch(50% 0 0)";')).not.toEqual([]);
    expect(tsColourViolations('const id = "#root"; const x = "var(--ink)";')).toEqual([]);
    expect(namedColourViolations(".a { color: red; }")).not.toEqual([]);
    expect(namedColourViolations(".a { border: 1px solid rebeccapurple; background: linear-gradient(white, var(--paper)); }")).not.toEqual([]);
    expect(namedColourViolations(".a { background: color-mix(in srgb, var(--ink), #fff 10%); }")).not.toEqual([]);
    expect(namedColourViolations(".a { color: currentColor; background: transparent; border-color: var(--red-zone); outline: none; }")).toEqual([]);
    expect(markupColourViolations('<path fill="#0F1B2D"/>', brand)).toEqual([]);
    expect(markupColourViolations('<path fill="#0F1B2E"/>', brand)).not.toEqual([]);
    expect(markupColourViolations('<meta content="#FFF">', brand)).not.toEqual([]);
    expect(markupColourViolations('<path fill="red"/>', brand)).not.toEqual([]);
  });
});
