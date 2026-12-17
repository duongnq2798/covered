import type { TryOptions } from "@shared/api";
import { DEMO_RUN_ID } from "@shared/recorded-run";
import { paths } from "@shared/routes";
import { useEffect, useId, useRef, useState } from "react";
import { useDocumentTitle } from "../lib/use-document-title";
import { PageFrame } from "../ui/page-frame";
import { PillButton, PillLink } from "../ui/pill";
import { startRun } from "./start-run";
import s from "./tryit.module.css";
import { CARD_FINE_PRINT, CARD_LEAD, CARD_TITLE, CHOICE_LEGEND, CHOICE_PHONE, CHOICE_TYPE, NETWORK_ERROR, PHONE_CONSENT, PHONE_FINE_PRINT, REFUSAL_COPY } from "./words";

const defaultFetch: typeof fetch = (...a) => globalThis.fetch(...a);

/** Phone mode is offered only once the server has said so; until then (and on any failure, or in the prerender) the card is the text card. */
function usePhoneCountries(fetchImpl: typeof fetch): string[] | null {
  const [countries, setCountries] = useState<string[] | null>(null);
  useEffect(() => {
    let gone = false;
    fetchImpl("/api/try/options").then(async (r) => {
      if (!r.ok) return;
      const body = (await r.json()) as Partial<TryOptions>;
      const list = body.phone?.countries;
      if (!gone && Array.isArray(list) && list.length > 0 && list.every((c) => typeof c === "string")) setCountries(list);
    }).catch(() => { /* no phone choice */ });
    return () => { gone = true; };
    // fetchImpl is a test seam: it never changes during a page's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return countries;
}

export function TryCardPage({ fetchImpl = defaultFetch }: { fetchImpl?: typeof fetch }) {
  useDocumentTitle("Try it · Covered");
  const countries = usePhoneCountries(fetchImpl);
  const [mode, setMode] = useState<"text" | "phone">("text");
  const [code, setCode] = useState("");
  const [number, setNumber] = useState("");
  const [country, setCountry] = useState("");
  const [consent, setConsent] = useState(false);
  const [starting, setStarting] = useState(false);
  const [notice, setNotice] = useState<{ text: string; recorded: boolean } | null>(null);
  const busy = useRef(false);
  const ids = { code: useId(), number: useId(), country: useId(), consent: useId(), notice: useId() };
  const phone = mode === "phone" && countries !== null;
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
          <p className={s.lead}>{CARD_LEAD}</p>
          {/* Always rendered: hidden until /api/try/options answers, but shown on the first paint when the server marked
              <html data-try-phone> (tryit.module.css), so the answer never pushes the page down. */}
          <fieldset className={s.choices} hidden={!countries}>
            <legend className={s.legend}>{CHOICE_LEGEND}</legend>
            {([["text", CHOICE_TYPE], ["phone", CHOICE_PHONE]] as const).map(([value, label]) => (
              <label key={value} className={s.choice}>
                <input type="radio" name="try-mode" value={value} checked={mode === value} onChange={() => { setMode(value); setNotice(null); }} />
                {label}
              </label>
            ))}
          </fieldset>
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
          <PillButton className={s.start} onClick={onStart} disabled={starting}>{starting ? "Starting…" : "Start"}</PillButton>
          <p className={s.fine}>{phone ? PHONE_FINE_PRINT : CARD_FINE_PRINT}</p>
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
