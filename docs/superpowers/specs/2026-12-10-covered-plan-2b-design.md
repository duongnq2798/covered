# Covered — Plan 2b design ("Real calls, plain words")

> Status: written 2026-12-10. The owner delegated every design decision in this document ("tự suy nghĩ thật kĩ lượng rồi tự chốt"); each one is recorded as a ruling in §9. Addendum to `2026-12-09-covered-design-v2.md` (spec v2). Where they differ, this document wins for Plan 2b; spec v2 still governs everything it does not touch.
> Evidence: the code audit of main at d156ad3 (summarised in §1), `research/UI_REFERENCES_2B.md` (15 sites read, 3 seen in a browser), the two Plan 2a handoffs in `docs/superpowers/notes/`.

---

## 0. Goal, audience, scope

**Goal.** Covered places and holds real phone calls end to end, and every screen speaks to the people who run a home-care agency, not to engineers.

**Two audiences, one order.** The owner's goal (2026-12-10) is real agency users after the contest, as well as the prize. So every surface reads first for **Dana, the scheduler** (non-technical, often on a phone at dawn) and **Lan, the caregiver who called in sick**. The engineering proof that Twilio judges want stays available behind a "Technical details" or "For engineers" disclosure, never in the default view.

**Two tracks** (approved: option A, 2026-12-10). They are two plans, executed one after the other in this session, like Plan 2a:

| Track | Plan file | Outcome |
|---|---|---|
| Engine | `docs/superpowers/plans/2026-12-10-covered-plan-2b-engine.md` | The live server dials, talks, books, calls people back and escalates, through real Twilio APIs; fully testable offline against a fake Twilio; one gated live run |
| Web | `docs/superpowers/plans/2026-12-10-covered-plan-2b-web.md` | Landing and Board rewritten in plain words with motion that explains; staff sign-in; real/simulated labels |

**Out of 2b (moved to Plan 3, recorded in §8):** several agencies on one server, agency onboarding and roster import, the AI-played caregivers on a second Twilio number, Try it, judge sandboxes, the morning report, rule intake by voice, Spanish, Postgres. Each is real work that needs Plan 2b's real calls to exist first.

---

## 1. Ground truth (audit of main at d156ad3)

Nothing in the repository has placed or received a real call. In detail:

- `src/main.ts` builds no campaign coordinator. In the live server `report_callout` creates a campaign row and **never dials** (`server.ts` gives the engine factory no `calloutDeps`). `/approve` answers 501.
- There is no `TwilioDialer`, no outbound TwiML route, no status or AMD callback route. The `twilio` package (6.4.0) is installed but used only for signature checks.
- Only the `callout` role has a prompt and an engine. There is no candidate prompt; the SIM stand-in (`src/sim/sim-lane.ts`) speaks fixed lines. `calls.role` allows only `callout | candidate | scheduler`.
- No staff accounts, sessions, rate limits, spend governor or Turnstile. `/api/campaigns/:id/events` (full transcripts) is open. Nothing is deployed, so nothing is exposed yet.
- One sandbox (`DEMO_SANDBOX_ID`) is hard-wired into routes; agency name, time zone and phone number are global config.
- Plan 1 Task 13 steps 2–5 (first real inbound call: strict tools, WebSocket signature variant, `end` truncation, interrupt, silence) are unverified.

**Two corrections to the Plan 2a engine handoff:**
1. "Put the attempt id in the TwiML custom parameters, which the Twilio signature covers" is wrong: the WebSocket upgrade signature covers only the URL. The trustworthy carrier is the **signed outbound-TwiML webhook** (its URL query and body are signed); see §2.3.
2. "approve() must await followUp against the 15 s timeout" is stale: the final 2a fix wave made effects detached. The real remaining risk is `start()` (residual R2), handled in §2.8.

---

## 2. Engine track

### 2.1 Live wiring
`src/main.ts` builds, in this order: config → db → repo → `EventStore` → system clock (`createSystemClock`) → `TwilioDialer` (or `FakeDialer` when `TELEPHONY=fake`) → coordinator (with `onAnswered` attaching relay lanes, `onError` logging) → `recoverCampaigns` once → server (with `calloutDeps`, candidate tools, `approve`) → listen. SIGTERM/SIGINT stop the coordinator, close the server, then the db. `TELEPHONY` is `twilio | fake`, default `fake` even when `TWILIO_ACCOUNT_SID` is set (the inbound line needs the SID; paid outbound calls are an explicit opt-in, ruling 2026-12-11), so `npm run dev` and a plain deploy run campaigns on fake legs. With `TELEPHONY=twilio`, `buildLive` itself refuses to start while `liveConfigProblems` is non-empty (main.ts also says so before calling it).

### 2.2 TwilioDialer
Implements the existing `Dialer` interface over the Twilio REST client.
- `dial()` → `calls.create` with: `to`, `from = TWILIO_PHONE_NUMBER`, `url = {base}/twiml/outbound?attempt={id}`, `timeout = ringTimeoutSeconds`, `timeLimit = maxTalk seconds`, `statusCallback = {base}/twilio/status?attempt={id}` with events initiated/ringing/answered/completed, `machineDetection = Enable` with async AMD and `asyncAmdStatusCallback = {base}/twilio/amd?attempt={id}`. The plan task verifies every parameter name against Twilio's current docs before writing code and cites the page.
- Keeps an attempt → CallSid map, filled as soon as `calls.create` returns, kept even if later steps throw.
- `hangup()` ends a queued or ringing leg as `canceled` and a live leg as `completed`; it never throws for an unknown or already-ended leg.
- Caps: per-campaign concurrent legs = the wave size; a global concurrent-leg cap (`MAX_LIVE_LEGS`, default 6). A dial over the cap fails fast with `{ok:false, error:"cap"}`, which the coordinator already treats as a failed leg.
- Quiet-hours and opt-in checks stay in the domain (already enforced by `evaluate`); the dialer adds no business rules.

### 2.3 Outbound call identity and TwiML
- `POST /twiml/outbound?attempt={id}` (signature-checked). It loads the attempt **with its sandbox**, refuses an attempt that is not dialing, and creates the `calls` row (role from the attempt, CallSid from the signed body) **before** returning TwiML. This removes the race where the relay `setup` arrives before `attempts.call_sid` is stored.
- It returns ConversationRelay TwiML with `<Parameter>`s `callId` and `attemptId`. These are trusted because the server itself wrote them into its own response to a signed request, and the relay WebSocket upgrade is signature-checked.
- The engine derives `personId = attempts.caregiver_id` and `ctx.attemptId` from the `calls` row, never from a phone-number lookup. `ownAttempt` checks the sandbox.
- **Per-role relay attributes** live in `src/relay/voices.ts`: voice, language, `welcomeGreeting`, interruptibility and endpointing for each role. The welcome greeting is the AI disclosure (commitment 1), e.g. "Hi Minh, this is Covered, the automated line for Northfield Home Care."

### 2.4 Callbacks
- `POST /twilio/status` and `POST /twilio/amd`, both signature-checked, both idempotent: a `(CallSid, event)` key is stored, and repeats change nothing.
- Status mapping to `DialerHandlers`: ringing → `ringing`; answered → wait for AMD; completed/busy/no-answer/failed/canceled → `ended` with the existing `DialEndResult` words.
- AMD mapping: `human` → `answered(human)`; any machine result → `answered(machine)`. On a machine answer the coordinator's existing machine path runs: the call is updated to a short, non-identifying voicemail ("This is Covered for Northfield Home Care with a question about a shift. Please call us back.") and then hangs up. The voicemail never names the client, address or reason.
- Unknown AMD outcomes are logged and treated as human. Wrongly treating a person as a machine is the worse error.

### 2.5 Candidate conversation (real)
- `makeEngineFactory` branches on `calls.role` and registers only that role's tools.
- New `src/llm/prompts/candidate.ts`. Its opening says why this person was called ("You've worked with Mrs. Alvarez before"). It covers: an offer with no address or care details before acceptance (commitment 5); `accept_shift` → `won` | `pending_approval` | `lost` worded honestly ("I'll confirm with Dana and call you right back", never "booked" while held); decline with a reason; partial offer; opt-out ("stop calling me", effective immediately); a lost race ("Someone just took it. Thank you. Want me to note you're free later today?").
- DTMF: 1 accepts and 2 declines, routed to the same tools with the same confirmation rules.
- `RelayLane` implements `LaneConversation`. `wrapUp(reason)` sends one closing line suited to the reason and ends the session within 3 s. It reports `laneTurn` and `laneTool` to the coordinator, and writes `turns` rows on the call.
- The Board's transcript comes from the `attempt.turn` events; the `turns` table stays the call log's source. Both are written by the same lane, in the same order.

### 2.6 Calls after the decision
All are relay calls with their own role, a short prompt, and a single `end_call` tool unless stated otherwise:
- `followup` — calls Lan back when she chose a callback: "Rest, Lan. Minh will be at Mrs. Alvarez's at 7:00." Also used for `replacement` (calling the held caregiver back after approval or a timeout booking) and `hold_released` (telling a held caregiver they are no longer needed). Each follow-up kind has its own wording.
- `family` — about 20 s: who is coming and when, never why the usual caregiver is absent (commitment 6). Tool `confirm_heard`.
- `scheduler` — the escalation call to Dana. A 15-second briefing (who was called, outcomes, partial offers, what is left), then questions answered from the decision trace (`get_campaign_summary`, `explain_decision`), and voice approval of a held or partial offer (`approve_pending`) with read-back confirmation before it acts.
- `calls.role` is rebuilt to allow `callout | candidate | scheduler | family | followup`, using the existing table-rebuild pattern (`rebuildCampaignsIfOld`).
- Follow-up calls go through the same `TwilioDialer`, caps and spend governor. Each is triggered by a `followup.planned` event, consumed exactly once.

### 2.7 Protection before any real call
- **Staff session gate** (the web track builds sign-in; the engine track enforces it):
  - `/api/campaigns/:id/events` and `/approve` require a staff session for `agency` sandboxes.
  - In the `demo` sandbox the events route returns the transcript with names kept and phone numbers masked, and approve stays open but rate-limited.
- **Rate limits** (in-process token buckets):
  - per IP on every `/api` POST;
  - per IP and global caps on concurrent SSE streams (4 per IP, 64 global, answered 429 with the API's error shape).
- **HSTS** (`max-age=31536000; includeSubDomains`) on every response when `PUBLIC_BASE_URL` is https.
- **Spend governor** (`src/ops/spend.ts`):
  - estimates Twilio minutes and LLM tokens per call from usage and records them in `spend` by sandbox and day;
  - a daily ceiling (`DAILY_SPEND_CEILING_USD`) and a per-campaign cap;
  - past the ceiling, new campaigns are refused with the designed message and in-flight calls finish;
  - `/status` shows the real metered spend and stops saying "Not metered yet".
  - Price constants are config values quoted from Twilio's and Anthropic's price pages, with the date read; they are never invented.
- **Consent**:
  - `caregivers` gains `consent_at` and `consent_source`;
  - only caregivers with `calls_opt_in` and a recorded consent are dialed;
  - an opt-out records its time and stops calls at once.

### 2.8 Carried fixes (from the handoffs, verified open by the audit)
| Fix | Rule |
|---|---|
| R2 | `start()` waits only for its own transaction's dial effects, capped at 3 s, then reads the board |
| Commit inside a transaction | `EventStore.commit` throws if called inside a db transaction (a test proves it) |
| `LlmPersona` | gets a timeout (persona replies that never settle end the run with an error) |
| R3 | `FILLED_CLAIM` matches booking claims, not "I've taken note" |
| R4 | held caregivers are re-checked on a 1-minute timer and when the rules change |
| Times | `rules/time.ts` uses exact interval maths, no 5-minute sampling |
| Status | `lastRealCallAt` reads one indexed row |
| C10 | `boardAt` filters and folds in the same order |
| Source | `source: "sim" \| "live"` threads into `StreamSnapshot` and `CampaignSummary` |
| Reducer | `line()` and `mapLane` become O(1) per event |
| Plan 1 Task 13 | steps 2–5 run in the first live session (§2.10) |

### 2.9 Models per role
`LLM_MODEL` stays `claude-opus-5-5` (effort `low`). A new `VOICE_MODEL` setting, defaulting to `LLM_MODEL`, drives live voice turns, so the model can be changed without code. Choosing a smaller model for voice to cut latency is the owner's decision (spec v2 §14.3); the live session measures prompt → first-token p50/p95 on real calls and reports it. Nothing here downgrades a model.

### 2.10 Proof
- **Offline (exit criterion):** `test/integration/fake-twilio.test.ts`.
  - A fake Twilio REST server and webhook driver runs a whole campaign through the **real HTTP routes with valid signatures**: call-out, three outbound legs, one human and one machine via AMD, booking, a lost-race wrap-up, the follow-up call, and the family call.
  - A fake ConversationRelay WebSocket client drives the candidate role with scripted speech.
  - Asserts: database state, event order, the eight commitments, no double booking.
- **Live (gated, never automatic):** one real campaign on the owner's own phones, results written to `reports/CONVERSATION_TESTS.md`, including failures. Prerequisites, each the owner's call:
  - the Twilio account upgraded;
  - a number bought;
  - a public HTTPS URL (Fly deploy or a tunnel);
  - a test budget approved.

  The plan's last task stops and asks; it never spends.

---

## 3. Web track: plain words, motion that explains

### 3.1 Principles (from `research/UI_REFERENCES_2B.md`, binding)
1. **One motion = one change you could say aloud.** No motion that is not a state change of a real event.
2. **People, not lanes.** Every call is a person with a name and an initial avatar; the word "lane" never appears in the UI.
3. **Each event is one past-tense sentence, outcome first**: "Minh said yes to the 7:00 visit."
4. **Human time**: "5:02 a.m.", "Covered in 18 seconds" (computed, never typed). Never milliseconds in the default view.
5. **Waiting is shown honestly in words**: "Ringing…", "Talking…", "Said yes", "No answer", "Left a message", "Couldn't make it", "Thanked, not needed".
6. **One calm stamp for the outcome.** No confetti.
7. **Say what Covered won't do**, where it matters: "It never books anyone your rules exclude. You can step in at any point."
8. **Technical details stay one click away**: tool names, ids, latency, raw events, in a `<details>` named "Technical details". The engineering proof is not removed, it is moved.
9. **Older eyes**: body text ≥ 17 px on the Board, state words never only colour, contrast ≥ 4.5:1, final state readable with motion off.

### 3.2 Vocabulary (engine word → what people see)
| Engine | UI |
|---|---|
| lane, attempt | a call to *name* |
| `accept_shift → won` | "*Name* said yes" |
| `pending_approval` / hold | "Waiting for you to confirm *Name*" |
| `lost` | "Someone else took it first" |
| `no_answer` / `voicemail` | "No answer" / "Left a message" |
| `declined` | "Couldn't make it" (+ the reason they gave, quoted) |
| escalated | "Needs you: nobody could take it" |
| wave 2 | "Calling 3 more people" |
| rules version, trace | "Why these people" |
| tool call chips, ms, ids | inside "Technical details" only |

### 3.0 Visual language (owner's pick, 2026-12-11: follow writesonic.com's UI/UX)
Evidence and the take/refuse list: `research/UI_REFERENCES_2B.md` §4. This section overrides any older look in this spec and in Plan 2a. Plain words (§3.1, §3.2) and every honesty rule stay.

**Canvas.**
- Light and warm: page `--paper` `#FAF8F3`, cards `--surface` `#FFFFFF`.
- Alternate sections sit on a peach band, `--sunrise-wash` `#FFF1E6`.
- The night hero is gone.

**One accent, `--sunrise` `#C2410C`:**
- primary buttons, white label (5.18:1);
- the accent second line of headlines and accent words (4.88:1 on paper, 4.68:1 on the peach band);
- step pills and highlights.

A vivid `--spark` `#F26B1D` is used only for decoration and fills that carry no text, or with `--ink` text (5.68:1). Never white on it.

**State colours keep their meaning.**
- `--covered` green is "said yes / covered".
- `--alert` red is "needs you".
- Orange never means a state.

**One dark band, `--ember` `#3A1206`:**
- text is white (16.5:1);
- accent text is `--ember-accent` `#FF8A4C` (7.09:1);
- it is used for the proof-number band and the limits band only.

**Type.**
- One grotesk: Geist, weight 600 for headings, with tracking -0.04em on h1 and h2.
- Headlines are two short lines; the second line is in `--sunrise`.
- Geist Mono only inside "Technical details" and "For engineers".
- Instrument Serif italic stays for one thing only: words a person actually said (a quoted caregiver line). The page has no other serif.

**Shapes.**
- Pill eyebrows with a 1 px `--sunrise` outline.
- Numbered step pills ("01 Hears").
- Cards with a 16 px radius on the bands.
- Buttons: a filled primary and an outline secondary. On phones, both go full width.

**Never:**
- logo walls, star ratings, testimonials, customer counts;
- compliance badges;
- pop-ups on load, chat widgets.

Covered has none of these to show honestly.

### 3.3 Landing hero ("the product is the hero")
**First viewport at every width, on the light canvas, top to bottom:**
1. Pill eyebrow: "For home-care agencies".
2. Two-line headline: "Call in sick." / "Go back to bed." (the second line in `--sunrise`).
3. A lead of one sentence.
4. Buttons: primary "See a morning, start to finish", secondary outline.
5. One honest line naming what it runs on: "Built on Twilio Voice · an AI that says it's an AI". It must not claim real calls while the run shown is simulated; "Real phone calls over Twilio" may replace it only once a recorded real run is approved by the owner.

**The product frame.** Below the first viewport, a rounded frame on a peach band. Inside it, **the Board itself**, playing the recorded run:
- the shift card;
- three rows, one per person called, each with an initial avatar, first name, one reason and a status in words;
- a floating card overlapping the frame's corner: Lan's call-in, "Called in sick · 5:02 a.m.", with her quoted line.

At 390 px:
- the frame becomes a single column;
- the floating card sits above the rows instead of overlapping them.

**Motion script.** Driven by the recorded run's events in real time; unchanged in meaning:
- The phones ring together: the phone glyph rocks ±8° at 2 Hz, transform only.
- Each row changes **once** per real event, with a 240 ms crossfade of the status pill.
- The winner settles with the spring token (scale 1 → 1.02 → 1). The others settle into the words of their recorded outcome, in secondary text colour.
- The stamp, "Covered in 18 seconds", is **computed from the run**. It lands as the frame's band warms from `--sunrise-wash` to a slightly deeper wash, once, over 720 ms. That warming replaces the night-to-dawn sky.
- Pause, restart and the scrubber stay.
- Under reduced motion, the final frame plus the sentence list.

**Honesty.**
- The run's source label stays: "Simulated run" until a recorded real run exists, and swapping one in needs the owner's approval.
- The SVG street and the night sky are removed.
- Faces stay initial avatars.

### 3.4 Landing sections (the loop)
Order after the hero:
1. **"More than an answering service"**: a pill, then the two-line headline "Taking the message is the easy part." / "Covered does the rest."
   - Below it, the loop as one line with four numbered stops: 01 Hears, 02 Chooses, 03 Calls, 04 Books and tells.
   - A dark "Most phone lines stop here" marker sits after 01.
   - Stops 02–04 are highlighted in `--sunrise`.
2. **01 Hears**: a vignette card with the call-in transcript, made of the caller's lines and Covered's lines, in plain words.
3. **02 Chooses**: a vignette with "Why these people" (ranked reasons as sentences) beside "Not called" (each rule as a sentence).
4. **03 Calls**: a vignette with three call rows changing state together (from the recorded run), and a vignette of what a caregiver hears.
5. **04 Books and tells**: the receipt vignette, plus "Told the family", "Thanked the others" and "Called Lan back", each a sentence from the run.
6. **Proof band** (`--ember`): one big number computed from the run ("Covered in 18 seconds"), with three small computed facts under it (people called, rules checked, calls placed at once). No counter that is not this run's.
7. **"Why Covered"**: a comparison table with the columns "Answering service", "Scheduling software" and "Covered" (Covered's column filled in `--sunrise`).
   - Every cell is a plain claim about what that kind of tool does.
   - Covered's cells are only things this build does.
8. **"Built for"**: four cards, one each for the owner, the scheduler, the caregiver and the family. Each card says what that person gets, in one sentence.
9. **Limits band** (`--ember`):
   - "What Covered won't do", carrying §3.1 rule 7;
   - "How Twilio powers it": the call-path diagram in plain words, with product names inside "For engineers";
   - "Proof and limits".
10. **Closing call to action**: the two buttons again.

Every section keeps a "For engineers" disclosure holding today's technical content (call path, tool names, latency, event list). Today's sections 01–06 map into 2–5 and 9; none of their proof is deleted.

### 3.5 Board ("One open shift")
Same visual language as §3.0: white cards on the paper canvas, pill eyebrows, Geist 600 headings, `--sunrise` only for actions and highlights, green and red only for states.

**Layout at 1440, top to bottom:**
1. **The shift card.** "Mrs. Alvarez · Tue 7:00–11:00 a.m. · Lan can't make it", with a status in words and a human clock: "Open for 0:38", which freezes into "Covered in 0:41".
2. **"Who we're calling"**: one row per person called, made of
   - an initial avatar;
   - the name;
   - the one-line reason they were chosen;
   - the status in words, with its glyph;
   - their latest line, quoted in the human voice.
3. **"Needs you"**, only when the engine holds a decision: a hold-to-confirm card with the deadline and its consequence in words.
4. **"What happened"**: the sentence feed.
5. **"Why these people"**: ranked reasons in words, and "Not called" with each rule as a sentence ("Tuan: would go over 40 hours this week").
6. **"Technical details"** (collapsed): today's tool chips, ids, latency and raw events.

**Moment of covering** (replaces the 2a Snap):
- the winner's row rises to the top and gains a "Covered by Minh" stamp;
- the other rows settle into their final words;
- the receipt shows the booking time in words, with the booking id inside Technical details.

**Widths.**
- At 768 and 390: the same order, one column.
- "Needs you" moves directly under the shift card when present, because it is the only thing Dana must act on.

**Gallery patterns (2026-12-11, `research/UI_REFERENCES_2B.md` §5).** Binding where the data exists:
- **"What happened" is one event rail.** Each event is one sentence, with its time on the right ("5:03 a.m. · 12 s ago"). A caregiver's quoted words get their own small card in the rail.
- **The shift card carries a computed "Next" line**, for example "If nobody says yes by 5:20, Covered calls 3 more people". It is shown only when the engine's own timer gives that time, and never typed.
- **An uncovered shift is a hatched block** labelled "Not covered yet", so the state never relies on red alone.
- **An empty Board is good news:** "No open shifts", with a check. Panel frames stay visible when empty.
- **A signed-out visit to a Board link** shows the Board's frame, faint, behind a card: "Sign in to see this Board", with one button. It is never a bare error page.
- **The source label** ("Simulated run" / "Real calls") sits in the Board header next to the clock, not inside a disclosure. "Technical details" is the last item, and its open or closed state is remembered for the session.
- **Landing hero frame:** phase tabs above the frame ("5:02 Call-in · 5:03 Calling · 5:05 Covered", times computed from the run) double as the scrubber.
- **Landing step vignettes:** each is one quoted line plus one outcome chip.
- **Landing comparison table:** Covered's column is raised and filled.
- **Limits band:** an equal-row list with ✕ marks in ink, not red, because red means "needs you".

### 3.6 Staff sign-in
- **Passkeys (WebAuthn).**
  - Libraries: `@simplewebauthn/server` and `@simplewebauthn/browser`, pinned exact, the plan verifies the current version.
  - Nothing to remember and nothing to send by SMS or email, and it works for a solo owner today without registering any third-party service.
- **Enrolment** is by a one-time invite link (24 h, single use):
  - the first link comes from a CLI (`npm run staff:invite -- --sandbox demo --name Dana`);
  - later links come from an owner in the app.
- **Recovery** is a new invite from an owner or the CLI.
- **Sessions:**
  - stored server-side;
  - cookie `HttpOnly; Secure; SameSite=Strict`, 12 h idle and 7-day absolute expiry;
  - the existing Origin check stays.
- **Screens:**
  - `/sign-in` with one button, "Sign in with your passkey", and a plain sentence explaining what a passkey is;
  - `/invite/:token`;
  - a small signed-in chip in the header.

  Every state is designed: unsupported browser, cancelled prompt, expired invite, signed out.
  - **The invite page is a single card:** who invited you, three short ticks (what a passkey is, that nothing is sent to your phone, and what you will be able to do), one "Create your passkey" button, and "Works once, expires …" in small print.
  - **`/sign-in` has the passkey as its only button.**
  - **Every error card** has one sentence, one action, and says whom to ask ("Ask your agency owner for a new invite").
- **Tables:** `staff`, `passkeys`, `staff_sessions`, `staff_invites`, all keyed by `sandbox_id`. `sandboxes.kind` gains `agency`.

### 3.7 Real or simulated
Every Board and replay shows its source from the snapshot ("Simulated run" / "Real calls"), replacing the hard-coded `source="sim"`.

### 3.8 Web gates (all of Plan 2a's stay)
- **Plain-language gate (new).** An e2e scan of the default view of `/`, the Board and the replay must find none of:
  - tool names (`accept_shift`, `report_callout`, …);
  - "lane";
  - a number followed by "ms";
  - id patterns (`c_`, `att_`, `CA` + hex).

  These may appear only inside "Technical details" or "For engineers".
- **Motion gate.** Each animated element carries `data-state`, and a test asserts that every motion class change coincides with a state change.
- **Existing gates, unchanged:**
  - screenshot matrix 1440, 768 and 390;
  - axe;
  - keyboard;
  - reduced-motion e2e;
  - Lighthouse 1.0 medians and CLS 0;
  - JS budgets 105 / 125 / 160 kB, never raised.

---

## 4. Data model changes (both tracks)
- `calls.role` + `family`, `followup` (rebuild).
- `caregivers` + `consent_at`, `consent_source`.
- `sandboxes.kind` + `agency` (rebuild).
- New:
  - `twilio_events` (call_sid, event, at; unique (call_sid, event));
  - `staff`;
  - `passkeys`;
  - `staff_sessions`;
  - `staff_invites`.
- `spend` gains `sandbox_id`, keyed by (sandbox_id, day).
- `attempts`, `partial_offers`, `turns` and `tool_calls` stay reachable only through their sandbox-scoped parents. Every new read joins through the sandbox; a test enumerates repo reads that take an id and asserts a sandbox filter.

## 5. Configuration (new)
`TELEPHONY` (`twilio|fake`), `VOICE_MODEL`, `MAX_LIVE_LEGS`, `DAILY_SPEND_CEILING_USD`, `CAMPAIGN_SPEND_CAP_USD`, `TWILIO_PRICE_PER_MIN_USD`, `TWILIO_AMD_PRICE_USD`, `LLM_PRICE_IN_PER_MTOK`, `LLM_PRICE_OUT_PER_MTOK`, `SESSION_SECRET`. Secrets live only in `.env` / Fly secrets; `.env.example` lists names with empty values.

## 6. Testing
- Every task is TDD; every new route is tested for:
  - a bad signature (403);
  - a replay (idempotent);
  - a wrong sandbox (404).
- The fake-Twilio integration test (§2.10) is the engine's exit criterion.
- The eval suite stays green, and adds scenarios for a machine answer, DTMF accept, follow-up wording per kind, a scheduler voice approval with read-back, and the spend ceiling.
- Web: unit plus e2e as in 2a, with the plain-language and motion gates added.

## 7. Cut order inside 2b (first to go)
1. Scheduler voice approval (keep the briefing).
2. Family call.
3. DTMF.
4. Motion gate (keep reduced motion).
5. Section rewrites below the hero (keep the hero and the Board).

**Never cut:**
- live wiring;
- TwilioDialer with callbacks;
- the real candidate role;
- the follow-up to the caller;
- protection (§2.7);
- the fake-Twilio test;
- the hero and Board rewrite;
- staff sign-in.

## 8. Real-user readiness (recorded now, built in Plan 3)
- **HIPAA.** Agencies hold health information. Before any real agency data, verify in writing whether Twilio, Anthropic and the host sign a BAA, and on which plans. Covered does not claim HIPAA compliance until then. Already in place: no absence reasons stored beyond a category, no recordings by default, minimum-necessary details before acceptance.
- **TCPA.** Calls with an AI voice need prior consent. 2b records consent per caregiver (§2.7); onboarding must collect it.
- **Several agencies.** Per-sandbox agency name, time zone and number; inbound routing by the dialed number; per-agency spend.
- **Onboarding.** Roster import (CSV), first rules, invite staff, test call to yourself.
- **Data retention.** Transcript retention setting (default 30 days), export, delete.
- **AI-played caregivers over real calls** (second number), Try it, judge sandboxes, Spanish, morning report, voice rule intake: as spec v2.

## 9. Rulings (decision — why — cost if wrong)
1. **Two tracks, engine first, then web, in one session.** Real calls are the precondition for both the prize and real users; the web needs no Twilio. *Cost:* web waits a few days; low.
2. **Plan-3 move.** Several agencies, onboarding, the persona number and Try it go to Plan 3. 2b must prove one agency on real calls first. *Cost:* a pilot agency waits for Plan 3.
3. **Identity via the signed outbound-TwiML webhook,** not custom parameters alone. It corrects the 2a handoff, and the `calls` row exists before relay setup. *Cost:* one more route.
4. **Async AMD, unknown = human.** Treating a person as a machine is worse than leaving a voicemail-style miss. *Cost:* AMD per-call fee; an occasional voicemail hears the offer opening.
5. **Voicemail is non-identifying.** Privacy (minimum necessary). *Cost:* fewer call-backs.
6. **`VOICE_MODEL` setting, default = `LLM_MODEL` (Opus 5.5).** Model choice per role is the owner's (spec v2 §14.3); measure first. *Cost:* voice latency may miss p50 < 1 s until the owner decides.
7. **Passkeys with invite links,** no email or SMS sign-in. No third-party account to register (approval gate), no SMS (blocked for this builder), phishing-resistant for real users. *Cost:* older browsers without passkeys cannot sign in. The designed state says so, and the owner can issue a new invite from another device.
8. **The demo sandbox stays open but rate-limited; agency sandboxes require sign-in.** Judges need a no-login path (contest rule); real agencies need protection. *Cost:* demo approvals can be spammed within the rate limit; demo data only.
9. **The street SVG hero is replaced by the Board itself, playing the recorded run inside a product frame on the light canvas; the night sky is removed too (2026-12-11, owner's writesonic pick, §3.0).** The owner asked for motion people understand and for writesonic's UI/UX; showing the product as the hero does both, and Covered's edge (several calls at once) is visible in the frame. *Cost:* discards the 2a street scene and the night palette (about two tasks of work).
10. **Engineering proof is moved, not removed** ("Technical details" / "For engineers"). The judges are Twilio engineers; agencies are not. *Cost:* one more click for engineers.
11. **Initial avatars now; illustrated portraits later, approval-gated.** No spend without approval. *Cost:* less warmth until then.
12. **In-process rate limits and token buckets.** One Fly machine (spec v2 §10). *Cost:* must be revisited with more than one machine (Plan 3).
13. **Price constants are config with a dated source,** never invented. Honest metering. *Cost:* estimates drift from bills; `/status` says "estimate".
14. **Plan 1 Task 13's live checks fold into 2b's live session.** One gated session instead of two. *Cost:* inbound and outbound problems surface together.
15. **The visual language follows writesonic.com (owner's pick, 2026-12-11): a light warm canvas, one orange accent, one grotesk with tight tracking, the product as the hero, and the loop.** The accent is darkened to `#C2410C` so that a white label passes AA (writesonic's `#FF6719` gives 2.91:1). Green and red keep their state meanings. Logo walls, ratings, testimonials, compliance badges and invented counters are refused, because Covered has none to show honestly. *Cost if wrong:* a palette and layout change touching every landing component (web Tasks 3, 8, 9, 10 and 13).
