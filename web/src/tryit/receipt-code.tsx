import type { TryReceiptFound } from "@shared/api";
import { paths } from "@shared/routes";
import { type FormEvent, useId, useRef, useState } from "react";
import { navigate } from "../router";
import { PillButton } from "../ui/pill";
import s from "./tryit.module.css";
import { NETWORK_ERROR, RECEIPT_CODE_BUTTON, RECEIPT_CODE_HINT, RECEIPT_CODE_LABEL, RECEIPT_CODE_SHORT, RECEIPT_CODE_TRIES, RECEIPT_CODE_WRONG } from "./words";

/** After a call-in run: the six digits Covered read out open that run's receipt. */
export function ReceiptCode({ fetchImpl }: { fetchImpl: typeof fetch }) {
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const busy = useRef(false);
  const ids = { code: useId(), hint: useId(), problem: useId() };

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy.current) return;
    const digits = code.replace(/\D/g, "");
    if (digits.length !== 6) { setProblem(RECEIPT_CODE_SHORT); return; }
    busy.current = true;
    setProblem(null);
    try {
      const res = await fetchImpl("/api/try/receipt-code", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: digits }) });
      const runId = res.ok ? ((await res.json()) as Partial<TryReceiptFound>).runId : null;
      if (typeof runId === "string" && runId) { navigate(paths.receipt(runId)); return; }
      setProblem(res.status === 404 ? RECEIPT_CODE_WRONG : res.status === 429 ? RECEIPT_CODE_TRIES : NETWORK_ERROR);
    } catch {
      setProblem(NETWORK_ERROR);
    } finally {
      busy.current = false;
    }
  }

  return (
    <form className={s.receiptCode} onSubmit={onSubmit} noValidate>
      <div className={s.field}>
        <label htmlFor={ids.code} className={s.fieldLabel}>{RECEIPT_CODE_LABEL}</label>
        <p id={ids.hint} className={s.runNote}>{RECEIPT_CODE_HINT}</p>
        <input id={ids.code} inputMode="numeric" autoComplete="off" maxLength={11} className={s.input} value={code} onChange={(e) => setCode(e.target.value)}
          aria-describedby={problem ? `${ids.hint} ${ids.problem}` : ids.hint} aria-invalid={problem ? true : undefined} />
      </div>
      <PillButton type="submit" variant="secondary">{RECEIPT_CODE_BUTTON}</PillButton>
      <div role="status" aria-live="polite">{problem ? <p id={ids.problem}>{problem}</p> : null}</div>
    </form>
  );
}
