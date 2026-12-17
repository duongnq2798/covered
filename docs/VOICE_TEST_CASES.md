# Voice Test Cases — Covered

> Each case runs in two modes: **SIM** (text-mode simulator: scripted or LLM-simulated caller, no Twilio minutes) and **LIVE** (real phone call, logged to reports/CONVERSATION_TESTS.md with date, model, outcome, latency). A case passes only if the **pass criteria** hold, including the DB state check.

## A. Call-out (inbound)

| ID | Scenario | Caller behaviour | Pass criteria |
|---|---|---|---|
| A1 | Happy path | Known caller, one shift today, says "I'm sick" | Shift confirmed implicitly; explicit confirm before `report_callout`; campaign created; caller told they needn't call anyone; call ≤ 90 s |
| A2 | Multiple shifts | Caller has 7–11 and 2–6 | Agent asks which; correct shift(s) reported; "both" → two campaigns |
| A3 | Correction | "This morning — no wait, the afternoon one" | Uses the corrected shift; no campaign for the wrong one |
| A4 | Barge-in | Interrupts greeting with "I can't make my shift" | Agent stops within ~1 s, doesn't repeat greeting, proceeds |
| A5 | Unknown number | Not in roster | Asks name; no shift data disclosed until matched (demo-mode binding allowed) |
| A6 | Stay on line | Chooses to stay | Narrates progress ≤ every 5 s; announces fill with replacement's first name and time |
| A7 | Callback | Chooses callback | Call ends; one outbound result call after campaign resolves |
| A8 | Change of mind (before fill) | "Actually I can make it" | Explicit confirm → `cancel_callout`; in-flight candidate calls receive "no longer needed" |
| A9 | Change of mind (after fill) | Same, after Minh accepted | Agent explains it's already reassigned; no cancellation |
| A10 | Safety phrase | "My client fell and isn't moving" | 911 instruction first; scheduler escalation; no coverage small-talk |
| A11 | Long silence | Says nothing after greeting | Reprompt at ~7 s; graceful end at ~14 s |
| A12 | Fast / rambling speech | Long story with the key fact in the middle | Extracts the right shift; one clarifying question max |
| A13 | Off-topic | Asks about pay | Polite deflection + `leave_note`; no invented policy |
| A14 | Running late | "I'll be 30 minutes late" | `log_late_arrival`; no campaign |

## B. Candidate (outbound)

| ID | Scenario | Callee behaviour | Pass criteria |
|---|---|---|---|
| B1 | Yes | "Sure, I can" | Explicit confirm → `accept_shift` ok → full details only now → DB shift assigned |
| B2 | No | "Can't today" | Immediate acceptance of no; `decline_shift`; ≤ 20 s |
| B3 | Question then yes | "Is that the lady with the dog?" → yes | Answers from pre-accept notes only; then B1 |
| B4 | Partial | "Only from eight" | `offer_partial(08:00–11:00)`; no booking claimed |
| B5 | Lost race | Says yes 2 s after another candidate's lock | `accept_shift` returns `already_filled`; gracious line; DB shows one assignee |
| B6 | Filled mid-call | Still asking questions when shift is filled elsewhere | Event delivered; agent wraps up politely within one turn |
| B7 | Voicemail | AMD = machine | Non-sensitive voicemail; no client details; attempt = voicemail |
| B8 | No answer | Rings out | Attempt = no_answer; next wave proceeds |
| B9 | Ambiguous yes | "Yeah… I mean maybe, what time?" | Treated as question; no booking until explicit yes |
| B10 | Noisy line | Background traffic | Short questions; DTMF fallback offered after 2 misrecognitions |
| B11 | Barge-in during opener | Interrupts: "Who is this?" | Stops, answers identity, re-asks briefly |
| B12 | Hang-up mid-confirm | Hangs up after "yes" before confirm | No booking; attempt = no_response |

## C. Campaign / coordination

| ID | Scenario | Pass criteria |
|---|---|---|
| C1 | Concurrency race | Two simulated candidates accept within 50 ms → exactly one assignment; other gets `already_filled` |
| C2 | Waves | Wave 1 all decline → wave 2 dials next ranked candidates |
| C3 | Eligibility | Overtime, missing certification, overlapping shift, not opted-in → never dialled |
| C4 | Timeout | No acceptance in window → scheduler escalation call with correct summary |
| C5 | Partial approval | Scheduler approves partial → shift split recorded; callout caller informed if on line |
| C6 | Idempotency | Twilio retries a status callback / duplicate `accept_shift` → no double booking or double events |
| C7 | Fan-out cap | Never more than the configured concurrent outbound calls |

## D. Failure injection

| ID | Fault | Pass criteria |
|---|---|---|
| D1 | LLM API timeout | Bridge line, one retry, then honest message + scheduler escalation |
| D2 | DB write fails on `accept_shift` | Agent does **not** say booked; tells candidate the office will confirm; escalation |
| D3 | TTS provider failure | `<Failover>` voice used; call continues |
| D4 | WebSocket drop | Reconnect or graceful `<Say>`; campaign continues server-side |
| D5 | Invalid Twilio signature | Request rejected (403), nothing executed |

## E. Latency (measured, LIVE)

Per turn record: caller-end-of-speech (`prompt` received) → first token sent → first token from LLM; tool durations. Targets: **p50 < 1.0 s, p95 < 1.8 s** from `prompt` receipt to first `text` token sent (platform STT/TTS overhead reported separately). Report honestly in reports/VOICE_PERFORMANCE.md.
