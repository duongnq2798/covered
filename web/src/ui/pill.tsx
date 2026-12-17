import { useId, type ButtonHTMLAttributes, type ReactNode } from "react";
import { cx } from "../lib/format";
import { Link } from "../router";
import { Glyph, type GlyphName } from "./glyph";
import s from "./pill.module.css";

type Variant = "primary" | "secondary";

export function PillLink({ href, children, variant = "primary", glyph = "arrow" }: { href: string; children: ReactNode; variant?: Variant; glyph?: GlyphName }) {
  return (
    <Link href={href} className={cx(s.pill, variant === "secondary" && s.secondary)}>
      {children}
      <span className={s.round}><Glyph name={glyph} /></span>
    </Link>
  );
}

export function PillButton({ children, variant = "primary", glyph = "arrow", className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; glyph?: GlyphName }) {
  return (
    <button type="button" {...rest} className={cx(s.pill, variant === "secondary" && s.secondary, className)}>
      {children}
      <span className={s.round}><Glyph name={glyph} /></span>
    </button>
  );
}

/** A disabled action says why, and what unlocks it (premium-product-ui §6.1). It stays focusable so the reason is read. */
export function DisabledPill({ children, reason }: { children: ReactNode; reason: string }) {
  const id = useId();
  return (
    <span>
      <button type="button" className={cx(s.pill, s.disabled)} aria-disabled="true" aria-describedby={id} onClick={(e) => e.preventDefault()}>
        {children}
      </button>
      <span id={id} className={s.reason}>{reason}</span>
    </span>
  );
}
