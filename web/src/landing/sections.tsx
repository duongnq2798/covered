import { foldEvents } from "@shared/board-reducer";
import type { RecordedRun } from "@shared/recorded-run";
import { paths } from "@shared/routes";
import type { ReactNode } from "react";
import { cx } from "../lib/format";
import { Link } from "../router";
import { hasServer, tryHref } from "../site";
import { ErrorBoundary } from "../ui/error-boundary";
import { Glyph } from "../ui/glyph";
import { DisabledPill, PillLink } from "../ui/pill";
import { PRIVACY_FACT } from "../ui/site-footer";
import { SourceLabel } from "../ui/source-label";
import { cleanUntrusted, UntrustedText } from "../ui/untrusted-text";
import { glueLabel, plainReason, plainRule, SUGGESTION_STATUS } from "../words/vocabulary";
import { countWord, firstWaveSize } from "./call-path";
import { dayLabel, REAL_CALLS, REPO_URL, TEST_COUNTS } from "./evidence";
import { frameCast, heroFrame } from "./hero-frame";
import { MORE_PROMISES, PromiseTests } from "./promise-tests";
import { RunStage } from "./run-stage";
import claudeIcon from "./icons/claude-icon.svg";
import deepgramIcon from "./icons/deepgram.svg";
import sqliteIcon from "./icons/file-sqlite.svg";
import googleIcon from "./icons/google-icon.svg";
import nodeIcon from "./icons/nodejs-icon.svg";
import reactIcon from "./icons/react.svg";
import twilioIcon from "./icons/twilio.svg";
import tsIcon from "./icons/typescript-icon.svg";
import s from "./sections.module.css";

function Section({ id, title, lead, tone, className, children }: {
  id: string; title: string; lead?: ReactNode; tone?: "wash" | "deep"; className?: string; children: ReactNode;
}) {
  return (
    <section className={cx(s.section, tone === "wash" && s.wash, tone === "deep" && "deep", className)} id={id} aria-labelledby={`${id}-h`}>
      <div className="frame">
        <div className={s.head}>
          <h2 id={`${id}-h`}>{glueLabel(title)}</h2>
          {lead ? <p className={s.lead}>{lead}</p> : null}
        </div>
        {children}
      </div>
    </section>
  );
}

/** A name from the run, cleaned like any outside text, for the places where it is part of a sentence. */
const nameOf = (name: string | undefined, fallback: string) => (name ? cleanUntrusted(name, 40) : fallback);
const upper = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** The icons in "Built with": each is its owner's mark (CC0 files from gilbarbara/logos, see icons/credits.json), served from this site. */
const STACK = [
  { name: "Twilio", icon: twilioIcon, w: 24, h: 24 },
  { name: "Claude", icon: claudeIcon, w: 24, h: 24 },
  { name: "Node.js, Fastify", icon: nodeIcon, w: 21, h: 24 },
  { name: "TypeScript", icon: tsIcon, w: 24, h: 24 },
  { name: "SQLite", icon: sqliteIcon, w: 24, h: 24 },
  { name: "React 19, Vite", icon: reactIcon, w: 24, h: 21 },
  { name: "Google speech", icon: googleIcon, w: 23, h: 24 },
  { name: "Deepgram", icon: deepgramIcon, w: 22, h: 24 },
] as const;

/** The questions an agency and a judge ask first. Every answer is a fact of the build or of this page. */
const FAQ: readonly { q: string; a: ReactNode }[] = [
  { q: "Does Covered say it is an AI?", a: "Yes, first, on every call it makes, before it names anyone or anything." },
  { q: "Which agencies use Covered today?", a: "None yet. Covered is a hackathon entry running on one server, with no customers. Northfield Home Care and everyone in the run on this page are example data." },
  { q: "Can it book someone my rules exclude?", a: "No. The server checks every rule before anyone is called or booked, and the AI can't skip one. A yes is a tool call the server can refuse." },
  { q: "Which languages can a call be in?", a: "English and Vietnamese, in each caregiver's saved language. Google handles Vietnamese speech and Deepgram handles English." },
  { q: "Does the family hear why a caregiver is off?", a: "No. The family hears who is coming and when, never why." },
  { q: "What happens to my number on Try it?", a: "Phone mode needs a private access code, and you call Covered. Your number is never stored, only a keyed hash of it for the daily limits, deleted with the run. Covered never calls you back." },
  { q: "Can I read the code?", a: <>Yes. It is open source under the MIT license, <a href={REPO_URL}>on GitHub</a>.</> },
];

/** What Try it allows, from the server's defaults (src/config.ts: TRY_RUNS_PER_IP_PER_DAY, TRY_RUN_MAX_MINUTES, …). */
const TRY_TERMS = [
  { k: "Runs", v: "3 a day for each address; 5 minutes and 20 messages each" },
  { k: "Spend", v: "Stops at $0.75 of Claude usage a run" },
  { k: "Phone mode", v: "Call Covered from your own phone, with a private access code" },
  { k: "Your number", v: "Kept only as a keyed hash for the daily limits" },
] as const;

/**
 * The receipt redesign's sections (design/v2/c, with B's ranking window and FAQ and A's caregiver call). Every name,
 * time, quote and count in sections 1 to 3 is read from the recorded run (ruling W10: nothing here is invented); the
 * dated figures in "What is real today" come from evidence.ts. Nothing reads the window, a media query or the clock while
 * rendering, so the server's markup is the client's first render.
 */
export function LandingSections({ run }: { run: RecordedRun }) {
  const b = foldEvents(run.events);
  const sim = run.source === "sim";
  const take = tryHref();
  const cast = frameCast(b);
  const end = heroFrame(b, cast);
  const caller = nameOf(b.callout?.firstName, "A caregiver");
  const n = firstWaveSize(run);
  const winner = b.lanes.find((l) => l.attemptId === b.receipt?.attemptId) ?? b.lanes.find((l) => l.wave === 1 && l.rank === 1);
  const winnerName = nameOf(winner?.firstName, "the caregiver");
  const turnsOf = (attemptId: string | undefined) => run.events.flatMap((e) => (e.type === "attempt.turn" && e.attemptId === attemptId ? [e] : []));
  const turns = turnsOf(winner?.attemptId);
  // What the caregiver hears before they say a word: the opening of the winner's call, as the run recorded it.
  const firstReply = turns.findIndex((t) => t.speaker === "person");
  const opening = turns.slice(0, firstReply < 0 ? 1 : firstReply).filter((t) => t.speaker === "agent");
  const street = b.shift?.street ?? null;
  const firstWave = b.lanes.filter((l) => l.wave === 1).sort((x, y) => x.rank - y.rank);
  const chosenIds = new Set(firstWave.map((l) => l.caregiverId));
  const ranked = b.candidates.filter((c) => chosenIds.has(c.caregiverId)).sort((x, y) => x.rank - y.rank);
  const behind = b.candidates.filter((c) => !chosenIds.has(c.caregiverId));
  const family = b.followups.find((f) => f.kind === "family");
  const callback = b.followups.find((f) => f.kind === "callback");
  // What each other person called heard last: the engine's own closing line on their call.
  const others = firstWave.filter((l) => l.attemptId !== winner?.attemptId).map((l) => {
    const last = turnsOf(l.attemptId).filter((t) => t.speaker === "agent").at(l.state === "voicemail" ? 0 : -2);
    return { key: l.attemptId, who: l.state === "voicemail" ? `${nameOf(l.firstName, "A caregiver")}'s voicemail` : nameOf(l.firstName, "A caregiver"), line: last?.text ?? null };
  });
  const phones = REAL_CALLS.find((c) => c.key === "real-phones");

  return (
    <>
      <Section id="calls" title={`1. ${n > 1 ? `${upper(countWord(n))} phones ring at once.` : "The best person's phone rings first."}`}
        lead="The first yes books the shift. Every other call still open hears one closing line, in full, and hangs up.">
        <div className={s.callsGrid}>
          <dl className={s.compare}>
            <div><dt>By hand</dt><dd>One number at a time, and a voicemail for each.</dd></div>
            <div><dt>With Covered</dt><dd>{`The best ${n > 1 ? countWord(n) : "people"}, together, chosen by your rules.`}</dd></div>
            <div><dt>{sim ? "This run" : "This recording"}</dt><dd><SourceLabel source={run.source} />{`: press play, drag the slider, or jump to a moment.`}</dd></div>
          </dl>
          <div className={cx(s.tray, s.traySun)}>
            {/* A run that cannot be drawn replaces the frame only. */}
            <ErrorBoundary title="The run can't be drawn" hint="The recorded run holds data the frame can't show. The replay still works." code="scene_unavailable">
              <RunStage run={run} />
            </ErrorBoundary>
          </div>
        </div>
      </Section>

      <Section id="rules" tone="wash" title="2. Your rules choose who." lead="Every caregiver is ranked, held for your OK or not called, and the reason is written down.">
        <figure className={cx(s.tray, s.trayLeaf)}>
          <div className={s.window}>
            <p className={s.windowHead}>
              <span>{`Who to call for ${end.shift ? cleanUntrusted(end.shift.client, 60) : "this shift"}, and why`}</span>
              <SourceLabel source={run.source} className={s.tag} />
            </p>
            <div className={s.panes}>
              <div className={s.pane}>
                <table className={s.index}>
                  <caption>Called first</caption>
                  <thead><tr><th scope="col">Rank</th><th scope="col">Caregiver</th><th scope="col">Why</th></tr></thead>
                  <tbody>
                    {ranked.map((c) => (
                      <tr key={c.caregiverId}>
                        <td className={s.num}>{c.rank}</td>
                        <th scope="row"><UntrustedText text={c.firstName} max={40} /></th>
                        <td><UntrustedText text={upper(c.reasons.map(plainReason).join(", ") || "Ranked by the rules")} max={160} glue /></td>
                      </tr>
                    ))}
                    {behind.length > 0 ? (
                      <tr className={s.quiet}>
                        <td className={s.num}>{`${ranked.length + 1}–${ranked.length + behind.length}`}</td>
                        <th scope="row">{`${behind.length} more`}</th>
                        <td>Ranked behind them, called in later waves if needed</td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
                {b.needsApproval.length > 0 ? (
                  <table className={cx(s.index, s.hold)}>
                    <caption>Needs your OK first</caption>
                    <thead className="sr-only"><tr><th scope="col">Caregiver</th><th scope="col">Why</th><th scope="col">State</th></tr></thead>
                    <tbody>
                      {b.needsApproval.map((p) => (
                        <tr key={p.caregiverId}>
                          <th scope="row"><UntrustedText text={p.firstName} max={40} /></th>
                          <td><UntrustedText text={upper(p.reasons.map(plainReason).join(", "))} max={160} glue /></td>
                          <td><span className={s.state}><Glyph name="hold" size={14} />Held</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
              </div>
              {b.excluded.length > 0 ? (
                <table className={cx(s.index, s.out)}>
                  <caption>{`Not called, and why (${b.excluded.length})`}</caption>
                  <thead><tr><th scope="col">Caregiver</th><th scope="col">Reason</th><th scope="col">Rule</th></tr></thead>
                  <tbody>
                    {b.excluded.map((e) => (
                      <tr key={e.caregiverId}>
                        <th scope="row"><UntrustedText text={e.firstName} max={40} /></th>
                        <td><UntrustedText text={upper(plainReason(e.reason))} max={120} glue /></td>
                        <td><code data-technical="">{e.rule}</code></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <p className={s.quietLine}>Nobody was ruled out in this run.</p>}
            </div>
          </div>
        </figure>
        {b.proposals.map((p) => (
          <div className={s.suggest} key={p.proposalId}>
            <p className={s.suggestRule}><UntrustedText text={plainRule(p.sentence)} max={240} /></p>
            <p className={s.suggestNote}>{`Suggested after ${nameOf(p.firstName, "a caregiver")}'s call. ${SUGGESTION_STATUS}`}</p>
          </div>
        ))}
      </Section>

      <Section id="hear" title="3. Everyone hears the right thing." lead={`Covered says it is an AI before anything else. The address comes only after the yes, and ${caller}'s reason stays with the agency.`}>
        <div className={s.hearGrid}>
          <article className={cx(s.tray, s.traySky)} aria-labelledby="hear-call">
            <div className={s.call}>
              <header className={s.callHead}>
                <p className={s.callWho} id="hear-call">{`On a call with ${winnerName}`}</p>
                <SourceLabel source={run.source} className={s.tag} />
              </header>
              {turns.length > 0 ? (
                <ol className={s.turns}>
                  {turns.map((t, i) => {
                    const ai = t.speaker === "agent" && i === 0;
                    const address = t.speaker === "agent" && street !== null && t.text.includes(street);
                    return (
                      <li key={t.id} data-speaker={t.speaker}>
                        <span className={s.who}>{t.speaker === "agent" ? "Covered" : winnerName}</span>
                        <UntrustedText text={t.text} max={200} voice={t.speaker === "person" ? "human" : "product"} glue />
                        {ai ? <span className={s.flag}><Glyph name="check" size={12} />Says it’s an AI</span> : null}
                        {address ? <span className={s.flag}><Glyph name="check" size={12} />Address after the yes</span> : null}
                      </li>
                    );
                  })}
                </ol>
              ) : <p className={s.quietLine}>No call was placed in this run.</p>}
            </div>
          </article>
          <div className={s.hears}>
            <h3 className={s.hearsTitle}>Who hears what</h3>
            <ul className={s.hearList}>
              {family ? <li><p className={s.hearWho}>{`${nameOf(family.to, "The family")}, the family`}</p><p><UntrustedText text={family.line} max={200} voice="product" glue /></p></li> : null}
              {callback ? <li><p className={s.hearWho}>{`${caller}, who called in sick`}</p><p><UntrustedText text={callback.line} max={200} voice="product" glue /></p></li> : null}
              {others.map((o) => o.line ? <li key={o.key}><p className={s.hearWho}><UntrustedText text={o.who} max={60} /></p><p><UntrustedText text={o.line} max={200} voice="product" glue /></p></li> : null)}
            </ul>
            {phones ? (
              <aside className={s.realCall} aria-labelledby="hear-real">
                <p className={s.realHead}><span className={s.realTag}>{phones.tag}</span><time dateTime={phones.date}>{dayLabel(phones.date)}</time></p>
                <p id="hear-real" className={s.realTitle}>On real phones, Lan called in Vietnamese and Covered answered in Vietnamese.</p>
                <p className={s.vi}><span lang="vi" className="voice-human">“Dạ, em bị sốt.”</span> <span className={s.gloss}>“I have a fever.” As Google speech heard it, from the test log.</span></p>
                <p className={s.realLine}>{`${phones.big.note}. Build `}<code>{phones.build}</code>.</p>
              </aside>
            ) : null}
          </div>
        </div>
      </Section>

      <Section id="tests" tone="wash" title="4. When a call goes wrong." lead="What each person hears, beside the test in the repo that holds it.">
        <PromiseTests />
        <dl className={s.also}>
          {MORE_PROMISES.map((m) => (
            <div key={m.promise}><dt>{m.promise}</dt><dd><a href={`${REPO_URL}/blob/main/${m.file}`}><code>{m.file}</code></a></dd></div>
          ))}
        </dl>
      </Section>

      <Section id="built" title="5. One log behind every screen." lead="Claude talks and asks. A coordinator decides. Every decision becomes an event, and every screen reads the same events.">
        <figure className={s.diagram} aria-label="How Covered is built: Twilio carries the calls, the Covered server decides, one event log feeds every screen">
          <div className={s.zone}>
            <p className={s.zoneName}><img src={twilioIcon} alt="" width={20} height={20} />Twilio</p>
            <div className={s.node}><p className={s.nodeT}>Calls API, async AMD</p><p className={s.nodeD}>Places the calls; tells a person from a machine before anyone is named.</p></div>
            <div className={s.node}><p className={s.nodeT}>ConversationRelay</p><p className={s.nodeD}>One WebSocket per call: speech in as text, text out as a voice.</p></div>
          </div>
          <div className={s.wire} aria-hidden="true"><span>text</span></div>
          <div className={s.zone}>
            <p className={s.zoneName}><img src={nodeIcon} alt="" width={18} height={20} />Covered server</p>
            <div className={s.node}>
              <p className={s.nodeT}><img src={claudeIcon} alt="" width={16} height={16} />Claude, on each call</p>
              <p className={s.toolList} data-technical=""><code>accept_shift</code><code>decline_shift</code><code>offer_partial</code></p>
            </div>
            <div className={cx(s.node, s.nodeKey)}><p className={s.nodeT}>Coordinator</p><p className={s.nodeD}>Rules, the spend gate and the compare-and-set booking.</p></div>
          </div>
          <div className={s.wire} aria-hidden="true"><span>events</span></div>
          <div className={s.zone}>
            <p className={s.zoneName}>One event log</p>
            <div className={s.node}>
              <ol className={s.events}>
                <li><code data-technical="">attempt.outcome</code></li>
                <li><code data-technical="">shift.filled</code></li>
                <li><code data-technical="">followup.planned</code></li>
              </ol>
              <p className={s.nodeD}><code data-technical="">foldEvents()</code> reads it for every screen.</p>
            </div>
            <ul className={s.screens}><li>Board</li><li>Replay</li><li>Receipt</li></ul>
          </div>
        </figure>
        <ul className={s.stack} aria-label="Built with">
          {STACK.map((t) => <li key={t.name}><img src={t.icon} alt="" width={t.w} height={t.h} loading="lazy" decoding="async" />{t.name}</li>)}
        </ul>
      </Section>

      <Section id="evidence" tone="wash" title="What is real today." lead="Each with the build it ran on. Nothing in this list is simulated.">
        <ol className={s.rows}>
          {REAL_CALLS.map((c) => (
            <li key={c.key}>
              <p className={s.rowsWhen}><time dateTime={c.date}>{dayLabel(c.date)}</time><code>{c.build}</code></p>
              <div className={s.rowsWhat}><h3>{c.title}</h3><p>{c.line}</p></div>
              <p className={s.rowsFig}><b>{c.big.value}</b><span>{c.big.note}</span></p>
            </li>
          ))}
          {TEST_COUNTS.map((t) => (
            <li key={t.key}>
              <p className={s.rowsWhen}>{t.date ? <time dateTime={t.date}>{dayLabel(t.date)}</time> : null}<code>{t.build}</code></p>
              <div className={s.rowsWhat}><h3>{t.title}</h3></div>
              <p className={s.rowsFig}><b>{t.value}</b><span>{t.unit}</span></p>
            </li>
          ))}
        </ol>
        <div className={s.limits}>
          <h3>Limits</h3>
          <ul>
            <li>A hackathon entry on one server, with no customers yet.</li>
            {sim
              ? <li>{"The run on this page is simulated: the caregivers are scripted AI personas and no phone rang. The real calls above are separate runs, on the owner's own phones."}</li>
              : <li>The run on this page is a recording of real calls.</li>}
            <li>{"Every name, time and quote in sections 1 to 3 comes from the engine's event log, exported by a script, never typed by hand."}</li>
            <li>{`${PRIVACY_FACT} Fonts and icons are served from this site.`}</li>
          </ul>
          <ul className={s.links}>
            <li><Link href={paths.replay(run.campaignId)}>The recorded run</Link></li>
            {hasServer() ? <li><Link href={paths.status()}>Service status</Link></li> : null}
            <li><a href={REPO_URL}>Code on GitHub</a></li>
          </ul>
        </div>
      </Section>

      <Section id="faq" title="Questions." lead="What schedulers, caregivers and judges ask first.">
        <div className={s.faq}>
          {FAQ.map((f) => (
            <details key={f.q} className={s.qa}>
              <summary><span>{f.q}</span><Glyph name="arrow" size={14} /></summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </Section>

      <Section id="try" className={s.close} title="Take the call yourself." lead="You play Minh, in the browser or on your own phone. Covered opens the call as it did in the run; answer however you like.">
        <div className={s.tryGrid}>
          <div className={s.tryText}>
            <dl className={s.terms}>
              {TRY_TERMS.map((t) => <div key={t.k}><dt>{t.k}</dt><dd>{t.v}</dd></div>)}
            </dl>
            <div className={s.actions}>
              {take
                ? <PillLink href={take}>Take the call yourself</PillLink>
                : <DisabledPill reason="Opens once Covered has a public phone number.">Take the call yourself</DisabledPill>}
              <PillLink href={paths.replay(run.campaignId)} variant="secondary" glyph="play">See a morning, start to finish</PillLink>
            </div>
          </div>
          <figure className={cx(s.tray, s.trayLeaf)} aria-label={`What ${winnerName} heard first in the recorded run`}>
            <div className={s.script}>
              <p className={s.scriptHead}><span>{`You are ${winnerName}`}</span><SourceLabel source={run.source} className={s.tag} /></p>
              <ol className={s.scriptLines}>
                {opening.map((t) => <li key={t.id}><b>Covered</b><UntrustedText text={t.text} max={240} voice="product" glue /></li>)}
                <li className={s.you}><b>You</b><span className={s.cue}>Your turn</span></li>
              </ol>
              <p className={s.tryLabel}>Things to try</p>
              <ul className={s.tryKeys}>
                <li>Ask where it is</li>
                <li>Say you can only come an hour late</li>
                <li>Talk over it</li>
                <li>Say no, or yes</li>
              </ul>
            </div>
          </figure>
        </div>
      </Section>
    </>
  );
}
