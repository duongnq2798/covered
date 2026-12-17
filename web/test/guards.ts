// Pure scanners behind the token gates in tokens.test.ts. Kept apart so each can be proven against planted violations.

const NAMED = `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen`.split(/\s+/);
const NAMED_SET = new Set(NAMED);

export const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** Every `--name: value;` declaration; throws when a custom property is declared twice. */
export function parseTokens(css: string): { all: Map<string, string>; hex: Map<string, string> } {
  const all = new Map<string, string>();
  for (const m of stripComments(css).matchAll(/(?<![-\w])--([a-z0-9-]+)\s*:\s*([^;}]+);/g)) {
    if (all.has(m[1]!)) throw new Error(`duplicate declaration of --${m[1]}`);
    all.set(m[1]!, m[2]!.trim());
  }
  const hex = new Map<string, string>();
  for (const [k, v] of all) if (/^#[0-9A-Fa-f]{6}$/.test(v)) hex.set(k, v.toUpperCase());
  return { all, hex };
}

function splitTop(s: string, sep: RegExp): string[] {
  const out: string[] = [];
  let depth = 0, cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (depth === 0 && sep.test(ch)) { if (cur) out.push(cur); cur = ""; } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

const OK_PROP = new Set(["transform", "opacity"]);
const TIMING = /^(?:ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end|normal|allow-discrete|cubic-bezier\(.*\)|steps\(.*\)|linear\(.*\)|var\(.*\)|[\d.]+m?s)$/i;

/** Violations of "motion animates only transform and opacity" in one stylesheet. */
export function motionViolations(cssText: string): string[] {
  const css = stripComments(cssText);
  const bad: string[] = [];
  for (const m of css.matchAll(/(?<![-\w])(transition-property|transition)\s*:\s*([^;}]+)/g)) {
    for (const item of splitTop(m[2]!.replace(/!important/i, "").trim(), /,/)) {
      if (item.trim().toLowerCase() === "none") continue;
      if (m[1] === "transition-property") {
        if (!OK_PROP.has(item.trim().toLowerCase())) bad.push(`${m[1]}: ${item.trim()}`);
        continue;
      }
      const props = splitTop(item.trim(), /\s/).filter((t) => !TIMING.test(t));
      if (props.length === 0) bad.push(`transition: ${item.trim()} (animates all)`);
      for (const p of props) if (!OK_PROP.has(p.toLowerCase())) bad.push(`transition: ${p}`);
    }
  }
  for (const m of css.matchAll(/@keyframes\s+([\w-]+)\s*\{/g)) {
    let depth = 1, i = m.index! + m[0].length;
    const start = i;
    for (; i < css.length && depth > 0; i++) { if (css[i] === "{") depth++; else if (css[i] === "}") depth--; }
    const body = css.slice(start, i - 1);
    for (const d of body.matchAll(/(?:^|[{;\s])([a-z-]+)\s*:/gi)) {
      const prop = d[1]!.toLowerCase();
      if (!OK_PROP.has(prop) && prop !== "animation-timing-function") bad.push(`@keyframes ${m[1]}: ${d[1]}`);
    }
  }
  return bad;
}

const ALLOWED_KEYWORDS = new Set(["currentcolor", "transparent", "inherit", "initial", "unset", "none"]);
const COLOUR_PROPS = /^(?:--.*|color|background(?:-color|-image)?|border(?:-[a-z]+)*|outline(?:-color)?|fill|stroke|box-shadow|text-shadow|text-decoration(?:-color)?|caret-color|accent-color|column-rule(?:-color)?|stop-color|flood-color|lighting-color)$/;

/** Named colours and colour-mix() with literal colours in a stylesheet (raw hex/functions are caught by the existing regex). */
export function namedColourViolations(cssText: string): string[] {
  const bad: string[] = [];
  for (const m of stripComments(cssText).matchAll(/(?<![-\w])([a-z-]+)\s*:\s*([^;{}]+)/gi)) {
    const prop = m[1]!.toLowerCase();
    if (!COLOUR_PROPS.test(prop)) continue;
    const value = m[2]!.replace(/url\([^)]*\)/gi, "").replace(/var\(\s*--[\w-]+/g, "var(");
    for (const w of value.matchAll(/(?<![\w-])([a-z]+)(?![\w-])/gi)) {
      const word = w[1]!.toLowerCase();
      if (ALLOWED_KEYWORDS.has(word)) continue;
      if (NAMED_SET.has(word)) bad.push(`${prop}: ${word}`);
    }
    for (const cm of value.matchAll(/color-mix\(([^;]*)/gi)) {
      if (/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|oklch|oklab|lab|lch)a?\(/i.test(cm[1]!)) bad.push(`${prop}: color-mix with a literal colour`);
    }
  }
  return bad;
}

/** Hex strings and colour functions anywhere in a ts/tsx file. */
export function tsColourViolations(text: string): string[] {
  const bad: string[] = [];
  for (const m of text.matchAll(/["'`]#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})["'`]/gi)) bad.push(m[0]);
  for (const m of text.matchAll(/["'`][^"'`\n]*?(#(?:[0-9a-f]{8}|[0-9a-f]{6})\b)[^"'`\n]*["'`]/gi)) bad.push(m[1]!);
  for (const m of text.matchAll(/\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(/g)) bad.push(m[0]);
  return [...new Set(bad)];
}

/** html/svg: every hex must be one of the brand values; fill/stroke attributes may not name a colour. */
export function markupColourViolations(text: string, brand: Set<string>): string[] {
  const bad: string[] = [];
  for (const m of text.matchAll(/#[0-9A-Fa-f]{3,8}\b/g)) {
    if (/^#[0-9A-Fa-f]{6}$/.test(m[0]) && brand.has(m[0].toUpperCase())) continue;
    // fragment ids such as href="#main" are not colours
    if (!/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(m[0]) || /(?:href|xlink:href|url\()\s*=?\s*["']?\(?$/i.test(text.slice(Math.max(0, m.index! - 12), m.index!))) continue;
    bad.push(m[0]);
  }
  for (const m of text.matchAll(/\b(?:fill|stroke|stop-color|flood-color)\s*=\s*"([^"]+)"/g)) {
    const v = m[1]!.trim().toLowerCase();
    if (NAMED_SET.has(v)) bad.push(`${m[0]}`);
  }
  return bad;
}

function withoutKeyframes(css: string): string {
  let out = "", i = 0;
  for (const m of css.matchAll(/@keyframes\s+[\w-]+\s*\{/g)) {
    if (m.index! < i) continue;
    out += css.slice(i, m.index);
    let depth = 1, j = m.index! + m[0].length;
    for (; j < css.length && depth > 0; j++) { if (css[j] === "{") depth++; else if (css[j] === "}") depth--; }
    i = j;
  }
  return out + css.slice(i);
}

/** Rules that start an animation without naming the state that starts it (spec §3.8): each selector needs a [data-…] part. */
export function unstatedAnimations(cssText: string): string[] {
  const css = withoutKeyframes(stripComments(cssText)).replace(/@(?:media|supports|container|layer)[^{]*\{/g, "");
  const bad: string[] = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const anim = /(?:^|;)\s*animation(?:-name)?\s*:\s*([^;]+)/i.exec(m[2]!);
    if (!anim || /^\s*none\b/i.test(anim[1]!)) continue;
    for (const sel of splitTop(m[1]!.trim(), /,/)) if (!sel.includes("[data-")) bad.push(sel.trim());
  }
  return bad;
}

const STATE_KEY = /\[data-(?:tone|state|roster-state|lit)\b/;
const ORANGE = /var\(--(?:sunrise|spark|ember-accent)\)/;

/** Spec §3.0: green and red mean states, orange never does. A rule keyed to a state must not paint with an orange token. */
export function orangeStateViolations(cssText: string): string[] {
  const css = withoutKeyframes(stripComments(cssText)).replace(/@(?:media|supports|container|layer)[^{]*\{/g, "");
  const bad: string[] = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!ORANGE.test(m[2]!)) continue;
    for (const sel of splitTop(m[1]!.trim(), /,/)) if (STATE_KEY.test(sel)) bad.push(sel.trim());
  }
  return bad;
}

const DISCLOSURE = /\[data-(?:technical|engineers)\]/;
const MONO_FONT = /font(?:-family)?\s*:[^;]*(?:var\(--font-mono\)|Geist Mono)/;

/** Spec §3.0: Geist Mono only inside the Technical details and For engineers disclosures. */
export function monoOutsideDisclosures(cssText: string): string[] {
  const css = withoutKeyframes(stripComments(cssText)).replace(/@(?:media|supports|container|layer)[^{]*\{/g, "");
  const bad: string[] = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!MONO_FONT.test(m[2]!)) continue;
    for (const sel of splitTop(m[1]!.trim(), /,/)) if (!DISCLOSURE.test(sel)) bad.push(sel.trim());
  }
  return bad;
}
