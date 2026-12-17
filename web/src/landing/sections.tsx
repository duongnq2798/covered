import { foldEvents } from "@shared/board-reducer";
import type { RecordedRun } from "@shared/recorded-run";
import { paths } from "@shared/routes";
import type { ReactNode } from "react";
import { RULE_LABEL } from "../board/words";
import { clockTime, cx } from "../lib/format";
import { Link } from "../router";
import { Avatar } from "../ui/avatar";
import { ForEngineers } from "../ui/for-engineers";
import { Glyph } from "../ui/glyph";
import { DisabledPill, PillLink } from "../ui/pill";
import { PRIVACY_FACT } from "../ui/site-footer";
import { SourceLabel } from "../ui/source-label";
import { REASON_WORD } from "../ui/state-words";
import { cleanUntrusted, UntrustedText } from "../ui/untrusted-text";
import { glueLabel, notCalledLine, plainReason, plainRule, SUGGESTION_STATUS } from "../words/vocabulary";
import { countWord, plainPath, type PathStep } from "./call-path";
import { frameCast, heroFrame } from "./hero-frame";
import { BUILT_FOR, callSteps, comparison, LOOP_STOPS, proofFacts } from "./loop";
import { MORNING_PHOTO, ROLE_PHOTO_SIZE, ROLE_PHOTOS } from "./photos";
import s from "./sections.module.css";
import { hasServer, serverOrigin, tryHref } from "../site";

function Section({ id, eyebrow, title, accent, lead, tone, className, children }: {
  id: string; eyebrow?: string; title: string; accent?: string; lead?: ReactNode; tone?: "wash" | "ember"; className?: string; children: ReactNode;
}) {
  return (
    <section className={cx(s.section, tone === "wash" && s.wash, tone === "ember" && "ember", className)} id={id} aria-labelledby={`${id}-h`}>
      <div className="frame">
        <div className={s.head}>
          {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
          <h2 id={`${id}-h`}>{glueLabel(title)}{accent ? <>{" "}<span className="accent">{glueLabel(accent)}</span></> : null}</h2>
          {lead ? <p className={s.lead}>{lead}</p> : null}
        </div>
        {children}
      </div>
    </section>
  );
}

/** A name from the run, cleaned like any outside text, for the places where it is part of a sentence. */
const nameOf = (name: string | undefined, fallback: string) => (name ? cleanUntrusted(name, 40) : fallback);

/** What Covered won't do. The AI line matches the engine: every opening line says "Covered, … AI scheduling line". */
const WONT = [
  "It never books anyone your rules exclude. You can step in at any point.",
  "It never hides that it is an AI: every call opens by saying it is Covered, the AI scheduling line.",
  "It never tells the family why a caregiver is off.",
];

/**
 * Spec §3.4: the loop, drawn from the recorded run (ruling W10: nothing here is invented). Every number, time and name
 * is computed from the run's events (P14). Nothing reads the window, a media query or the clock, so the server's
 * markup is the client's first render. Engineer words live only inside the one ForEngineers at the end of the loop
 * (ruling 10; review round 1: one disclosure, a sub-heading per stop).
 */
export function LandingSections({ run }: { run: RecordedRun }) {
  const b = foldEvents(run.events);
  const sim = run.source === "sim";
  const runWord = sim ? "simulated" : "recorded";
  const take = tryHref();
  const origin = serverOrigin();
  const cast = frameCast(b);
  const end = heroFrame(b, cast);
  const caller = nameOf(b.callout?.firstName, "A caregiver");
  const clock = (iso: string) => clockTime(iso, b.tz);
  const winner = b.lanes.find((l) => l.attemptId === b.receipt?.attemptId) ?? b.lanes.find((l) => l.wave === 1 && l.rank === 1);
  const winnerName = nameOf(winner?.firstName, "the caregiver");
  // The whole call, not just the last three turns: the card is the transcript.
  const turns = run.events.flatMap((e) => (e.type === "attempt.turn" && e.attemptId === winner?.attemptId ? [e] : []));
  const chosen = b.lanes.filter((l) => l.wave === 1).sort((x, y) => x.rank - y.rank).slice(0, 3)
    .map((l) => ({ l, c: b.candidates.find((c) => c.caregiverId === l.caregiverId) }));
  const family = b.followups.find((f) => f.kind === "family");
  const callback = b.followups.find((f) => f.kind === "callback");
  const others = end.people.filter((p) => p.state !== "covered");
  const filled = run.events.find((e) => e.type === "shift.filled");
  const partsOf = (key: string) => steps.find((p) => p.key === key)?.parts ?? [];
  const partLine = (part: PathStep) => (
    <p key={part.key}><strong>{part.name}</strong>{` · ${part.what} · `}{part.lit ? `${part.lit.detail} · ${part.lit.at}` : part.unlitReason}</p>
  );
  const proof = proofFacts(run);
  const rows = comparison(run);
  const steps = plainPath(run);
  const calling = cast.people.length;
  // One line per stop, shared by the intro strip and the stop's own heading, so the two never drift (polish round).
  const heads = {
    chooses: "It checks everyone against your rules.",
    calls: calling > 1 ? `It calls ${countWord(calling)} people at once.` : calling === 1 ? "It calls the best person first." : "It calls the right people at once.",
    books: "The first yes is booked.",
  };
  const stopLine = { hears: "Most phone lines stop here.", ...heads } as const;

  return (
    <>
      <Section id="morning" eyebrow={b.openedAt ? `At ${clock(b.openedAt)}` : undefined} title="One call, and the morning is handled." className={s.morning}>
        <figure className={s.photoFigure} data-illustration="">
          <img className={s.photo} src={MORNING_PHOTO.src} srcSet={MORNING_PHOTO.srcSet} sizes="(min-width: 80rem) 72rem, 100vw"
            width={MORNING_PHOTO.width} height={MORNING_PHOTO.height} alt={MORNING_PHOTO.alt} loading="lazy" decoding="async" />
          {/* Every card is the hero's own frame, from the run's end: the photo adds a face, never a fact. */}
          <ol className={s.floats} aria-label="This run, card by card">
            <li className={s.float}>
              <p className={s.floatKey}>The call-out</p>
              <p className={s.floatTitle}>{end.shift?.who ? <UntrustedText text={end.shift.who} max={60} /> : "A caregiver can't make it"}</p>
              {end.shift ? <p className={s.floatSub}><UntrustedText text={end.shift.client} max={60} />{` · ${end.shift.hours}`}</p> : null}
            </li>
            <li className={s.float}>
              <p className={s.floatKey}>{calling > 1 ? `Called ${countWord(calling)} people at once` : calling === 1 ? "Called the best person first" : "No one called yet"}</p>
              <ul className={s.floatPeople}>
                {end.people.map((p) => (
                  <li key={p.key} data-tone={p.tone}>
                    <Avatar name={p.name} tone={p.tone} />
                    <UntrustedText text={p.name} max={40} />
                    <span className={s.floatWord}>{p.word}</span>
                  </li>
                ))}
              </ul>
            </li>
            {end.stamp ? (
              <li className={s.float}>
                <p className={s.floatKey}>Booked</p>
                <p className={cx(s.floatTitle, s.floatCovered)}>{end.stamp.title}</p>
                <p className={s.floatSub}>{family ? `${nameOf(family.to, "The family")} will hear who is coming.` : "Nobody else is booked."}</p>
              </li>
            ) : null}
          </ol>
          <figcaption className={s.photoCaption}>{`Photo: an illustration from Pexels, not someone in this run. ${sim ? "The cards come from the simulated run below: no phone rang." : "The cards come from the recorded run below."}`}</figcaption>
        </figure>
      </Section>

      <Section id="how-it-works" eyebrow="More than an answering service" title="Taking the message is the easy part." accent="Covered does the rest.">
        <ol className={s.loop} aria-label="What Covered does">
          {LOOP_STOPS.map((stop, i) => (
            <li key={stop.key}>
              <a href={`#${stop.key}`}>
                <span className={s.stop} data-first={i === 0 ? "true" : "false"}>{stop.n}</span>
                <strong>{stop.title}</strong>
              </a>
              <p>{stopLine[stop.key]}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section id="hears" eyebrow="01 Hears" title="It hears who is out, and which shift." lead={`What Covered wrote down when ${caller} called.`}>
        <dl className={cx(s.card, s.recorded)}>
          <div><dt>Who</dt><dd><UntrustedText text={caller} max={40} /></dd></div>
          <div><dt>Why</dt><dd>{b.callout ? REASON_WORD[b.callout.reason] : "Not recorded"}</dd></div>
          <div><dt>Shift</dt><dd>{end.shift ? <><UntrustedText text={end.shift.client} max={60} /><span className={s.hours}>{end.shift.hours}</span></> : "Not recorded"}</dd></div>
          <div><dt>When</dt><dd>{b.openedAt ? clock(b.openedAt) : "Not recorded"}</dd></div>
        </dl>
      </Section>

      <Section id="chooses" eyebrow="02 Chooses" title={heads.chooses} lead="The server checks every rule before anyone is called or booked. The AI can't skip one." tone="wash">
        <div className={s.split}>
          <div className={s.card}>
            <h3>Why these people</h3>
            <ol className={s.people}>
              {chosen.map(({ l, c }) => (
                <li key={l.attemptId}>
                  <Avatar name={l.firstName} />
                  <span><strong><UntrustedText text={l.firstName} max={40} /></strong>
                    <UntrustedText className={s.reason} text={(c?.reasons ?? []).map(plainReason).join(" · ")} max={160} glue /></span>
                </li>
              ))}
            </ol>
          </div>
          <div className={s.card}>
            {b.excluded.length > 0 ? (
              <>
                <h3>{`Not called (${b.excluded.length})`}</h3>
                <ul className={s.lines} aria-label="Not called under your rules">
                  {b.excluded.map((e) => <li key={e.caregiverId}><UntrustedText text={notCalledLine(e.firstName, e.reason)} max={120} glue /></li>)}
                </ul>
              </>
            ) : <p className={s.quiet}>Nobody was ruled out in this run.</p>}
            {b.needsApproval.length > 0 ? (
              <>
                <h3>Needs your OK first</h3>
                <ul className={s.lines}>
                  {b.needsApproval.map((p) => <li key={p.caregiverId}><UntrustedText text={notCalledLine(p.firstName, p.reasons.join(", "))} max={120} glue /></li>)}
                </ul>
              </>
            ) : null}
            {b.proposals.map((p) => (
              <p className={s.proposal} key={p.proposalId}>
                {`Suggested after ${nameOf(p.firstName, "a caregiver")}'s call. ${SUGGESTION_STATUS} `}
                <UntrustedText text={plainRule(p.sentence)} max={240} />
              </p>
            ))}
          </div>
        </div>
      </Section>

      <Section id="calls" eyebrow="03 Calls" title={heads.calls} accent="The first yes wins.">
        <ol className={s.calls} aria-label="The calls in this run">
          {callSteps(run).map((c) => (
            <li key={c.key} className={s.card} aria-label={`${cleanUntrusted(c.name, 40)}'s call`}>
              <p className={s.person}><Avatar name={c.name} tone={c.words.at(-1)?.tone ?? "quiet"} />
                <span><strong><UntrustedText text={c.name} max={40} /></strong>{c.reason ? <UntrustedText className={s.reason} text={c.reason} max={60} /> : null}</span></p>
              <ol className={s.words}>
                {c.words.map((w, i) => <li key={i} className={s.word} data-tone={w.tone}><Glyph name={w.glyph} size={14} />{w.word}</li>)}
              </ol>
              {/* The person's decisive words (C2), in their own voice: never a goodbye said after the call was decided. */}
              {c.decisive ? <q className={s.quote}><UntrustedText text={c.decisive} max={160} voice="human" /></q> : null}
            </li>
          ))}
        </ol>
        <article className={cx(s.card, s.transcript)} aria-labelledby="calls-transcript">
          <h3 id="calls-transcript">{`What ${winnerName} heard and said`}</h3>
          {turns.length > 0 ? (
            <ol className={s.turns}>
              {turns.map((t) => (
                <li key={t.id} data-speaker={t.speaker}>
                  <span className={s.who}>{t.speaker === "agent" ? "Covered" : winnerName}</span>
                  <UntrustedText text={t.text} max={200} voice={t.speaker === "person" ? "human" : "product"} glue />
                  {t.interrupted ? <span className={s.cut}><Glyph name="scissors" size={12} />interrupted</span> : null}
                </li>
              ))}
            </ol>
          ) : <p className={s.quiet}>No call was placed in this run.</p>}
        </article>
      </Section>

      <Section id="books" eyebrow="04 Books and tells" title={`${heads.books} Nobody is booked twice.`} tone="wash">
        {b.receipt ? (
          <ul className={s.tells} aria-label="Who hears back">
            <li className={s.card}>
              <h3>The family</h3>
              {family ? <p>{`Covered will tell ${nameOf(family.to, "the family")}: `}<UntrustedText text={family.line} max={200} glue /></p> : <p className={s.quiet}>No family call is planned in this run.</p>}
              <p className={s.reason}>{`The family hears who is coming, never why ${caller} is off.`}</p>
            </li>
            <li className={s.card}>
              <h3>The others</h3>
              <ul className={s.lines}>{others.map((p) => <li key={p.key}><UntrustedText text={`${p.name}: ${p.word}`} max={80} glue /></li>)}</ul>
            </li>
            <li className={s.card}>
              <h3><UntrustedText text={caller} max={40} /></h3>
              {callback ? <p>{`Covered will call ${caller} back: `}<UntrustedText text={callback.line} max={200} glue /></p> : <p className={s.quiet}>{`No call back to ${caller} is planned in this run.`}</p>}
            </li>
          </ul>
        ) : <p className={s.quiet}>Nothing was booked in this run.</p>}
        <ForEngineers label="For engineers: how each step is checked">
          <h3>01 Hears</h3>
          <p>{`campaign.created · callout.reason ${b.callout?.reason ?? "none"} · ${b.openedAt ? clockTime(b.openedAt, b.tz, { seconds: true }) : "no time"}`}</p>
          {b.callerHears ? <p>{`callout.update · ${clockTime(b.callerHears.at, b.tz, { seconds: true })}`}</p> : null}
          {partsOf("answer").map(partLine)}
          <h3>02 Chooses</h3>
          <p>{`campaign.ranked · rule types: ${[...new Set(b.excluded.map((e) => `${e.rule} (${RULE_LABEL[e.rule] ?? "Rule"})`))].join(", ") || "none"} · rules version ${b.rulesVersion ?? "unknown"}`}</p>
          <p>{`People checked = candidates ${b.candidates.length} + excluded ${b.excluded.length} + needsApproval ${b.needsApproval.length}. Ranking scores continuity with the client, distance and hours this week.`}</p>
          <h3>03 Calls</h3>
          {partsOf("ring").map(partLine)}
          <p>The quote on each call is the lane's decisiveLine: the person's latest words while the call was still undecided.</p>
          <h3>04 Books and tells</h3>
          {partsOf("book").map(partLine)}
          <p>{filled && filled.type === "shift.filled" ? `shift.filled · booking ${filled.bookingId} · ${clockTime(filled.at, b.tz, { seconds: true })}` : "No shift.filled event in this run."}</p>
          {b.receipt ? <p>{`timeToFillMs ${b.receipt.timeToFillMs ?? "none"}${sim ? " on the simulated clock" : ""}, from campaign.created to shift.filled.`}</p> : null}
          <h3>The run</h3>
          <p>{`Campaign ${run.campaignId}, ${run.events.length} events, folded by src/shared/board-reducer.ts. Each Covered cell in Why Covered names the event type the engine writes for it: ${rows.map((r) => r.proof).join(", ")}.`}</p>
          <p>Owners and schedulers sign in with passkeys. Caregivers and families are only phoned: they never get an account.</p>
        </ForEngineers>
      </Section>

      <Section id="proof" eyebrow="In this run" title="Every number here comes from the run." tone="ember">
        <SourceLabel source={run.source} className={s.source} />
        {proof.big ? <p className={s.big} data-proof=""><span>{proof.big.lead}</span> <strong>{proof.big.value}</strong></p> : <p>This run has no booking, so there is no time to show.</p>}
        {proof.big && sim ? <p className={s.clock}>On the simulated run's clock</p> : null}
        <ul className={s.facts}>{proof.facts.map((f) => <li key={f}>{f}</li>)}</ul>
      </Section>

      <Section id="why-covered" eyebrow="Why Covered" title="Other tools take the message." accent="Covered covers the shift." tone="wash">
        <table className={s.compare} role="table">
          {/* Review round 1: the ticks say what Covered is built to do, and the caption says what this run is, so they never contradict the limits. */}
          <caption>
            {`What Covered is built to do. ${sim ? "The run on this page is simulated: no phone rang." : "The run on this page is a recording of real calls."} The other two columns: a typical setup. Tools vary.`}
          </caption>
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">What has to happen</th>
              <th scope="col" role="columnheader">Answering service</th>
              <th scope="col" role="columnheader">Scheduling software</th>
              <th scope="col" role="columnheader" data-ours="">Covered</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {rows.map((r) => (
              <tr key={r.proof} role="row">
                <th scope="row" role="rowheader">{r.job}</th>
                <td role="cell" data-label="Answering service">{r.answering}</td>
                <td role="cell" data-label="Scheduling software">{r.scheduling}</td>
                <td role="cell" data-label="Covered" data-ours="" data-proof={r.proof}><Glyph name="check" size={16} />{r.covered}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section id="built-for" eyebrow="Built for" title="Everyone a call-out touches.">
        <div className={s.builtSplit}>
          <ul className={s.built}>
            {BUILT_FOR.map((x) => <li key={x.key} className={s.card}><h3>{x.who}</h3><p>{x.line}</p></li>)}
          </ul>
          <figure className={s.mosaic} data-illustration="">
            <ul className={s.mosaicGrid}>
              {ROLE_PHOTOS.map((p) => (
                <li key={p.key} className={s.tile}>
                  <img src={p.src} width={ROLE_PHOTO_SIZE.width} height={ROLE_PHOTO_SIZE.height} alt={p.alt} loading="lazy" decoding="async" />
                  <span className={s.tileRole}>{p.role}</span>
                </li>
              ))}
            </ul>
            <figcaption className={s.photoCaption}>Photos from Pexels, for illustration. None of these people use Covered.</figcaption>
          </figure>
        </div>
      </Section>

      <Section id="limits" eyebrow="Proof and limits" title="What Covered won't do, and what this page is." tone="ember">
        <div className={s.limits}>
          <div>
            <h3 id="limits-wont">What Covered won't do</h3>
            <ul className={s.wont} aria-labelledby="limits-wont">
              {WONT.map((line) => <li key={line}><span className={s.cross}><Glyph name="cross" size={14} /></span>{line}</li>)}
            </ul>
          </div>
          <div>
            <h3>How Twilio powers it</h3>
            <p className={s.lead}>{`Each step lights up only when this run's log shows it.${sim ? " A simulated run has no phone calls." : ""}`}</p>
            <ol className={s.path}>
              {steps.map((p) => (
                <li key={p.key} data-lit={p.lit ? "true" : "false"}>
                  <Glyph name={p.lit ? "check" : "dash"} />
                  <span>
                    <strong>{p.title}</strong> {p.what}
                    <span className={s.evidence}>{p.lit ? `Seen in this run at ${p.lit.at}` : p.unlitReason}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>
          <div>
            <h3>What this page is</h3>
            {/* Ruling D14: every line follows the run's source, so the list never says "no real run" beside a real one. */}
            <ul aria-label="Limits">
              {sim ? (
                <li>No run on this site was recorded from real calls: the one run here is simulated. The caregivers are AI playing a part, the phone calls are pretend and no phone rang.</li>
              ) : <li>The run above is a recording of real calls.</li>}
              <li>{"Every name, time and quote on this page comes from the engine's event log, exported by a script, never typed by hand."}</li>
              <li>{`Not on this site yet: ${[sim ? "a recorded run of real calls" : null, take ? null : "taking the call yourself", "the rules page", "the morning report and call logs"].filter(Boolean).join(", ")}.`}</li>
              {origin ? <li>{`Taking the call yourself runs on Covered's server, at ${new URL(origin).host}.`}</li> : null}
              <li>{`${PRIVACY_FACT} Fonts are served from this site under the SIL Open Font License.`}</li>
              {hasServer()
                ? <li>Service health and spend are on the <Link href={paths.status()}>status page</Link>, with real values or none.</li>
                : <li>This preview has no server yet: service health and spend appear once it runs.</li>}
            </ul>
          </div>
        </div>
      </Section>

      <Section id="start" className={s.closing} title="Watch a call-out get covered." lead={`The ${runWord} run above, from ${caller}'s call to the booking, at the pace it happened.`}>
        <div className={s.actions}>
          <PillLink href={paths.replay(run.campaignId)} glyph="play">See a morning, start to finish</PillLink>
          {take
            ? <PillLink href={take} variant="secondary">Take the call yourself</PillLink>
            : <DisabledPill reason="Opens once Covered has a public phone number.">Take the call yourself</DisabledPill>}
        </div>
      </Section>
    </>
  );
}
