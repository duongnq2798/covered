import type { ReactNode } from "react";
import { cx } from "../lib/format";
import { Glyph } from "./glyph";
import { PillButton } from "./pill";
import s from "./states.module.css";

/** Shaped like the content it stands in for; silent for screen readers except its label. */
export function Skeleton({ lines = 3, label }: { lines?: number; label: string }) {
  return (
    <div className={s.skeleton} role="status" aria-busy="true" aria-label={label}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: lines }, (_, i) => <span key={i} className={s.bar} data-state="loading" aria-hidden="true" />)}
    </div>
  );
}

export function EmptyState({ title, children, action, level = 2 }: { title: string; children: ReactNode; action?: ReactNode; level?: 1 | 2 | 3 }) {
  const Heading = `h${level}` as "h1" | "h2" | "h3";
  return (
    <section className={s.empty}>
      <Glyph name="gap" size={28} />
      <Heading>{title}</Heading>
      <p>{children}</p>
      {action}
    </section>
  );
}

/** Title = what happened; hint = what to do; the code is chosen by us, never copied from an untrusted message. */
export function ErrorBox({ title, hint, code, onRetry, reloadLabel }: { title: string; hint: string; code: string; onRetry?: () => void; /** Names the action when it is a full reload rather than a retry in place. */ reloadLabel?: string }) {
  return (
    <section className={s.error} role="alert">
      <h2>{title}</h2>
      <p>{hint}</p>
      <p className={cx("voice-machine", s.code)}>Code <span data-technical="">{code}</span></p>
      {onRetry ? <PillButton variant="secondary" onClick={onRetry}>{reloadLabel ?? "Try again"}</PillButton> : null}
    </section>
  );
}
