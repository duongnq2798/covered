# Covered — Build Roadmap (Plans 1–4)

Spec: `docs/superpowers/specs/2026-12-09-covered-design.md`. Each plan ships working, testable software on its own. Plans 2–4 are written in full (writing-plans format) only when the previous plan is done, so they argue from code that exists rather than from guesses.

Dates are targets in Vietnam time. Deadline: **Mon 26 Jan 2027, 08:00** (Jan 25, 5 PM PT). Code freeze for the live demo: **Fri 23 Jan**.

| Plan | Outcome | Target finish | Depends on |
|---|---|---|---|
| 1. Foundation & first real call | Caller reports a call-out by phone; Claude via ConversationRelay; barge-in, silence, latency metrics, simulator | Fri 19 Dec | Twilio account upgraded + number (user) |
| 2. Coordination & outbound fan-out | Covered phones replacement caregivers in parallel, books the first "yes", narrates progress live to the original caller, calls back, escalates to the scheduler | Fri 2 Jan | Plan 1 |
| 3. Web, judges & deploy | Board + "Try it" softphone pages, per-judge sandboxes, Fly.io deploy, security hardening | Fri 16 Jan | Plan 2 |
| 4. Proof & submission | Full voice test run, measured performance report, README/architecture docs, 3-minute video, Devpost entry | Fri 23 Jan (submit by Sun 25 Jan) | Plan 3 |

## Plan 1 — Foundation & first real call

Written: `2026-12-09-covered-plan-1-foundation.md` (13 tasks).

## Plan 2 — Coordination & outbound fan-out

Goal: after `report_callout`, Covered fills the shift on its own and keeps everyone informed.

Planned tasks:
1. **Ranking** (`src/domain/ranking.ts`): exclusions (overtime over 40 h, skill gaps, time conflicts, opt-out), then the scoring in the spec (continuity +3, distance −0.1/min, reliability ×2, language +1), with reasons kept for the Board. Pure functions, table-driven tests.
2. **Booking** (`src/domain/booking.ts`): compare-and-set `UPDATE shifts … WHERE status='open'`, partial offers, the "someone just took it" path. Concurrency test: two simultaneous accepts, exactly one wins.
3. **Campaign state machine** (`src/coordination/campaign.ts`): CREATED → RANKING → DIALING → FILLED | ESCALATED | HANDED_OFF | CANCELLED | UNFILLED; waves of 3, at most 2 waves and 6 attempts, 25 s ring, escalate after 8 min. Driven by an injected clock and a fake dialer in tests.
4. **Event bus** (`src/coordination/events.ts`): typed events from the spec (`attempt.ringing`, `attempt.no_answer`, `attempt.voicemail`, `attempt.declined`, `offer.partial`, `shift.filled`, `campaign.escalated`, `campaign.cancelled`), persisted to `events` and fanned out to subscribers.
5. **Outbound dialer** (`src/telephony/dialer.ts`, `callbacks.ts`): `calls.create` with async AMD and status callbacks; voicemail script; `client:` identities for browser candidates; per-campaign concurrency caps. Spending gate: no real outbound call runs without the user's approval of the test budget.
6. **Candidate conversation** (`src/llm/prompts/candidate.ts`, `src/tools/candidate.ts`): offer → details after acceptance → `accept_shift` / `decline_shift` / `offer_partial`; returning-voicemail acceptance via `list_open_shifts_for_me`.
7. **Live narration** into the original caller's session: operator `role: "system"` updates from events (stay-on-the-line mode), the call-back when `followup_preference = callback`, and the scheduler escalation call.
8. **Simulator upgrade**: run a whole campaign in text mode with scripted candidate personas (yes / no / partial / voicemail / no answer), so test groups C and D run without phone minutes.
9. **Model split decision**: benchmark candidate-call quality on a cheaper model; the user decides.

Exit criteria: VOICE_TEST_CASES groups B and C pass in SIM mode; one real campaign completed end to end with the user's phones, results written to `reports/CONVERSATION_TESTS.md`.

## Plan 3 — Web, judges & deploy

Goal: a judge with only a browser can watch and take part in a live coverage run.

Planned tasks:
1. **SSE API** (`src/web/sse.ts`, `api.ts`): per-sandbox event stream, campaign and call-log reads, rate limits.
2. **Voice JS SDK tokens** (`src/web/voiceToken.ts`): access tokens for `client:` softphones, TwiML App, per-sandbox identities.
3. **Web app** (`web/`, Vite + React): Board (live shift and attempt timeline), "Try it" (play Lan, or a candidate, from the browser), Call log with transcripts and tool calls. Premium-product-UI standard; accessibility and performance budgets.
4. **Judge sandboxes**: create, seed and expire per-judge sandboxes; phone binding for judges who call the real number; abuse caps.
5. **Security pass**: signature checks on every route, secret handling, PII masking in logs, sandbox isolation tests, rate limits, cost guardrails (per-call caps, daily spend ceiling).
6. **Deploy**: Dockerfile, `fly.toml` (iad, always-on, volume for SQLite), health checks, Twilio webhooks pointed at the Fly URL. Deploying requires the user's approval of hosting costs.
7. **Ops**: log retention, latency dashboard, a smoke-test script that runs after each deploy.

Exit criteria: a fresh browser can run the full scenario on the deployed URL; deployment verified by real calls (not assumed).

## Plan 4 — Proof & submission

Goal: evidence a judge can trust, and a submission that passes Stage One.

Planned tasks:
1. Full run of `docs/VOICE_TEST_CASES.md` in SIM and LIVE modes; record real results, failures included.
2. `reports/VOICE_PERFORMANCE.md` from measured calls (server timing plus Twilio Conversation Relay Insights).
3. Public-repo readiness: OSS license, README (what, why, how to test, architecture diagram), secrets scan, nothing unfinished exposed. Publishing the repo needs the user's approval.
4. 3-minute demo video: script, screen and phone capture, captions. The user records any voice that is theirs; uploading to YouTube needs the user's approval.
5. Devpost write-up from verified facts only; statistics checked against primary sources or removed. Submission only after the user's explicit approval.
6. Post-deadline freeze: keep the judged deployment unchanged until judging ends (16 Feb).

## Decisions waiting on the user

- Twilio account, upgrade and number purchase (blocked on phone verification; help requested on Twilio's Discord).
- Budget approval (estimate $100–150 total) before paid calls.
- LLM model choice after the Plan 1 benchmark.
- Execution method for Plan 1 (subagent-driven or native).
