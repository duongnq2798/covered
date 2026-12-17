import { useState } from "react";
import { cx } from "../lib/format";
import { Glyph, type GlyphName } from "./glyph";
import type { Tone } from "./state-words";
import s from "./crossfade-word.module.css";

/**
 * A status word that crossfades over --dur-base when it changes (spec §3.3), and only then: the first render has no
 * animation. The old word stays as a hidden layer until its fade ends. Given `reserve` (every word it will show), it sizes
 * itself once to the widest in invisible copies, so a change never moves the pill or anything beside it (CLS 0).
 * A second change before the first fade ends replaces the leaving layer at once: harmless at one change per event.
 */
export function CrossfadeWord({ word, glyph, tone, className, reserve }: {
  word: string; glyph: GlyphName; tone: Tone; className?: string; reserve?: readonly string[];
}) {
  const [shown, setShown] = useState<{ now: string; before: string | null; n: number }>({ now: word, before: null, n: 0 });
  if (shown.now !== word) setShown({ now: word, before: shown.now, n: shown.n + 1 }); // derived state, set during render
  return (
    <span className={cx(s.word, className)} data-tone={tone}>
      {[...new Set(reserve)].map((w) => (
        <span key={`size-${w}`} className={s.sizer} data-sizer="" aria-hidden="true"><Glyph name="dot" size={14} />{w}</span>
      ))}
      <span key={shown.n} className={s.now} data-state={shown.n === 0 ? "first" : "changed"}><Glyph name={glyph} size={14} />{shown.now}</span>
      {shown.before !== null ? (
        <span key={`was-${shown.n}`} className={s.before} data-state="leaving" aria-hidden="true"
          onAnimationEnd={() => setShown((x) => ({ ...x, before: null }))}>{shown.before}</span>
      ) : null}
    </span>
  );
}
