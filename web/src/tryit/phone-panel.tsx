import type { TryRunStatus } from "@shared/api";
import type { BoardState, Lane } from "@shared/board-reducer";
import { paths } from "@shared/routes";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { cx } from "../lib/format";
import { Glyph } from "../ui/glyph";
import { PillButton, PillLink } from "../ui/pill";
import { UntrustedText } from "../ui/untrusted-text";
import { coachLine, quickReplies } from "./coach";
import s from "./tryit.module.css";
import { charCount, MAX_CHARS, type ChatLine, type SayRefusalReason } from "./use-run";
import { CARD_TITLE, NETWORK_ERROR } from "./words";

export type PhoneState = "waiting" | "ringing" | "missed" | "talking" | "ended" | "dropped";

/**
 * Minh's phone, read only from Minh's lane on the Board (the same BoardState the Board draws, so the two cannot disagree):
 * no lane yet: waiting; `failed`: dropped; a voicemail (a machine verdict, a message left or none): missed, since the
 * person never answered; ended after it was answered: ended; ended unanswered (no answer, no response): missed; answered,
 * here or on the Board, and still up: talking; otherwise ringing. `answered` is this tab's Answer having gone through, a
 * moment before the stream says so.
 */
export function phoneState(board: BoardState | null, minhAttemptId: string | null, answered: boolean): PhoneState {
  const lane = board?.lanes.find((l) => l.attemptId === minhAttemptId);
  if (!lane) return "waiting";
  if (lane.state === "failed") return "dropped";
  if (lane.noMessage || lane.state === "machine" || lane.state === "voicemail") return "missed";
  if (lane.endedAt) return lane.answeredAt ? "ended" : lane.state === "no_answer" || lane.state === "no_response" ? "missed" : "ended";
  return lane.answeredAt || answered ? "talking" : "ringing";
}

const REFUSAL: Record<Exclude<SayRefusalReason, "empty">, string> = {
  too_long: `Keep it under ${MAX_CHARS} characters.`,
  too_many: "That's the last message for this run.",
  spend_cap: "This run has reached its limit.",
  rate_limited: "Too many requests. Wait a moment and try again.",
  key_required: "Only the person who started this run can speak in it.",
  not_open: "The call has ended.",
  ended: "The call has ended.",
  network: NETWORK_ERROR,
};

const NBSP = " ";
const plural = (n: number, one: string, many: string) => `${n}${NBSP}${n === 1 ? one : many}`;

export interface RunActions {
  answer(): Promise<boolean>;
  say(text: string): Promise<SayRefusalReason | null>;
  hangUp(): Promise<void>;
  canSpeak: boolean;
  status: TryRunStatus | null;
}

/** The time-limit sentence takes its minutes from the server's setting; without one it names no number. */
export function timeLimitLine(status: TryRunStatus): string {
  return status.maxMinutes > 0 ? `This run has ended: runs last up to ${plural(status.maxMinutes, "minute", "minutes")}.` : "This run has ended: it reached its time limit.";
}

export function PhonePanel({ runId, board, minh, run, lines, now, isPageHeading }: {
  runId: string; board: BoardState | null; minh: Lane | null; run: RunActions; lines: ChatLine[]; now: Date;
  /** Below 1024 px with the phone's tab open, the Board (and its h1) is hidden: the phone's heading is then the page's h1. */
  isPageHeading: boolean;
}) {
  const headingId = useId();
  const [answered, setAnswered] = useState(false);
  const [answering, setAnswering] = useState(false);
  const phase = phoneState(board, minh?.attemptId ?? null, answered);
  const Heading = isPageHeading ? "h1" : "h2";
  const receipt = <PillLink href={paths.receipt(runId)} variant="secondary">See your receipt</PillLink>;
  const status = run.status;

  async function onAnswer() {
    if (answering) return;
    setAnswering(true);
    if (await run.answer()) setAnswered(true);
    setAnswering(false);
  }

  let body;
  if (status?.endReason === "time_limit" || status?.endReason === "spend_cap") {
    body = (
      <div className={s.phoneState}>
        <p className={s.phoneLine}>{status.endReason === "time_limit" ? timeLimitLine(status) : REFUSAL.spend_cap}</p>
        {receipt}
      </div>
    );
  } else if (status?.endReason === "dropped" && phase !== "missed") {
    // The server restarted mid-run (live.ts dropRunsFromBeforeStart): the run ends "dropped" and its calls are hung up,
    // so Minh's lane only says it ended. The run's own reason says what happened to the call (spec §3.6).
    body = (
      <div className={s.phoneState}>
        <p className={s.phoneLine}>The call dropped.</p>
        {receipt}
      </div>
    );
  } else if (phase === "waiting") {
    body = <div className={s.phoneState}><p className={s.phoneLine}>Waiting for Covered to call…</p></div>;
  } else if (phase === "ringing") {
    const left = minh ? Math.ceil((Date.parse(minh.ringTimeoutAt) - now.getTime()) / 1000) : 0;
    body = (
      <div className={cx(s.phoneState, s.ringing)}>
        <span className={s.ringGlyph} data-state="ringing"><Glyph name="ring" size={28} /></span>
        <p className={s.phoneLine}>Covered is calling</p>
        {left > 0 ? <p className={s.ringLeft}>{plural(left, "second", "seconds")} left to answer</p> : null}
        {run.canSpeak ? (
          <button type="button" className={s.answer} onClick={onAnswer} disabled={answering}>
            <Glyph name="phone" size={20} />Answer
          </button>
        ) : null}
      </div>
    );
  } else if (phase === "talking") {
    body = run.canSpeak ? <Talking board={board!} minh={minh} run={run} focusOnMount={answered} /> : null;
  } else if (phase === "missed") {
    body = (
      <div className={s.phoneState}>
        <p className={s.phoneLine}>Missed call. Covered moved on to the next people.</p>
        {status?.endedAt ? receipt : null}
      </div>
    );
  } else {
    body = (
      <div className={s.phoneState}>
        <p className={s.phoneLine}>{phase === "dropped" ? "The call dropped." : "Call ended."}</p>
        {receipt}
      </div>
    );
  }

  return (
    <section className={s.phone} aria-labelledby={headingId}>
      <div className={s.phoneTop}>
        <Heading id={headingId} className={s.phoneHeading}>Your phone</Heading>
        {/* Minh's name from the lane; neutral words while the Board loads. A watcher is not Minh (R19), and is told nothing
            about the call until Minh's lane exists: before that, nobody may have been dialed (R27). */}
        {run.canSpeak ? (
          <p className={s.phoneWho}>{minh ? <>You're <UntrustedText text={minh.firstName} max={40} />, a caregiver.</> : "You're a caregiver."}</p>
        ) : minh ? (
          <p className={s.phoneWho}><UntrustedText text={minh.firstName} max={40} /> is the caregiver on this call.</p>
        ) : null}
      </div>
      {!run.canSpeak ? (
        <div className={s.watchOnly}>
          <p>This run is someone else's. Start your own.</p>
          <PillLink href={paths.try()} variant="secondary">{CARD_TITLE}</PillLink>
        </div>
      ) : null}
      {lines.length > 0 && phase !== "ringing" ? <Chat lines={lines} person={run.canSpeak ? null : (minh?.firstName ?? "Minh")} /> : null}
      {body}
    </section>
  );
}

/** `person`: the name on the starter's lines for a watcher (R19: "Minh", the role); null for the starter, who is "You". */
export function Chat({ lines, person }: { lines: ChatLine[]; person: string | null }) {
  const log = useRef<HTMLDivElement>(null);
  // The newest line in view inside the chat only: the page itself never moves under the reader.
  useEffect(() => { const el = log.current; if (el) el.scrollTop = el.scrollHeight; }, [lines.length]);
  return (
    <div ref={log} className={s.chat} role="log" aria-label="Your call with Covered">
      {lines.map((l) => (
        <div key={`${l.at}|${l.speaker}|${l.text}`} className={s.bubbleRow} data-side={l.speaker}>
          <span className={s.bubbleWho}>{l.speaker === "agent" ? "Covered" : person === null ? "You" : <UntrustedText text={person} max={40} />}</span>
          <p className={s.bubble} data-speaker={l.speaker}>
            <UntrustedText text={l.text} max={600} voice={l.speaker === "agent" ? "product" : "human"} glue />
          </p>
        </div>
      ))}
    </div>
  );
}

function Talking({ board, minh, run, focusOnMount }: { board: BoardState; minh: Lane | null; run: RunActions; focusOnMount: boolean }) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [hangingUp, setHangingUp] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const counterId = useId();
  const inputId = useId();
  const coach = coachLine(board, minh);
  const count = charCount(text);
  const over = count > MAX_CHARS;

  // Answered here: the reply box takes focus as the call connects, so a keyboard user can type at once. A page opened
  // mid-call keeps the page's own focus.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (focusOnMount) input.current?.focus(); }, []);

  async function send(words: string, fromBox: boolean) {
    if (sending || !words.trim()) return;
    // Past the last message or over the length: said at once, and nothing is sent (spec §4.1).
    if (run.status?.messagesLeft === 0) { setRefusal(REFUSAL.too_many); return; }
    if (charCount(words) > MAX_CHARS) { setRefusal(REFUSAL.too_long); return; }
    setSending(true);
    const r = await run.say(words);
    setSending(false);
    if (r === null) {
      setRefusal(null);
      if (fromBox) setText("");
    } else if (r !== "empty") setRefusal(REFUSAL[r]);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void send(text, true);
  }

  return (
    <div className={s.talking}>
      {coach ? <p className={s.coach}><Glyph name="dot" size={12} />{coach}</p> : null}
      <div className={s.quick} role="group" aria-label="Quick replies">
        {quickReplies(board).map((q) => (
          <button key={q} type="button" className={s.quickReply} onClick={() => void send(q, false)} disabled={sending}>{q}</button>
        ))}
      </div>
      <form className={s.reply} onSubmit={onSubmit}>
        <label htmlFor={inputId} className={s.replyLabel}>Your reply</label>
        <div className={s.replyRow}>
          <input id={inputId} ref={input} type="text" className={s.replyInput} value={text} autoComplete="off" spellCheck
            aria-describedby={counterId} aria-invalid={over || undefined}
            onChange={(e) => { setText(e.target.value); if (refusal) setRefusal(null); }} />
          <button type="submit" className={s.send} disabled={sending || count === 0}>Send</button>
        </div>
        <p id={counterId} className={s.counter} data-over={over ? "" : undefined}>
          {`${count} of ${MAX_CHARS}${NBSP}characters`}
          {run.status ? ` · ${plural(run.status.messagesLeft, "message", "messages")} left` : ""}
        </p>
        <p className={s.refusal} role="status" aria-live="polite">{refusal}</p>
      </form>
      <PillButton variant="secondary" glyph="hangup" className={s.hangUp} disabled={hangingUp}
        onClick={async () => { setHangingUp(true); await run.hangUp(); setHangingUp(false); }}>
        Hang up
      </PillButton>
    </div>
  );
}
