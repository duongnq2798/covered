# Covered — System Design Spec

> Status: **superseded by 2026-12-09-covered-design-v2.md** where they differ (2026-12-09). Concept approved by user 2026-12-09 (research/FINAL_CONCEPT.md).
> Companion docs: docs/AGENT_PERSONA.md · docs/CONVERSATION_DESIGN.md · docs/VOICE_TEST_CASES.md · docs/TWILIO_ARCHITECTURE.md.

## 1. Goal, scope, success criteria

**Goal**: A real, phone-first agent that turns one caregiver call-out into a covered shift through concurrent outbound voice negotiations, demonstrable end-to-end in a < 3-minute video and testable by judges free of charge.

**In scope (v1)**
- Inbound `callout` calls (known + demo-bound callers), including a caregiver **returning a voicemail to accept an open shift** (the voicemail and "call back later" lines promise this), outbound `candidate` calls (parallel waves), outbound `scheduler` escalation call, outbound `callout-result` callback.
- Deterministic eligibility + ranking; atomic booking; partial offers; voicemail detection.
- Live Board, Try-it page (browser softphones + "call me" trigger), Call log with transcripts and latency.
- Text-mode simulator for development and automated conversation tests.

**Out of scope (v1)** — SMS; real agency integrations (HHAeXchange etc.); payroll/overtime approval; live warm transfer (stretch); recording audio (transcripts only); auth for agency staff beyond a demo admin token.

**Stretch (only after v1 passes LIVE tests)** — Spanish/Vietnamese caregivers via language switch; warm transfer to scheduler.

**Success criteria**
1. LIVE: A1 + B1/B2/B5 + C1 + C4 pass on real calls (docs/VOICE_TEST_CASES.md).
2. Time from `report_callout` to a booked replacement in the scripted demo: < 60 s.
3. Measured `prompt`→first-token p50 < 1.0 s, p95 < 1.8 s (or honest report of actuals).
4. Zero double-bookings under the concurrency test.
5. Judges can complete a scenario from the Try-it page with no login and no phone bill.

## 2. Architecture & code layout

Single TypeScript service (Node 22) serving HTTP, WebSockets, SSE and the built web app.

```
covered/
├─ src/
│  ├─ server.ts                 # Fastify bootstrap, routes, plugins
│  ├─ config.ts                 # env parsing (zod), feature flags
│  ├─ telephony/
│  │  ├─ twiml.ts               # /twiml/inbound, /twiml/outbound/:attemptId, /relay/ended
│  │  ├─ callbacks.ts           # status + AMD callbacks (idempotent)
│  │  ├─ dialer.ts              # calls.create wrapper, caps, geo/number allowlist
│  │  └─ signature.ts           # X-Twilio-Signature (HTTP + WS upgrade)
│  ├─ relay/
│  │  ├─ socket.ts              # ConversationRelay WS protocol (setup/prompt/interrupt/dtmf/error)
│  │  ├─ session.ts             # RelaySession: turn loop, silence timer, proactive turns
│  │  └─ voices.ts              # per-role/language voice + TwiML attribute profiles
│  ├─ llm/
│  │  ├─ adapter.ts             # LlmAdapter interface (provider-agnostic)
│  │  ├─ anthropic.ts           # Claude implementation (streaming, caching, tools)
│  │  └─ prompts/               # system prompts per role (stable, cache-friendly)
│  ├─ tools/
│  │  ├─ registry.ts            # zod schemas → tool defs, authorization by role, timeouts, audit
│  │  ├─ callout.ts candidate.ts scheduler.ts
│  ├─ coordination/
│  │  ├─ campaign.ts            # CoverageCampaign state machine
│  │  └─ events.ts              # typed in-process event bus
│  ├─ domain/
│  │  ├─ ranking.ts             # eligibility + scoring (pure functions)
│  │  ├─ booking.ts             # atomic accept (compare-and-set)
│  │  └─ repo.ts                # SQLite access (better-sqlite3)
│  ├─ web/
│  │  ├─ sse.ts                 # /api/stream/:sandboxId
│  │  ├─ api.ts                 # REST for Board / Try-it / Call log
│  │  └─ voiceToken.ts          # Voice JS SDK access tokens (demo identities)
│  ├─ sim/                      # text-mode simulator (CLI + test harness)
│  └─ observability/            # pino logger (PII masking), turn metrics
├─ web/                         # Vite + React + TS app (Board, Try-it, Call log)
├─ db/schema.sql  db/seed.ts    # synthetic agency
├─ test/                        # vitest unit/integration; sim conversation suites
└─ fly.toml  Dockerfile  .env.example
```

Layer rule: `telephony` and `relay` know nothing about the domain; `tools` are the only bridge from LLM to `domain`/`coordination`; `llm` knows nothing about Twilio.

## 3. Runtime flows

### 3.1 Inbound call-out
1. Twilio → `POST /twiml/inbound` (signature checked). Resolve caller (`From`) → caregiver (or demo binding). Create `call` row (role `callout`). Return TwiML `<Connect action="/relay/ended?callId=…"><ConversationRelay url="wss://…/relay" welcomeGreeting="…" …><Parameter name="callId" value="…"/></ConversationRelay></Connect>`.
2. WS `setup` → `RelaySession(role=callout, callId)`; preload context (caller profile, shifts next 24 h) into the first user-side context block.
3. Turn loop: `prompt(last=true)` → LLM stream → `text` tokens → tool calls executed via registry → continue.
4. `report_callout` (after explicit confirm) → creates `campaign` → `CoverageCampaign.start()` (async; doesn't block the turn) → tool returns `{ok, campaign_id, first_wave:[first names]}`.

### 3.2 Campaign
`start()` ranks candidates → wave 1 (default 3 concurrent) via `dialer.call(candidate, attemptId)` with `machineDetection="Enable"`, `asyncAmd=true`, status callback. Each answered human leg connects to `/twiml/outbound/:attemptId` → ConversationRelay `role=candidate`.
Events flow to: subscribed RelaySessions (§ CONVERSATION_DESIGN 4), SSE Board, audit log.

### 3.3 Accept
`accept_shift` → `booking.accept(campaignId, caregiverId, idempotencyKey)` → single SQL transaction:
```sql
UPDATE shifts SET assignee_id=?, status='covered', covered_at=?
 WHERE id=? AND status='open';           -- changes()==1 → won
```
Won → campaign `FILLED`, emit `shift.filled` → other candidate sessions get the lost-race update; pending dials for this campaign cancelled (`calls(sid).update({status:'canceled'|'completed'})` for ringing legs, polite wrap-up for connected legs).

### 3.4 Escalation
Timer (default 8 min) or all attempts terminal without a fill → `ESCALATED` → dial on-call scheduler (role `scheduler`) with campaign summary preloaded.

### 3.5 Callback
`callout` caller chose callback → on `FILLED`/`ESCALATED`, one outbound `callout-result` call (short session, informational).

## 4. Data model (SQLite; every table has `sandbox_id` for judge isolation)

| Table | Key columns |
|---|---|
| `sandboxes` | id, created_at, kind (`demo`/`judge`), expires_at |
| `caregivers` | id, first_name, phone_e164 or `client:<identity>`, skills (json), home_lat/lng, preferred_language, weekly_hours_scheduled, reliability (0–1), calls_opt_in (bool), active |
| `clients` | id, display_name ("Mrs. Alvarez"), street, full_address, required_skills (json), notes_pre_accept, notes_post_accept |
| `shifts` | id, client_id, start_at, end_at, assignee_id, status (`scheduled`/`open`/`covered`/`cancelled`), covered_at |
| `campaigns` | id, shift_id, callout_caregiver_id, reason_category, handover_note, status, created_at, filled_at, filled_by, wave |
| `attempts` | id, campaign_id, caregiver_id, call_sid, wave, rank, rank_reasons (json), status (`queued`/`ringing`/`in_progress`/`declined`/`accepted`/`lost_race`/`no_answer`/`voicemail`/`no_response`/`cancelled`/`failed`), decline_reason |
| `partial_offers` | id, campaign_id, caregiver_id, start_at, end_at, status |
| `calls` | id, sandbox_id, call_sid, role, direction, from/to (masked in logs), started_at, ended_at, end_reason |
| `turns` | id, call_id, idx, speaker, text, interrupted, t_prompt, t_first_token, t_first_text_sent, tool_ms (json) |
| `tool_calls` | id, call_id, name, input (json), result (json), ok, duration_ms, idempotency_key |
| `events` | id, sandbox_id, campaign_id, type, payload (json), at |
| `demo_bindings` | phone_e164, sandbox_id, caregiver_id, expires_at |

## 5. Tool contracts

All tools: zod input schema (`strict: true` for Claude), role-based authorization (a tool not in the role's list is never offered), per-tool timeout (default 3 s; dial-related 5 s), audit row in `tool_calls`, result shape:
```ts
type ToolResult = { ok: true; data: unknown; say?: string } | { ok: false; error: ErrorCode; say: string; retryable: boolean };
```
`say` is a speakable hint; the model must not contradict `ok:false`.

| Role | Tool | Input | Side effect | Confirm first? |
|---|---|---|---|---|
| callout | `report_callout` | shift_id, reason_category (`sick`/`family`/`transport`/`other`), handover_note? | Creates campaign, starts dialing | **Yes** |
| callout | `get_campaign_status` | — | none | no |
| callout | `cancel_callout` | campaign_id | Cancels campaign + in-flight dials | **Yes** |
| callout | `set_followup_preference` | `stay`/`callback` | none | no |
| callout | `log_late_arrival` | shift_id, eta_minutes | Event + note | no |
| callout | `leave_note` | text ≤ 300 | Note for scheduler | no |
| callout | `list_open_shifts_for_me` | — | none (only campaigns this caller was attempted for and still open) | no |
| callout | `accept_shift` | campaign_id (must be one the caller was attempted for) | Atomic booking (same CAS as candidate) | **Yes** |
| candidate | `get_client_notes` | level `pre_accept` | none | no |
| candidate | `accept_shift` | campaign_id | Atomic booking | **Yes** |
| candidate | `get_shift_details` | — (post-accept only) | none | no |
| candidate | `decline_shift` | reason? | Attempt terminal | no |
| candidate | `offer_partial` | start_time, end_time (within shift) | Partial offer | no |
| scheduler | `get_campaign_summary` | — | none | no |
| scheduler | `approve_partial` | offer_id | Assigns partial | **Yes** |
| scheduler | `assign_manually` | caregiver first name | Assigns (eligibility checked) | **Yes** |
| all | `escalate_to_scheduler` | reason (`safety`/`request`/`failure`) | Dials scheduler | no (safety) |
| all | `end_call` | outcome summary | Ends relay after current speech | no |

Session-scoped identifiers (shift ids, campaign id, caregiver id) are injected server-side; the model can reference only ids present in its context, and the registry re-validates ownership (a candidate can only accept *its own* attempt's campaign).

## 6. Eligibility & ranking (deterministic, unit-tested)

Exclude if: inactive · `calls_opt_in=false` · lacks a required skill · overlapping shift · `weekly_hours_scheduled + shift_hours > 40` · is the call-out caregiver.
Score (higher first): continuity with this client (+3) · distance (−0.1/min drive, haversine × 2 min/km proxy) · reliability (+2×) · language match with client (+1). `rank_reasons` stored as short human strings ("worked with Mrs. Alvarez 6×", "12 min away") and shown on the Board.

## 7. CoverageCampaign state machine

`CREATED → RANKING → DIALING(wave n) → FILLED | ESCALATED | HANDED_OFF | CANCELLED | UNFILLED`
- Wave size 3 (config), max waves 2, max total attempts 6, per-attempt ring timeout 25 s.
- Next wave when all current attempts are terminal and not filled.
- Escalate on: timer (8 min), waves exhausted, safety, or an unresolved partial offer.
- All transitions persisted + emitted as events; handlers idempotent (Twilio retries callbacks).

## 8. LLM adapter

```ts
interface LlmAdapter {
  streamTurn(req: {
    system: string;               // stable per role → cacheable
    tools: ToolDef[];             // stable order → cacheable
    messages: ConversationMessage[]; // provider-neutral history incl. tool results & operator updates
    signal: AbortSignal;          // barge-in cancellation
  }): AsyncIterable<LlmEvent>;    // text_delta | tool_call | done{usage, stop_reason} | error
}
```
Anthropic implementation (`@anthropic-ai/sdk`, streaming):
- Model and effort from config; default `claude-opus-5-5`, `output_config.effort: "low"` for live turns. Spike (plan step) benchmarks Opus 5.5 / Sonnet 5.5 / Haiku 5.5 → **user chooses**; per-role model allowed (e.g. cheaper model for candidate calls).
- Prompt caching: `tools → system` stable; `cache_control` breakpoint after system; volatile context (time, shift list) placed in messages.
- Operator updates (campaign events) sent as mid-conversation `{role:"system"}` messages (supported on Opus 5.5 / Sonnet 5.5 / Haiku 5.5); adapter maps a neutral `operator_update` message type so another provider could map it differently.
- `tool_choice: auto` (forced tool choice is rejected on these models); `strict: true` tools; validate parsed input with zod before executing.
- Check `stop_reason` (`refusal`, `max_tokens`) before acting; server-side `fallbacks` enabled where supported, documented to the user.
- Token deltas are forwarded to ConversationRelay immediately (no buffering), final token with `last:true`.
- Thinking blocks are passed back unchanged in history (append-only history; interruption truncation edits only our own visible text record, then the next request is built append-only from it — verified in spike against the preserved-thinking rules).

## 9. Relay session

- Handles `setup`, `prompt` (acts on `last:true`), `interrupt` (abort + truncate), `dtmf` (mapped to "pressed 1" text for the model), `error` (log + recover).
- Silence timer: starts when the last agent token is played (approximated by `tokens-played`/speaker events if enabled, else last `text` sent + estimated speech time); 7 s → reprompt; 14 s → role-specific exit.
- Proactive turns for operator updates per CONVERSATION_DESIGN §4; single-flight guard so only one LLM turn per session runs at a time.
- Per-call caps: max duration 6 min (`callout` 10 min when staying on line), max 40 turns.

## 10. Web app

- **Board** `/board/:sandboxId` — campaign timeline, ranked candidates with reasons, per-attempt state + live transcript, time-to-fill. SSE-driven.
- **Try it** `/try` — creates a judge sandbox (seeded copy), shows the demo number and "you are Lan" binding (enter your phone → 30-min binding, rate-limited), or "Call from browser" (Voice JS SDK) as Lan; candidate softphones (Minh, Rosa, Grace) on the same page answer outbound calls in-browser; optional "call my phone as a candidate".
- **Call log** `/calls/:sandboxId` — transcripts, tool calls, per-turn latency.
- Design system decided later in DESIGN.md (post first real call). No fabricated metrics.

## 11. Security

- Validate `X-Twilio-Signature` on every webhook and on the WS upgrade (reject 403); verify early behind ngrok and on Fly (proxy headers → reconstruct public URL).
- Secrets only in env (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_API_KEY/SECRET`, `TWILIO_TWIML_APP_SID`, `ANTHROPIC_API_KEY`, `ADMIN_TOKEN`); `.env` git-ignored; `.env.example` documented.
- Dialer allowlist: roster numbers in the sandbox, `client:` identities, or a judge number bound via Try-it (E.164 validation, geo-permissions US/CA/VN, ≤ 3 judge calls per number per hour, ≤ 20 sandboxes per IP per day).
- Caps: concurrent outbound calls per campaign and globally; per-call duration; Twilio usage triggers ($10/$20/$30) and Anthropic spend limit.
- Logs mask phone numbers (last 4); only synthetic personal data; transcripts of judge sandboxes auto-expire after 7 days.
- Rate-limit public APIs (`@fastify/rate-limit`).

## 12. Observability

pino JSON logs with `callSid`/`campaignId` correlation; `turns` table timings; `/api/metrics/latency` summary (p50/p95) feeding reports/VOICE_PERFORMANCE.md; Twilio Conversation Relay Insights as cross-check.

## 13. Testing

- **Unit (vitest)**: ranking, eligibility, booking CAS (incl. concurrent accept), campaign transitions, tool schema validation, signature validation.
- **Integration**: relay protocol against a fake ConversationRelay WebSocket client (scripted `setup/prompt/interrupt`), fake dialer.
- **Simulator suites**: VOICE_TEST_CASES A–D in SIM mode, LLM-simulated callers, assertions on DB state + spoken text rules (no markdown, no "booked" before tool success).
- **LIVE**: real calls per test plan; results in reports/CONVERSATION_TESTS.md.

## 14. Deployment & config

Fly.io app in `iad` (US-East, near Twilio/Anthropic), 1 always-on shared-cpu VM (512 MB), volume for SQLite, `min_machines_running=1`, health check. Dev: ngrok static domain. Config flags: `DEMO_MODE`, wave size, timers, model per role, voice profile.

## 15. Decisions for the user

1. **Approve this spec** (then an implementation plan is written).
2. Production LLM model(s) — chosen after the spike's latency numbers.
3. Budget/upgrade approval for Twilio + Anthropic (≈ $100–150).
