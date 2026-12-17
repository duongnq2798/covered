import type { RecordedRun } from "@shared/recorded-run";
import { paths } from "@shared/routes";
import type { ReactNode } from "react";
import { cx } from "../lib/format";
import { tryHref } from "../site";
import { ErrorBoundary } from "../ui/error-boundary";
import { DisabledPill, PillLink } from "../ui/pill";
import { countWord, firstWaveSize } from "./call-path";
import { dayLabel, REAL_CALLS } from "./evidence";
import s from "./hero.module.css";
import { Receipt } from "./receipt";

/** The two real runs, as small labelled cards beside the receipt: the only figures here that are not from the recorded run. */
export function RealCallCards({ className }: { className?: string }) {
  return (
    <ul className={cx(s.reals, className)} aria-label="Real calls, with the build each ran on">
      {REAL_CALLS.map((c) => (
        <li key={c.key} className={s.real}>
          <p className={s.realHead}><span className={s.realTag}>{c.tag}</span><time dateTime={c.date}>{dayLabel(c.date)}</time></p>
          <dl className={s.figs}>
            {c.figs.map((f) => <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}
          </dl>
          <p className={s.realLine}>{c.line} <span className={s.build}>Build <code>{c.build}</code></span></p>
        </li>
      ))}
    </ul>
  );
}

/**
 * The receipt redesign (design/v2/c, picked 2026-12-17): the words and the actions on the left; on the right, on a tray,
 * the receipt of the recorded run; the two real-call cards under the words. On a phone the receipt's first lines show in
 * the first screen under the actions, and the real-call cards follow it. The recorded run itself plays further down (section 1), in the Board's own frame.
 */
export function Hero({ run, liveLine }: { run: RecordedRun; liveLine?: ReactNode }) {
  const n = firstWaveSize(run);
  const take = tryHref();
  return (
    <section className={s.hero} aria-labelledby="hero-heading">
      <div className={cx("frame", s.grid)}>
        <div className={s.copy}>
          <p className="eyebrow">For home-care agencies</p>
          <h1 id="hero-heading">Every <span className={s.nw}>call-out</span> leaves a receipt.</h1>
          {/* The count is the run's first wave (P14): never typed. */}
          <p className={s.lead}>{n > 1
            ? `When a caregiver calls in sick, Covered phones the best ${countWord(n)} replacements at once, books the first yes and writes down every step.`
            : "When a caregiver calls in sick, Covered phones the right replacement, books the yes and writes down every step."}</p>
          <div className={s.actions}>
            {take
              ? <PillLink href={take}>Take the call yourself</PillLink>
              : <DisabledPill reason="Opens once Covered has a public phone number.">Take the call yourself</DisabledPill>}
            <PillLink href={paths.replay(run.campaignId)} variant="secondary" glyph="play">See a morning, start to finish</PillLink>
          </div>
          <div className={s.meta}>
            <p className={s.honest}>{"You play Minh, the caregiver who gets the call. No sign-up. Covered says it’s an AI on every call."}</p>
            <div className={s.live}>{liveLine}</div>
          </div>
        </div>
        {/* A run that cannot be drawn replaces the receipt only; the page keeps its words, its actions and its one h1. */}
        <div className={s.tray}>
          <ErrorBoundary title="The receipt can't be drawn" hint="The recorded run holds data the receipt can't show. The replay still works." code="receipt_unavailable">
            <Receipt run={run} />
          </ErrorBoundary>
        </div>
        <RealCallCards className={s.heroReals} />
      </div>
    </section>
  );
}
