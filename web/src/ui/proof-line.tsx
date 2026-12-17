import { Glyph } from "./glyph";
import s from "./proof-line.module.css";

/**
 * Not dismissible, on every page (spec §2.4). One plain sentence at every width: "recorded" would read as call audio in a
 * phone product, and "logged" is system talk.
 */
export function ProofLine() {
  return (
    <p className={s.proof} data-proof="">
      <span>Every step here is written down</span>
      <span aria-hidden="true">·</span>
      <a href="/#how-it-works">how it works<Glyph name="arrow" size={12} /></a>
    </p>
  );
}
