import type { ReactNode } from "react";
import { cx } from "../lib/format";
import { Avatar } from "../ui/avatar";
import { CrossfadeWord } from "../ui/crossfade-word";
import { SourceLabel, type RunSource } from "../ui/source-label";
import { cleanUntrusted, UntrustedText } from "../ui/untrusted-text";
import { keepNumberWithUnit } from "../words/vocabulary";
import type { HeroFrame } from "./hero-frame";
import s from "./product-frame.module.css";

export interface FrameWords {
  status: readonly string[];
  people: Readonly<Record<string, readonly string[]>>;
  hears?: readonly { planned: boolean; hears: string | null }[];
  stamps?: readonly { title: string | null; next: string | null; pending: string | null }[];
}

/** Lan's card's words: what Covered will say or said to Lan, or the plan before then. */
function HearsBody({ name, hears, planned }: { name: string; hears: string | null; planned: boolean }) {
  return hears ? (
    <><span className={s.hearsLabel}><UntrustedText text={name} max={40} />{planned ? " will hear" : " hears"}</span>
      {/* Cleaned first, then each number joined to its word ("8 a.m."), so the quote never breaks between them. */}
      <q><bdi>{keepNumberWithUnit(cleanUntrusted(hears, 160))}</bdi></q></>
  ) : <span className={s.hearsLabel}><UntrustedText text={name} max={40} /> gets a call back when the shift is filled.</span>;
}

function StampBody({ title, next, pending }: { title: string | null; next: string | null; pending: string | null }) {
  return title ? <><strong>{title}</strong>{next ? <span>{next}</span> : null}</> : pending ? <span className={s.pending}>{pending}</span> : null;
}

/**
 * The Board itself, in a rounded frame on a peach band (spec §3.3). Three phones ring at once; each row changes once per
 * real event; the yes that covers the shift settles; the band warms when, and only when, the shift is covered. Every
 * moving part carries a data-* state and moves only when it changes (spec §3.8).
 *
 * Nothing moves when a word changes (CLS 0, measured in web/e2e/hero.spec.ts): every pill reserves the widest word the
 * run will give it (`words`), Lan's card and the stamp line keep their height before their words arrive, and the stamp is
 * one footer line of the window.
 *
 * The band's header holds the source label and the `toolbar` (the hero's phase tabs). Wide, Lan's card sits in the
 * window's top-right cell and hangs over its edge; on a phone the shift and the rows come first and Lan's card follows.
 */
export function ProductFrame({ frame, playing, warmMotion, source, toolbar, words }: {
  frame: HeroFrame; playing: boolean; warmMotion: "slow" | "quick"; source: RunSource; toolbar?: ReactNode; words?: FrameWords;
}) {
  return (
    <div className={s.band} data-frame="" data-warm={frame.warm ? "on" : "off"} data-warm-motion={warmMotion} data-playing={playing ? "true" : "false"}>
      <div className={s.warmth} aria-hidden="true" />
      <div className={s.header}>
        <SourceLabel source={source} className={s.source} />
        {toolbar ? <div className={s.tabs}>{toolbar}</div> : null}
      </div>
      <div className={s.window}>
        {frame.shift ? (
          <section className={s.shift} aria-label="The open shift">
            <p className={cx("eyebrow", s.eyebrow)}>Open shift</p>
            <h2 className={s.title}>
              <UntrustedText text={frame.shift.client} max={60} />
              {/* The hours sit on their own line, so the dot is for words only, never left dangling at a line's end. */}
              <span className={s.hours}><span className={s.dot}> · </span>{frame.shift.hours}</span>
            </h2>
            <div className={s.meta}>
              {frame.shift.who ? <p className={s.who}><UntrustedText text={frame.shift.who} max={80} /></p> : null}
              <CrossfadeWord word={frame.shift.status.word} glyph={frame.shift.status.glyph} tone={frame.shift.status.tone} reserve={words?.status} />
            </div>
          </section>
        ) : null}
        <ol className={s.people} aria-label="Who Covered called at once">
          {frame.people.length === 0 ? <li className={s.nobody}>Nobody could be called under the rules.</li> : frame.people.map((p) => (
            <li key={p.key} className={s.person} data-state={p.state}>
              <Avatar name={p.name} tone={p.tone} />
              <span className={s.name}>
                <strong><UntrustedText text={p.name} max={40} /></strong>
                {p.reason ? <span className={s.reason}><UntrustedText text={p.reason} max={60} glue /></span> : null}
              </span>
              {/* The word's own glyph is the one state glyph in the row; it rocks while the phone rings. */}
              <CrossfadeWord word={p.word} glyph={p.glyph} tone={p.tone} className={s.pill} reserve={words?.people[p.key]} />
            </li>
          ))}
        </ol>
        {frame.caller ? (
          <article className={s.caller} aria-label={`${cleanUntrusted(frame.caller.name, 40)}'s call-in`}>
            <Avatar name={frame.caller.name} size="lg" />
            <p className={s.callerText}>
              <strong className={s.callerName}><UntrustedText text={frame.caller.name} max={40} /></strong>
              <span className={s.line}>{frame.caller.line}</span>
            </p>
            {/* Covered's words to Lan, so the product voice, not the serif (ruling B15). */}
            {/* Every line the run will put here sits in the same cell, hidden: the card is as tall as the tallest (CLS 0). */}
            <p className={s.hears} data-state={frame.caller.hears ? "shown" : "hidden"}>
              <span className={s.layer}><HearsBody name={frame.caller.name} hears={frame.caller.hears} planned={frame.caller.hearsPlanned} /></span>
              {(words?.hears ?? []).map((h, i) => (
                <span key={i} className={cx(s.layer, s.reserve)} aria-hidden="true" data-sizer=""><HearsBody name={frame.caller!.name} hears={h.hears} planned={h.planned} /></span>
              ))}
            </p>
          </article>
        ) : null}
        <p className={s.stamp} data-state={frame.stamp ? "shown" : "hidden"}>
          <span className={s.stampNow}><StampBody title={frame.stamp?.title ?? null} next={frame.stamp?.next ?? null} pending={frame.stamp ? null : frame.pending} /></span>
          {(words?.stamps ?? []).map((t, i) => (
            <span key={i} className={cx(s.stampNow, s.reserve)} aria-hidden="true" data-sizer=""><StampBody {...t} /></span>
          ))}
        </p>
      </div>
    </div>
  );
}
