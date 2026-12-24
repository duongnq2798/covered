import type { TryOptions } from "@shared/api";
import { DEMO_RUN_ID } from "@shared/recorded-run";
import { paths } from "@shared/routes";
import { useEffect, useId, useRef, useState } from "react";
import { useDocumentTitle } from "../lib/use-document-title";
import { PageFrame } from "../ui/page-frame";
import { PillButton, PillLink } from "../ui/pill";
import { ReceiptCode } from "./receipt-code";
import { startRun } from "./start-run";
import s from "./tryit.module.css";
import {
  CALL_IN_FINE_PRINT, CALL_IN_LEAD, CALL_IN_STEPS, CALL_IN_STEPS_LABEL, CARD_FINE_PRINT, CARD_LEAD, CARD_TITLE, CHOICE_CALL_IN, CHOICE_LEGEND,
  CHOICE_PHONE, CHOICE_TYPE, NETWORK_ERROR, PHONE_CONSENT, PHONE_FINE_PRINT, REFUSAL_COPY,
} from "./words";

const defaultFetch: typeof fetch = (...a) => globalThis.fetch(...a);
type CallIn = NonNullable<TryOptions["callIn"]>;

/**
 * Phone mode is offered only once the server has said so; until then (and on any failure, or in the prerender) the card is
 * the text card. `countries`: Covered may call the judge there ("Call my phone"); `callIn`: the judge calls Covered.
 */
function usePhoneOptions(fetchImpl: typeof fetch): { countries: string[] | null; callIn: CallIn | null; known: boolean } {
  const [options, setOptions] = useState<{ countries: string[] | null; callIn: CallIn | null; known: boolean }>({ countries: null, callIn: null, known: false });
  useEffect(() => {
    let gone = false;
    fetchImpl("/api/try/options").then(async (r) => {
      if (!r.ok) return;
      const body = (await r.json()) as Partial<TryOptions>;
      const list = body.phone?.countries;
      const countries = Array.isArray(list) && list.length > 0 && list.every((c) => typeof c === "string") ? list : null;
      const c = body.callIn;
      const callIn = c && typeof c.number === "string" && /^\+[1-9]\d{6,14}$/.test(c.number) && typeof c.display === "string" && c.display.trim() ? c : null;
      if (!gone) setOptions({ countries, callIn, known: true });
    }).catch(() => { /* no phone choice */ });
    return () => { gone = true; };
    // fetchImpl is a test seam: it never changes during a page's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return options;
}

export function TryCardPage({ fetchImpl = defaultFetch }: { fetchImpl?: typeof fetch }) {
  useDocumentTitle("Try it · Covered");
  const { countries, callIn, known } = usePhoneOptions(fetchImpl);
  const [mode, setMode] = useState<"text" | "call_in" | "phone">("text");
  const [code, setCode] = useState("");
  const [number, setNumber] = useState("");
  const [country, setCountry] = useState("");
  const [consent, setConsent] = useState(false);
  const [starting, setStarting] = useState(false);
  const [notice, setNotice] = useState<{ text: string; recorded: boolean } | null>(null);
  const busy = useRef(false);
  const ids = { code: useId(), number: useId(), country: useId(), consent: useId(), notice: useId() };
  const phone = mode === "phone" && countries !== null;
  const callingIn = mode === "call_in" && callIn !== null;
  // "Call Covered" is laid out before the answer comes (phone mode on always has a number to call), so the server-marked
  // first paint and the answer show the same choices; "Call my phone" comes only with a country it may call.
  const choices: [typeof mode, string][] = [
    ["text", CHOICE_TYPE],
    ...(callIn || !known ? [["call_in", CHOICE_CALL_IN] as [typeof mode, string]] : []),
    ...(countries ? [["phone", CHOICE_PHONE] as [typeof mode, string]] : []),
  ];
  const chosenCountry = countries?.includes(country) ? country : (countries?.[0] ?? "");

  async function onStart() {
    if (busy.current) return;
    if (phone && !consent) { setNotice({ text: REFUSAL_COPY.consent, recorded: false }); return; }
    busy.current = true;
    setStarting(true);
    setNotice(null);
    const result = await startRun(fetchImpl, phone ? { accessCode: code, number, country: chosenCountry, consent } : undefined);
    if (result.kind === "refused") setNotice({ text: result.message, recorded: true });
    else if (result.kind === "error") setNotice({ text: NETWORK_ERROR, recorded: false });
    if (result.kind !== "started") { busy.current = false; setStarting(false); }
  }

  return (
    <PageFrame>
      <div className="page-narrow">
        <section className={s.card}>
          <h1>{CARD_TITLE}</h1>
          <p className={s.lead}>{callingIn ? CALL_IN_LEAD : CARD_LEAD}</p>
          {/* Always rendered: hidden until /api/try/options answers, but shown on the first paint when the server marked
              <html data-try-phone> (tryit.module.css), so the answer never pushes the page down. */}
          <fieldset className={s.choices} hidden={!countries && !callIn}>
            <legend className={s.legend}>{CHOICE_LEGEND}</legend>
            {choices.map(([value, label]) => (
              <label key={value} className={s.choice}>
                <input type="radio" name="try-mode" value={value} checked={mode === value} onChange={() => { setMode(value); setNotice(null); }} />
                {label}
              </label>
            ))}
          </fieldset>
          {callingIn ? (
            <div className={s.callIn}>
              <p className={s.callNumber}>Call <a href={`tel:${callIn!.number}`} className={s.callLink}>{callIn!.display}</a> from your phone</p>
              <ol className={s.callSteps} aria-label={CALL_IN_STEPS_LABEL}>
                {CALL_IN_STEPS.map((step) => <li key={step}>{step}</li>)}
              </ol>
              <ReceiptCode fetchImpl={fetchImpl} />
            </div>
          ) : null}
          {phone ? (
            <div className={s.form}>
              <div className={s.field}>
                <label htmlFor={ids.code} className={s.fieldLabel}>Access code</label>
                <input id={ids.code} type="password" autoComplete="off" className={s.input} value={code} onChange={(e) => setCode(e.target.value)}
                  aria-describedby={notice ? ids.notice : undefined} />
              </div>
              <div className={s.field}>
                <label htmlFor={ids.number} className={s.fieldLabel}>Your phone number</label>
                <input id={ids.number} type="tel" autoComplete="tel" className={s.input} value={number} onChange={(e) => setNumber(e.target.value)}
                  aria-describedby={notice ? ids.notice : undefined} />
              </div>
              <div className={s.field}>
                <label htmlFor={ids.country} className={s.fieldLabel}>Country</label>
                <select id={ids.country} className={s.input} value={chosenCountry} onChange={(e) => setCountry(e.target.value)}>
                  {countries!.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <label htmlFor={ids.consent} className={s.consent}>
                <input id={ids.consent} type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)}
                  aria-describedby={notice ? ids.notice : undefined} />
                {PHONE_CONSENT}
              </label>
            </div>
          ) : null}
          {/* Call-in starts from the judge's own phone: there is nothing to start on this page. */}
          {callingIn ? null : <PillButton className={s.start} onClick={onStart} disabled={starting}>{starting ? "Starting…" : "Start"}</PillButton>}
          <p className={s.fine}>{callingIn ? CALL_IN_FINE_PRINT : phone ? PHONE_FINE_PRINT : CARD_FINE_PRINT}</p>
          <div role="status" aria-live="polite">
            {notice ? (
              <div className={s.notice}>
                <p id={ids.notice}>{notice.text}</p>
                {notice.recorded ? <PillLink href={paths.replay(DEMO_RUN_ID)} variant="secondary">Watch the simulated run</PillLink> : null}
              </div>
            ) : null}
          </div>
        </section>
      </div>
    </PageFrame>
  );
}
