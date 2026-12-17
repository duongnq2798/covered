import { cx } from "../lib/format";

const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
// Invisible and direction-changing characters, written as escapes only: soft hyphen, Arabic letter mark, Mongolian
// vowel separator, zero-width space, LRM/RLM, bidi embeddings and overrides, word joiner and the invisible operators,
// bidi isolates, deprecated format controls, Hangul filler, BOM, and tag characters. ZWJ (U+200D) and ZWNJ (U+200C)
// stay, and so do variation selectors: emoji and scripts need them.
const INVISIBLE = /[\u00AD\u061C\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\u3164\uFEFF\u{E0000}-\u{E007F}]/gu;
const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });

/** Text from outside the product (what people said, model output): cleaned, flattened, truncated on a grapheme boundary. */
export function cleanUntrusted(text: string, max = 280): string {
  if (!(max >= 1)) return "";
  const flat = text.normalize("NFC").replace(CONTROL, " ").replace(INVISIBLE, "").replace(/\s+/g, " ").trim();
  // A grapheme is at least one UTF-16 unit, so text no longer than `max` units fits without segmenting (the costly step).
  if (flat.length <= max) return flat;
  const parts = Array.from(graphemes.segment(flat), (s) => s.segment);
  return parts.length <= max ? flat : `${parts.slice(0, max - 1).join("").trimEnd()}\u2026`;
}

const VOICE = { human: "voice-human", machine: "voice-machine", product: undefined } as const;

/** The only way outside text reaches the screen: one text node, direction-isolated, never HTML, never a link. */
export function UntrustedText({ text, max, voice = "product", className, glue = false }: {
  text: string; max?: number; voice?: keyof typeof VOICE; className?: string;
  /** Joins every number to its unit ("8 a.m.") after cleaning, which flattens no-break spaces, so a line never breaks inside a time. */
  glue?: boolean;
}) {
  // The glue is the join keepNumberWithUnit makes (words/vocabulary.ts); it is repeated here because vocabulary imports this file.
  const clean = cleanUntrusted(text, max);
  return <bdi className={cx(VOICE[voice], className) || undefined}>{glue ? clean.replace(/(\d) (?=\p{L})/gu, "$1 ") : clean}</bdi>;
}
