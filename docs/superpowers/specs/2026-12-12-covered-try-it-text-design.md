# Covered: Try it, text mode ("Be the replacement"): design

Status: written 2026-12-12 from a design the owner approved section by section in chat. Binding for the Try it text-mode plan once the owner approves this file.
Parent specs: `2026-12-09-covered-design-v2.md` §3.2 (Try it), §6.3–6.4, §6.9; `2026-12-10-covered-plan-2b-design.md` §8 (Try it moved to Plan 3).

## 1. Goal and success

**Goal.** A judge with only a browser takes part in a real coverage run. They play Minh, a caregiver Covered calls about an open shift, and they see on the live Board how the engine and Claude handle it. It is on spec v2's never-cut list ("Try it: Be the replacement").

**Who it is for.** Hackathon judges first (Twilio engineers, a few minutes each). Afterwards, agencies trying Covered before they talk to anyone.

**Success, each one measured:**
- A clean browser goes from "Start" to the Board snapping to Covered in one run, with the judge typing as Minh. Proved by a Playwright e2e against the fake server, and once deployed, by one run on the deployed URL (never assumed).
- The judge talks to the same candidate agent a real phone call gets: the same prompt, the same tools, and the same booking (`accept_shift`, compare-and-set). Proved by a test that runs the judge's lane through `candidateKit` and `RelaySession`.
- Nothing is billed past the limits in §5. Each limit is proved by a test at the limit and one past it.
- Every surface of a run says it is text mode and that no phone rang. No run is ever labelled "Real calls".

**Owner decisions behind this design (2026-12-12):**
1. Try it in text mode is the first Plan 3 piece.
2. Abuse protection is limits only: no Cloudflare Turnstile, no new account.
3. In "Be the replacement" the judge can win: Rosa says no and Grace's voicemail picks up.
4. The server will run on Fly.io (about $5–10 a month). Deploying it still needs the owner's yes. The web pages alone are already on Vercel (see the web rulings doc), and Vercel cannot run this server.

## 2. A run, as the judge sees it

1. **Start.** The landing's "Take the call yourself" links to `/try`. One card, "Be the replacement", says in one sentence that you are Minh, a caregiver, and Covered may call you about a shift. One button: Start. Pressing it checks the limits (§5), creates the run (§3.1) and opens `/try/:runId`.
2. **The call-out.** The Board shows at once that Lan called in sick ("played by AI"). The run starts from the call-out itself, with no conversation for Lan, so nothing is invented and no tokens are spent on it.
3. **The race.** Covered calls Minh, Grace and Rosa in the same wave, as the engine always does.
   - **Minh's phone** (the judge) rings in the left panel. They press Answer, and Covered's real opening line appears.
   - **The judge types** freely. Three quick replies are offered: "Yes, I can take it", "I can only come at 9", "No, sorry".
   - **One coach line** under the chat changes with the call phase, read only from the Board (`web/src/tryit/coach.ts`). As shipped:
     - after Covered's offer, before the judge replies: "Ask where it is, or say you can only come at 9.";
     - while part of the shift is offered: "Covered checks the rules before it agrees to part of a shift.";
     - once `accept_shift` has returned `won` for Minh: "That booking is real in this run: watch the Board.";
     - after the judge says no: "Watch Covered move on to the next people.";
     - otherwise no line (before the offer, after a reply with no outcome yet, on a call that never connected or failed).
   - **Rosa** declines and **Grace's** voicemail picks up (§3.3).
4. **The end.**
   - **The judge says yes:** they are booked through the real booking. The Board snaps to Covered, and the chat gives the address only after `accept_shift` returns `won` (conversation commitment 5).
   - **The judge says no, or doesn't answer within the ring timeout (25 s):** they watch Covered move on and escalate to Dana.
   - A run lasts about 60–90 s.
5. **The receipt.** `/r/:runId` is shareable:
   - what happened, in order, each line linked to its event;
   - the booking, derived from the stored receipt and said in plain words: "Minh was booked." (ruling R18), or "Nobody was booked in this run." The tool's own result (`accept_shift returned won`) is inside Technical details;
   - response latency measured in this run, with the number of turns;
   - the transcript.

## 3. Server

All of this runs inside the existing Fastify process. It works with `TELEPHONY=fake` today, so Try it can go live on Fly before the Twilio upgrade, and it keeps working with `TELEPHONY=twilio` (§3.4).

### 3.1 Runs (`src/tryit/runs.ts`)
`POST /api/try/runs` does five things, as separate steps (not one transaction), with clean-up on failure:
1. Checks the limits (§5).
2. Seeds a fresh copy of the demo agency as its own sandbox: `kind = 'judge'`, `expires_at = now + 7 days`, with a new run id.
3. Creates Lan's call-out for that sandbox's first shift. The seed puts it about 2–3 hours from now, rounded up to the hour, as for the demo.
4. Inserts a `runs` row: `id`, `sandbox_id`, `campaign_id`, `write_key_hash`, `ip_hash`, `created_at`, `expires_at`, `ended_at`, `end_reason`.
5. Starts the campaign on the process's one coordinator.

If a step fails, nothing is left behind: once the `runs` row exists, the run ends `dropped` and its campaign is stopped ("Covered stopped the calls: this Try it run could not start."); before that, the half-seeded sandbox is purged. Either way the run's place under `TRY_RUNS_AT_ONCE` is given back.

It returns `{ runId, writeKey }`:
- **`runId`**: 128 random bits, base64url. It is the read capability: anyone with the link can watch the run and read its receipt.
- **`writeKey`**: 256 random bits. The tab keeps it in `sessionStorage`; the server stores only its HMAC (the same way invite tokens are stored).

**Seeding a second copy.** Today's seed writes fixed ids (`cg_minh`, `sh_lan_1`, `cl_alvarez`, `ct_sofia`), and several of them are global primary keys (`caregivers.id`, `credentials (caregiver_id, name)`, `offers_ledger (caregiver_id, week)`), so a second copy would collide.
- `seedSandbox` gains `idPrefix` and `kind` options. Every id it writes gets the prefix, including rule `subjectId`s and ids inside rule params (for example `contactId`).
- The default prefix is empty and the default kind is `demo`, so the demo sandbox, the simulator and every existing test are unchanged.
- A run's prefix is derived from its sandbox id. Ids appear on screen only inside Technical details.
- Tested: two seeded sandboxes share no row id, and each ranks the same caregivers in the same order with the same reasons.

### 3.2 The judge's lane (`src/tryit/judge-lanes.ts`)
When the run's campaign dials Minh, the judge's attempt rings.
- **Answer:** `POST /api/try/runs/:id/answer` (with the write key) delivers a human answer to that attempt and opens the real candidate session.
  - The session is `RelaySession` with `candidateKit` (the same prompt, tools and booking a phone call uses), over an in-process `RelaySocket`, `TextSocket`.
  - The AMD verdict is "human" at once: a person pressed Answer.
  - Answer also creates the attempt's `calls` row (role `candidate`, direction `outbound`, the synthetic `call_sid` `TRY<attemptId>`, `from_number`/`to_number` null), so the session stores its turns and their timings (`t_prompt`, `t_first_send`, `t_done`) exactly as a phone call's.
  - `TextSocket` feeds the session the frames ConversationRelay would send (setup, then one prompt per line), as `src/eval/relay-rig.ts` already does in tests.
- **Say:** `POST …/say { text }` (with the write key) sends one line as the person's speech.
- **Hang up:** `POST …/hang-up` (with the write key) ends the lane, like putting the phone down.
- **Covered's replies** reach the browser on the run's event stream as `attempt.turn` events, the same events the Board draws. So the chat and the Board cannot disagree, and no second channel is needed. (Lines arrive whole rather than token by token; streaming tokens is a later refinement, not part of this piece.)
- **No Answer within the ring timeout:** the attempt ends as no answer and Covered moves on, exactly as with a real phone.
- **The lane hub.** The judge's lane uses a lane hub whose voicemail action is never reached (a judge is always human) and which refuses a second session for the same attempt.

### 3.3 The AI-played people
Rosa and Grace are the existing `ScriptedPersona` lanes (`SimLane`): Rosa declines, Grace's voicemail picks up. They are free, the same every run, and labelled "Played by AI" as today. The other caregivers in the wave follow the seed's ranking; anyone with no script does not answer.

### 3.4 One engine for both kinds of sandbox
The coordinator takes one dialer and one `source`. Two small changes let one engine serve runs and real calls:
- **`RoutingDialer`** implements `Dialer`. It sends a dial for a `judge` sandbox to the fake dialer (the judge's lane and the scripted personas), and anything else to the configured dialer (Twilio in live mode). `onAnswered` routes the same way.
- **`source` per campaign.** A campaign in a `judge` sandbox is always `sim`, whatever mode the server runs in. The rest keep today's value. So "Real calls" can never appear on a run.

### 3.5 Reading a run
- `GET /api/try/runs/:id/stream`: the run's campaign events (backlog, then live), with the same SSE framing, keepalive and reconnect behaviour as `/api/campaigns/:id/stream`, scoped to the run's sandbox. It never carries another sandbox's event: the same check as `sse.ts`, keyed by the run.
- `GET /api/try/runs/:id/receipt`: the receipt's data, computed from the run's events and the turn timings stored for its calls. Response latency is `t_first_send − t_prompt` per agent turn of the judge's call, reported as p50 and p95 with its count of turns (with fewer than 2 turns, the single value or none, never a made-up percentile).
- **An unknown run and an expired run answer alike** (404, the same body), so the links reveal nothing. A malformed id is a 404 before any lookup.

### 3.6 Clean-up and restarts
- **Expiry.** An hourly sweep deletes every row of each `judge` sandbox past `expires_at`, using the seed's `SANDBOX_TABLE_DELETES` list, the extra rows a judge run can leave, and `runs`. The run's spend rows are folded into that day's `_unattributed` row first, so the daily total stays whole. A run somehow still live is ended first. Tested: nothing of an expired run remains (checked against every table of the schema), and the demo sandbox is never touched.
- **Restarts.** On start, every run that was live ends `dropped`: its text session went with the old process. Its chat shows "The call dropped." and its receipt shows what happened up to there.
- **An early end.** A run that ends before its campaign settles (time limit, spending limit, restart, or the sweep) has its campaign stopped by Covered, never through the caller's cancel: the timeline and the receipt's "What happened" say "Covered stopped the calls: <reason>." with the reason in plain words ("this Try it run reached its time limit", "this Try it run reached its spending limit", "the server restarted", "this Try it run was closed"). The shift is not handed back to Lan; nothing says Lan took the call-out back (ruling R23).

## 4. Web

Each page is its own route chunk, so the landing's entry stays within its size budget.

- **`/try`, the card.** The "Be the replacement" intro and one Start button. Under it, in plain words: "Text mode: you type, Covered answers. No phone rings. Your run is kept for 7 days."
- **`/try/:runId`, the run.**
  - Two columns on desktop. The left is Minh's phone: ringing, then the chat with quick replies and the coach line. The right is the live Board, with the same components as `/board/:id`.
  - On a phone the phone panel comes first, with a "See the Board" tab.
  - Answer is a large touch target (at least 44 px).
  - Messages render only through `UntrustedText`: the judge's lines are untrusted input.
- **`/r/:runId`, the receipt.** Its contents are listed in §2.5. Latency comes from timings measured in this run, never estimated, and shows its count of turns. After expiry it says the run has expired and offers to start a new one.
- **The landing.** "Take the call yourself" becomes a link to `/try` in a build with a server. In the Vercel build (no server) it stays disabled with its current note, and `/try`, `/try/:runId` and `/r/:runId` show the needs-server page. The static-site tests and `vercel.json` grow to cover the three routes.
- **Route table.** `PAGE_DEFS` gains `try`, `tryRun` and `receipt`, so the server fallback, the router and the Vercel rewrites all derive from it.

### 4.1 Designed states (each with a unit test)
| State | What the page says or does |
|---|---|
| Today's budget is used up | "Today's live demo budget is used up. Watch a recorded run, or come back after midnight UTC." Link to the recorded run. |
| This visitor has run the day's limit | "You've tried it a few times today. Watch a recorded run, or come back tomorrow." Link to the recorded run. |
| The site is at its limit of runs at once | "A few people are trying it right now. Try again in a minute." |
| Ringing with no answer | The phone stops ringing ("Missed call"); the Board shows Covered moving on. |
| The call dropped (lane failed or server restarted) | "The call dropped." Link to the receipt. |
| Claude did not answer | The existing scripted fallback line, then the lane ends; the receipt records it. |
| The stream disconnected | Reconnects quietly and rebuilds from the event log, as the Board does. |
| No write key in this tab (a shared link) | The run can be watched, not joined: "This run is someone else's. Start your own." |
| The run reached its time limit | "This run has ended: runs last up to 5 minutes." Link to the receipt. The Board's timeline and the receipt say "Covered stopped the calls: this Try it run reached its time limit." (§3.6) |
| The run reached its spending limit | "This run has reached its limit." Link to the receipt. If the call is still open, Covered says "I'm sorry, I have to stop here. Thanks for picking up, bye!" (R27). The timeline and the receipt say "Covered stopped the calls: this Try it run reached its spending limit." |
| A message over 300 characters, or past 20 messages | The send button says why and sends nothing. |

### 4.2 Honesty (as everywhere on Covered)
- Every surface of a run says "Text mode: no phone rang".
- "Real calls" never appears on a run (§3.4).
- Booked or covered appears only after `accept_shift` returns `won`.
- Every name, time and number comes from the run's own data.
- No 24-hour or ISO times on screen, and IDs appear only in Technical details.

## 5. Limits and spend
Settings, with defaults the owner can change at deploy:

| Setting | Default | Enforced at |
|---|---|---|
| `TRY_RUNS_PER_IP_PER_DAY` | 3 | `POST /api/try/runs`, counted from the `runs` table (by IP hash) since the last midnight UTC, so it survives restarts |
| `TRY_RUNS_AT_ONCE` | 5 | `POST /api/try/runs` (`ConcurrencyCap`, released when the run ends) |
| `TRY_RUN_MAX_MINUTES` | 5 | a timer per run that hangs up every lane and ends the run |
| `TRY_MESSAGE_MAX_CHARS` | 300 | `POST …/say` |
| `TRY_MESSAGES_PER_RUN` | 20 | `POST …/say` |
| `TRY_RUN_LLM_CAP_USD` | 0.75 (a starting value; the estimate uses the configured LLM prices) | `POST …/say`, when a message is sent: past the cap the message is refused and the run ends. The page says "This run has reached its limit."; if the call is still open, Covered says "I'm sorry, I have to stop here. Thanks for picking up, bye!" (R27) |
| Daily ceiling | `DAILY_SPEND_CEILING_USD` (existing) | `POST /api/try/runs` refuses once today's total spend reaches it |

**What the ceiling can be overshot by.** The daily ceiling is checked when a run starts, and the per-run cap when a message is sent. So the runs already open when the ceiling is reached can still finish: at most `TRY_RUNS_AT_ONCE` × `TRY_RUN_LLM_CAP_USD`, plus one turn each (the turn after the last check).

The judge's side uses `VOICE_MODEL`, which defaults to `LLM_MODEL` (`claude-opus-5-5`). This piece changes neither. Token use is recorded per sandbox and campaign through the existing `SpendGovernor.recordLlm`. The existing per-IP limit on every `/api` POST still applies on top.

## 6. Testing (test-first, fakes only, no real Claude spend)
- **Seed:** `idPrefix` makes two sandboxes disjoint; both rank identically; the empty prefix reproduces today's demo rows exactly.
- **Runs:** a run seeds an isolated sandbox and starts its campaign. Two runs never see or change each other. Expiry deletes every row of the run and none of the demo's.
- **Routing:** a judge sandbox's dials never reach the Twilio REST seam, even in live mode. Its campaigns are `sim` in live mode.
- **Judge lane** (scripted LLM):
  - A typed yes goes through `candidateKit` and the real `accept_shift`, and books.
  - The address never appears before `won`.
  - No Answer within the ring timeout moves on.
  - Hang-up ends the lane.
  - A second Answer is refused.
- **Limits:** each refuses with its own designed body, and each passes at exactly its limit.
- **Routes:**
  - Answer, say and hang-up require the write key.
  - Unknown, expired and malformed run ids answer alike.
  - A run's stream never carries another sandbox's event.
- **Recovery:** a restart mid-run wraps the run up, and its receipt shows what happened.
- **Web:**
  - Unit tests for every state in §4.1.
  - A Playwright e2e against the fake server plays Start → Answer → "Yes, I can take it" → the Snap → the receipt, and a second path with no answer.
  - Axe is clean on `/try`, `/try/:runId` and `/r/:runId`.
  - Lighthouse runs on `/try` with the existing thresholds, loosened nowhere.
  - `web:size` stays within its budget.

## 7. Out of this piece (each gets its own spec later)
- the voice version (Twilio Voice JS SDK softphone);
- the other scenario cards ("I can only come at 9", the lost race, Call in sick, Interrupt me, Nobody can come, Emergency, Hablo español);
- AI-written words for Rosa and Grace (`LlmPersona` on the cheaper persona model);
- token-by-token streaming of Covered's replies;
- the Fly deploy itself (the owner's yes, `SESSION_SECRET`, the volume for SQLite, the deploy smoke test).

## 8. Rulings (decision: why; cost if wrong)
1. **Text channel into the real candidate session, not a separate text agent.** Judges must try what real calls do; one agent cannot drift from itself. *Cost:* the text socket must mimic ConversationRelay's frames; the eval rig already does.
2. **One engine, one sandbox per run.** The coordinator, timers, recovery and spend tracking already work per sandbox. *Cost:* every web read needs a run-scoped variant (§3.5).
3. **The run id is the read capability; a separate write key lets only the starter speak.** Receipts must be shareable, and a shared link must not let anyone talk as Minh. *Cost:* anyone with the link sees the run's (fictional) data; there is nothing private in it.
4. **Seed ids prefixed per sandbox, not a composite-key schema change.** Contained to the seed, and the demo stays byte-identical. *Cost:* ids grow longer; they appear only in Technical details.
5. **Lan's call-out is not played.** No invented conversation and no tokens spent; the Board starts from the real call-out event. *Cost:* the judge does not see the intake. "Call in sick" is its own card later.
6. **Rosa and Grace are scripted.** Free and the same every run, so the judge can always win (owner's pick). *Cost:* their words never vary; `LlmPersona` is a later option.
7. **Replies arrive as whole lines on the event stream.** One channel, so the chat equals the Board. *Cost:* no word-by-word typing effect yet.
8. **Limits only, no bot check (owner's pick).** No third-party account or script. *Cost:* a determined abuser can spend up to the daily ceiling, plus at most what the runs already open can still spend (`TRY_RUNS_AT_ONCE` × `TRY_RUN_LLM_CAP_USD`, plus one turn each; §5).
