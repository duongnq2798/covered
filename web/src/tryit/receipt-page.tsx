import type { CampaignSummary, TryReceipt } from "@shared/api";
import { paths } from "@shared/routes";
import { useCallback, useEffect, useRef, useState } from "react";
import panels from "../board/panels.module.css";
import { TechnicalShell } from "../ui/technical-shell";
import { clockTime } from "../lib/format";
import { useDocumentTitle } from "../lib/use-document-title";
import { Glyph } from "../ui/glyph";
import { PageFrame } from "../ui/page-frame";
import { PillLink } from "../ui/pill";
import { ErrorBox, Skeleton } from "../ui/states";
import { cleanUntrusted, UntrustedText } from "../ui/untrusted-text";
import s from "./tryit.module.css";
import { CALL_IN_RECEIPT, CALL_IN_SOURCE_LABEL, PHONE_MODE_RECEIPT, PHONE_SOURCE_LABEL, TEXT_MODE } from "./words";

const defaultFetch: typeof fetch = (...a) => globalThis.fetch(...a);
const NBSP = " ";
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)}${NBSP}s`;

/** How fast Covered answered, in words; a number never leaves its unit. */
export function latencyLine(l: TryReceipt["latency"]): string {
  if (l.turns >= 2 && l.p50Ms !== null && l.p95Ms !== null) return `Median ${seconds(l.p50Ms)}, slowest ${seconds(l.p95Ms)}, over ${l.turns} replies`;
  if (l.turns === 1 && l.singleMs !== null) return `${seconds(l.singleMs)}, from one reply`;
  return "No replies were timed in this run.";
}

/** The run's time zone in words for What happened: "America/New_York" reads "Times are New York time.", "UTC" reads "Times are UTC." */
export function zoneLine(tz: string): string {
  const zone = cleanUntrusted(tz, 60);
  const city = zone.slice(zone.lastIndexOf("/") + 1).replace(/_/g, " ").trim();
  return zone.includes("/") && city ? `Times are ${city} time.` : `Times are ${zone}.`;
}

type Load = { kind: "loading" } | { kind: "missing" } | { kind: "error" } | { kind: "ready"; receipt: TryReceipt; client: string | null };

/**
 * /r/:runId (spec §2.5, §4): the shareable receipt. It reads only; no write key is needed. The header's client name
 * comes from the run's summary and is left out if that fetch fails (the receipt itself has no shift fields).
 */
export function ReceiptPage({ runId, fetchImpl = defaultFetch }: { runId: string; fetchImpl?: typeof fetch }) {
  useDocumentTitle("Your run · Covered");
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const fetchRef = useRef(fetchImpl);

  useEffect(() => {
    let gone = false;
    const base = `/api/try/runs/${encodeURIComponent(runId)}`;
    setLoad({ kind: "loading" });
    (async () => {
      try {
        const r = await fetchRef.current(`${base}/receipt`);
        if (r.status === 404) { if (!gone) setLoad({ kind: "missing" }); return; }
        if (!r.ok) throw new Error(String(r.status));
        const receipt = (await r.json()) as TryReceipt;
        let client: string | null = null;
        try {
          const sr = await fetchRef.current(base);
          if (sr.ok) {
            const name = ((await sr.json()) as Partial<CampaignSummary>).clientName;
            if (typeof name === "string" && name.trim()) client = name;
          }
        } catch { /* no shift line */ }
        if (!gone) setLoad({ kind: "ready", receipt, client });
      } catch {
        if (!gone) setLoad({ kind: "error" });
      }
    })();
    return () => { gone = true; };
  }, [runId, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  if (load.kind === "missing") {
    return (
      <PageFrame>
        <div className="page-narrow">
          <h1>Your run</h1>
          <p>This run has expired or never existed. Runs are kept for 7 days.</p>
          <PillLink href={paths.try()}>Start your own</PillLink>
        </div>
      </PageFrame>
    );
  }
  if (load.kind === "error") {
    return (
      <PageFrame>
        <div className="page-narrow">
          <h1>Your run</h1>
          <ErrorBox title="The run could not be loaded" hint="Covered could not be reached. Check your connection, then try again." code="receipt_unreachable" onRetry={retry} />
        </div>
      </PageFrame>
    );
  }
  if (load.kind === "loading") {
    return (
      <PageFrame loading>
        <div className="page-narrow">
          <h1>Your run</h1>
          <Skeleton label="Loading the receipt" lines={5} />
        </div>
      </PageFrame>
    );
  }
  return <Receipt receipt={load.receipt} client={load.client} />;
}

function Receipt({ receipt: r, client }: { receipt: TryReceipt; client: string | null }) {
  const [open, setOpen] = useState(false);
  const t = (iso: string) => clockTime(iso, r.tz);
  const booked = r.booking !== null && r.booking.result === "won";
  const who = r.booking?.firstName ? cleanUntrusted(r.booking.firstName, 80) : "Someone";
  const parts = booked ? r.booking?.parts : undefined;
  return (
    <PageFrame>
      <div className="page-narrow">
        <p className={s.mode}><Glyph name="talk" size={16} />{r.mode === "phone" ? PHONE_MODE_RECEIPT : r.mode === "call_in" ? CALL_IN_RECEIPT : TEXT_MODE}</p>
        {/* One call of a phone run is real: the receipt says which, before anyone reads "Rosa picked up". */}
        {r.mode === "text" ? null : <p className={s.runNote}>{r.mode === "phone" ? PHONE_SOURCE_LABEL : CALL_IN_SOURCE_LABEL}</p>}
        <h1>Your run</h1>
        {client ? <p className={s.runNote}><UntrustedText text={client} max={60} /></p> : null}

        <section className={s.receiptSection} aria-labelledby="rc-happened">
          <h2 id="rc-happened">What happened</h2>
          <p className={s.runNote}>{zoneLine(r.tz)}</p>
          <ol className={s.steps}>
            {r.steps.map((st) => (
              <li key={st.eventId}>
                <a href={`#event-${st.eventId}`} className={s.stepTime} onClick={() => setOpen(true)}>{t(st.at)}</a>
                {" "}<UntrustedText text={st.text} max={280} glue />
              </li>
            ))}
          </ol>
        </section>

        <section className={s.receiptSection} aria-labelledby="rc-booking">
          <h2 id="rc-booking">The booking</h2>
          <p>{!booked ? "Nobody was booked in this run." : parts ? `${who} were booked, each for part of the shift.` : `${who} was booked.`}</p>
          {parts ? (
            <ul className={s.steps} aria-label="Who does which hours">
              {parts.map((p) => <li key={p.startAt}>{`${cleanUntrusted(p.firstName, 40)}, ${t(p.startAt)}–${t(p.endAt)}`}</li>)}
            </ul>
          ) : null}
        </section>

        <section className={s.receiptSection} aria-labelledby="rc-fast">
          <h2 id="rc-fast">How fast Covered answered</h2>
          <p>{latencyLine(r.latency)}</p>
        </section>

        <section className={s.receiptSection} aria-labelledby="rc-talk">
          <h2 id="rc-talk">The conversation</h2>
          <div className={s.receiptChat}>
            {r.transcript.map((l, i) => (
              <div key={i} className={s.bubbleRow} data-side={l.speaker}>
                <span className={s.bubbleWho}>{l.speaker === "agent" ? "Covered" : r.mode === "call_in" ? "You, as Lan" : "Minh"}</span>
                <p className={s.bubble} data-speaker={l.speaker}>
                  <UntrustedText text={l.text} max={600} voice={l.speaker === "agent" ? "product" : "human"} glue />
                </p>
              </div>
            ))}
          </div>
        </section>

        <TechnicalShell storageKey="covered.receiptDetailsOpen" forceOpen={open}>
          <dl className={panels.facts}>
            <dt>Campaign</dt><dd className="voice-machine">{cleanUntrusted(r.campaignId, 80)}</dd>
            <dt>Time zone</dt><dd className="voice-machine">{cleanUntrusted(r.tz, 60)}</dd>
            {r.booking ? (
              <>
                <dt>Booking</dt><dd className="voice-machine">{`${r.booking.parts ? "offer_partial" : "accept_shift"} returned ${cleanUntrusted(r.booking.result, 40)}`}</dd>
              </>
            ) : null}
            {r.steps.map((st) => (
              <div key={st.eventId} id={`event-${st.eventId}`} style={{ display: "contents" }}>
                <dt>{`Event ${st.eventId}`}</dt>
                <dd className="voice-machine"><UntrustedText text={st.text} max={60} />{` · ${clockTime(st.at, r.tz, { seconds: true })}`}</dd>
              </div>
            ))}
          </dl>
        </TechnicalShell>
      </div>
    </PageFrame>
  );
}
