# Covered: Try it, phone mode ("Covered calls your phone"): design

Status: written 2026-12-13 from a design the owner approved in chat. Binding for the Try it phone-mode plan once the owner approves this file.
Parent specs: `2026-12-12-covered-try-it-text-design.md` (Try it, text mode; its §7 named the voice version as a later piece); `2026-12-09-covered-design-v2.md` §3.2 (Try it).

## 1. Goal and success

**Goal.** A judge with a browser and a phone takes part in a real coverage run by voice. They play Minh, a caregiver Covered calls about an open shift. Their own phone rings, they talk to Covered, and the live Board on the page shows the rest of the race.

**Why now.** The hackathon rules ask for a phone path a judge can use: "a phone number to dial the project OR a trigger for an outbound call … to a judge's provided phone number". Text mode alone does not meet that. Today a stranger who dials the agency number gets the unknown-caller path (`src/conversation/context.ts`): Covered asks for their name and offers to take a note, and it changes no shifts. This piece is the outbound trigger.

**Who it is for.** Hackathon judges first (Twilio engineers, a few minutes each). Afterwards, agencies trying Covered before they talk to anyone.

**Success. Each item is measured:**
- In a phone run, Twilio's REST API is asked to create exactly one call: Minh's leg, to the number the judge gave. No other leg of that run, including follow-ups, ever reaches Twilio. A test against the fake Twilio REST seam proves this.
- The judge talks to the same candidate agent that every real call gets: the same `candidateKit`, `LaneHub` and ConversationRelay path, the same prompt, the same tools and the same booking (`accept_shift`, compare-and-set). Proved by a test that answers a phone run's Minh leg on the Twilio path.
- Phone mode is refused when the access code is wrong or missing, for a country not on the list, and past each limit in §5. Each limit is proved by a test at the limit and one past it.
- The judge's number never appears in a log line, an event, the Board, a receipt, a run's API response or a shared link. It is erased from the sandbox when the run ends. Tests search every one of these for the number.
- On a voicemail (an AMD `machine` verdict), Covered leaves no message and hangs up. The Board shows that Minh did not answer.
- Every surface of a phone run says that Covered called the judge's phone and that Rosa and Grace are played by AI. A phone run is never labelled "Real calls".
- After it is deployed, one phone run to the owner's own phone works end to end on the deployed URL. This is run once by the owner and never assumed.

**Owner decisions behind this design (2026-12-13):**
1. Covered calls the judge (outbound trigger), rather than the judge dialing in.
2. A phone run needs an access code plus limits. The owner sets the code in `/srv/covered/.env` and gives it to judges in Devpost's testing instructions.
3. Text mode stays as it is, and stays the default.

## 2. A run, as the judge sees it

1. **Choose.** `/try` keeps the "Be the replacement" card. When phone mode is on (§6), the card offers two ways to play:
   - **"Type"**: text mode, unchanged.
   - **"Call my phone"**: opens a short form with:
     - the access code;
     - the phone number;
     - a country picker, defaulting to the first allowed country;
     - one checkbox: "This is my phone, and I agree to get one call from Covered now."
2. **Start.** Pressing Start checks, in order:
   - the access code;
   - the number and its country;
   - the limits (§5).

   A refusal says why in plain words and names the setting that would change it only when that helps the judge, for example "Phone mode is limited to 2 calls per number per day." The words never include the number itself. On success the page opens `/try/:runId` as text mode does.
3. **The race.** Covered calls Minh, Grace and Rosa in the same wave, as the engine always does.
   - **The judge's phone rings** (caller ID: the agency's Twilio number). The left panel says "Covered is calling your phone" instead of the text chat's Answer button.
   - **The judge answers.** Once AMD says a person is there (`human`, `unknown`, or no verdict by the fallback), Covered speaks. Its first sentence is: "Hi, this is the Covered demo call you asked for: you're Minh, a caregiver." Then it gives the normal candidate offer, word for word as on any candidate call.
   - **The conversation** is by voice. Each turn, Covered's and the judge's, appears on the page as it happens, from the same `attempt.turn` events the Board draws. The page has no text input during a phone run.
   - **The coach line** works as in text mode (`web/src/tryit/coach.ts`). It reads only the Board, so it does not care whether the turns were typed or spoken.
   - **Rosa declines and Grace's voicemail picks up.** Both are scripted, as in text mode.
4. **The end.**
   - **The judge says yes:** they are booked through the real booking. The Board snaps to Covered. The address is spoken only after `accept_shift` returns `won`.
   - **The judge says no, does not answer, or a voicemail picks up:** Covered moves on and escalates to Dana, as in text mode.
   - **Hanging up** ends the leg. The run then finishes as a text run does: the campaign is settled and every lane has ended.
   - **The time limit** (`TRY_RUN_MAX_MINUTES`) and the spending limit (§5) end the run. When either one fires, Covered hangs up the call.
   - **Follow-ups** (family, Dana, callbacks) are never planned or placed in any Try it run, phone or text.
5. **The receipt.** `/r/:runId` shows the same run with "Phone mode: Covered called the judge's phone". The turns are the transcript ConversationRelay gave, and they are kept for 7 days, like a text run's. The number is never shown.

## 3. How it works

### 3.1 Starting a phone run
- `POST /api/try/runs` takes an optional `phone` part: `{ accessCode, number, country, consent: true }`. Without it, it creates a text run, exactly as today.
- **Mode guard.** Phone mode exists only when `TELEPHONY=twilio` and `TRY_PHONE_ACCESS_CODE` is set. Otherwise the phone part is refused with `phone_off`, and the status route reports `phone: false`. The code itself is never sent to the browser.
- **The access code** is compared in constant time (`timingSafeEqual` over hashes of equal length). Each wrong code counts against the IP (§5).
- **The number** is parsed with `libphonenumber-js` together with the chosen country, and normalised to E.164. It must be a valid mobile or fixed-line number whose region is in `TRY_PHONE_COUNTRIES`. Premium-rate, shared-cost and toll-free types are refused. It must also not be the agency's own number (`TWILIO_PHONE_NUMBER`), and not one of the demo sandbox's `DEMO_*` phones.
- **The run.** It is created as a text run is (`RunService.create`: a judge sandbox `run_<id>`, the same seed and the same call-out). The run also gets these:
  - `mode = 'phone'` and `phone_hash` in the runs table. `phone_hash` is an HMAC of the E.164 number with `SESSION_SECRET` and is used only for the limits.
  - Minh's caregiver row in that sandbox has its `phone` set to the E.164 number, in the same transaction as the seed. The unique index is per sandbox, so the same judge can have two runs.
- Every refusal comes before anything is seeded or dialed.

### 3.2 Routing: one leg to the carrier
- `RoutingDialer` decides per attempt instead of per sandbox. The rule is a pure function of stored rows, so it gives the same answer after a restart:
  - **Twilio:** Minh's attempt in a run with `mode = 'phone'`.
  - **The judge's fake phone:** every other attempt in a judge sandbox (Rosa, Grace, Dana's wave, and every attempt of a text run).
  - **The configured dialer:** everything else, as today.
- `byAttempt` (a hang-up for a leg this process did not dial) uses the same rule. A phone leg from before a restart is therefore hung up on Twilio, never on the fake phone.
- The campaign keeps `source = "sim"`: two of its three people are scripted, and "sim" is what makes the Board say "Played by AI" for them. Minh's `playedByAi` is false, as in text mode. The run's `mode` drives the phone-mode words (§4).

### 3.3 The judge's call
- **Dialing.** Minh's leg is dialed by the existing `TwilioDialer`. It uses AMD, the signed status callbacks and the signed outbound TwiML route, which already serves any sandbox's leg (`src/telephony/outbound.ts`).
- **Answered by a person.** The coordinator's `onAnswered` sends it to a dedicated `LaneHub`, the phone-run hub. That hub is built like the live candidate hub: the same `candidateKit`, voice and opening rules. The only difference is the first sentence in §2.3, which this hub adds in front of the normal candidate offer.
- **Answered by a machine.** The phone-run hub's `leaveMessage` hangs up instead of speaking, so no message is left on a judge's voicemail and no callback is asked for. If the judge calls back, they reach the normal unknown-caller path.
- **Metering.** The leg is metered like any live leg, from the status callbacks at `TWILIO_PRICE_PER_MIN_USD` plus `TWILIO_AMD_PRICE_USD`. The cost goes to the run's campaign and the day's total.
- **Turns.** The relay session records turns as on any call: the `calls` row has role `candidate`, direction `outbound`, and the real `CallSid`. The page and the receipt read these turns.

### 3.4 Ending, and restarts
- **Normal end.** The run ends through the existing `RunService` paths: finished, time limit, spend limit, or dropped. Ending hangs up whatever is still up through the router, which sends Minh's phone leg to Twilio (§3.2).
- **Restart.** When the server starts, a phone run that was still live ends `dropped`, as a text run does. Its Twilio leg, if Twilio still has it up, is hung up through the router.
- **Spending limit.** For a phone run the limit is checked after every recorded usage, LLM or Twilio, not only when the judge sends a message. Phone runs have no `say()` route.

### 3.5 The number's life
- **Where it is kept.** It lives in one place: Minh's `caregivers.phone` in the run's sandbox, and only while the run is live. When the run ends for any reason, the number is overwritten with that sandbox's fictional seed number in the same step that marks the run ended. The 7-day purge removes the sandbox as it does today.
- **Hash for the limits.** The runs table keeps only `phone_hash`, for the per-number limit. It is dropped with the run row at the purge.
- **What leaves the server.** No log line, event payload, API response, receipt or SSE frame contains the number. Logs use `maskPhone` at most, and the existing Twilio dialer already logs only its error codes. Outgoing turn text goes through `maskPhonesInText`, so a judge who reads their number aloud does not have it published on the receipt.

## 4. Surfaces and words

All new strings live in `web/src/tryit/words.ts`.
- **`/try` card:**
  - Two choices, "Type" and "Call my phone". "Call my phone" is hidden when the status route says `phone: false`.
  - Phone fine print: "Phone mode: Covered calls the number you give, once, now. Rosa and Grace are played by AI. Your number is used for this call only and erased when the run ends. The run's words are kept for 7 days, and anyone with its link can read them."
- **`/try/:runId` in phone mode:**
  - The panel says "Covered is calling your phone", then "On the call", then "Call ended".
  - The page has no text box and no quick replies. Turns appear as they arrive.
  - The mode line: "Phone mode: Covered called your phone".
- **`/r/:runId`:** "Phone mode: Covered called the judge's phone".
- **Refusals** in plain words, one per reason:
  - `phone_off`;
  - `bad_code`;
  - `code_tries`;
  - `bad_number`;
  - `country`;
  - `number_limit`;
  - `phone_daily_limit`;
  - plus the existing `daily_budget`, `ip_limit` and `busy`.
- **Accessibility and budgets.** The UI honesty rules and the existing gates apply unchanged:
  - axe is clean on the new states;
  - Lighthouse thresholds are loosened nowhere;
  - `web:size` stays within budget;
  - untrusted text goes through `UntrustedText`.

## 5. Limits and money

All limits are checked before anything is seeded or dialed. All of them are stored in the database, so they survive restarts. Each day starts at midnight UTC, as in text mode (ruling R24 of the text spec).

| Limit | Setting | Default |
|---|---|---|
| Wrong access codes per IP per day | `TRY_PHONE_CODE_TRIES_PER_IP_PER_DAY` | 5 |
| Phone runs per number per day | `TRY_PHONE_CALLS_PER_NUMBER_PER_DAY` | 2 |
| Phone runs per day, all numbers | `TRY_PHONE_CALLS_PER_DAY` | 10 |
| Runs per IP per day (text and phone together) | `TRY_RUNS_PER_IP_PER_DAY` (existing) | 3 |
| Runs at once | `TRY_RUNS_AT_ONCE` (existing) | 5 |
| Length of a run | `TRY_RUN_MAX_MINUTES` (existing) | 5 |
| Spend of one run (LLM and Twilio) | `TRY_RUN_LLM_CAP_USD` (existing; measured on the campaign's whole spend, which already includes `twilio_est`) | 0.75 |
| Spend of the day | `DAILY_SPEND_CEILING_USD` (existing) | 5 |

- **Where wrong codes are counted.** In a small table, `tryit_phone_refusals (ip_hash, at)`. It holds hashes only and is purged with the runs.
- **Configured worst case for one phone run.** The configured prices are estimates, not measured bills:
  - 5 minutes at the default `TWILIO_PRICE_PER_MIN_USD` (0.084) plus one AMD (0.0075) is about $0.43 of Twilio;
  - the run's spend limit of $0.75 caps Twilio and LLM together;
  - the daily ceiling stops new runs before the day passes $5.
- **The owner's second fence.** Twilio's own Geo Permissions should allow only the countries in `TRY_PHONE_COUNTRIES` (§9).

## 6. Settings (`.env.example`, `src/config.ts`)

- `TRY_PHONE_ACCESS_CODE`: optional, at least 12 characters when set. Unset or empty means phone mode is off. It is never logged, never sent to the browser, and `liveConfigProblems` names it but never its value.
- `TRY_PHONE_COUNTRIES`: a comma-separated list of ISO 3166 region codes. Default `US,CA`. Each entry is checked at start, and an unknown code refuses to start.
- `TRY_PHONE_CODE_TRIES_PER_IP_PER_DAY`, `TRY_PHONE_CALLS_PER_NUMBER_PER_DAY`, `TRY_PHONE_CALLS_PER_DAY`: integers ≥ 0, with the defaults from §5. Zero turns that path off.

## 7. Testing

Every test runs in the normal `npm test` and needs no network. The Twilio side uses `fake-twilio-rest`.
- **Routing.** In a phone run, the fake REST sees one `calls.create`, for Minh, `to` = the judge's number. Rosa's and Grace's legs ring on the fake phone, and a text run still creates no REST call. After a simulated restart, hanging up the phone leg reaches the REST seam, not the fake phone.
- **The call.**
  - A human answer on Minh's leg opens the candidate session through the phone-run hub. The first sentence is the demo line, and the offer follows it.
  - A machine verdict leaves no message, and the leg is hung up.
  - `accept_shift` books Minh through the real booking, and the run finishes.
- **Refusals.** One test per refusal in §4: a wrong code, a missing code, phone mode off (fake telephony, or no code), a bad number, a premium-rate number, a country not on the list, the agency's own number, and each limit at and past its value. Every refusal leaves no sandbox, no run row, and no REST call.
- **The number's life.**
  - The number is gone from `caregivers` after each way a run can end: finished, time limit, spend limit, dropped at restart.
  - A search of the captured logs, the event rows, the run's API responses, the SSE frames and the receipt finds neither the number nor its digits.
  - A turn whose text contains the number is masked on the receipt.
- **Spend.** A phone run whose Twilio and LLM usage passes `TRY_RUN_LLM_CAP_USD` ends `spend_cap` and its leg is hung up. A run that would pass the daily ceiling is refused.
- **Config.** `TRY_PHONE_*` values are accepted and rejected as specified, and the access code is never echoed in an error.
- **Web.**
  - Unit tests for the phone form, the refusal words and the phone-mode panel states.
  - A Playwright e2e against the fake server checks that the "Call my phone" choice is hidden when phone mode is off, which is all the fake server can show.
  - axe runs on the form and on a phone run's page, driven by injected events.
- **Live, once.** After deploy, the owner starts one phone run to their own phone. It is recorded in the runbook as done, with the date, and never assumed.

## 8. Out of this piece
- **The judge dialing in** as Lan ("Call in sick" by phone). It remains a later card.
- **AI-written words for Rosa and Grace**, and real calls to them.
- **Phone mode on the fake server**, which has no carrier. The fake server only shows that the choice is hidden.
- **SMS**, for codes, receipts or anything else. This follows the owner's standing no-SMS constraint.
- **Showing measured timings for the real leg.** A "sim" campaign's tool lines say "simulated, not timed". Splitting that line per lane is a later refinement.

## 9. Owner steps before phone mode can be used live

These are the owner's own steps. An agent never does them, and never types a secret or a number into `.env`.
1. Finish the Twilio account steps: the ID check, the upgrade, and a number. A trial account can call only numbers verified on it.
2. In Twilio's console, set Geo Permissions to only the countries in `TRY_PHONE_COUNTRIES`, plus any the owner adds for their own test.
3. Set `TELEPHONY=twilio`, the existing live settings, `TRY_PHONE_ACCESS_CODE` and, if wanted, `TRY_PHONE_COUNTRIES` in `/srv/covered/.env`. Then approve a deploy.
4. Run one phone run to their own phone (§7, live), and put the code in Devpost's testing instructions.

## 10. Rulings (decision: why; cost if wrong)

1. **Covered calls the judge, not the reverse** (owner's pick). The judge sees the Board while talking, and the engine's parallel race is visible. *Cost:* a public page can place calls, so §3.1 and §5 carry the abuse controls.
2. **Only Minh's leg is real.** One real leg is enough to show the voice path, and nobody else is a real person. *Cost:* Rosa's and Grace's words never vary.
3. **Routing per attempt, as a pure function of stored rows.** It gives the same answer after a restart, so a real leg can never be "hung up" on the fake phone. *Cost:* the router reads the run's mode for each decision it has not cached.
4. **A dedicated phone-run hub that leaves no voicemail.** A message would ask a judge to call back a line that does not know them. *Cost:* a judge who misses the call sees only "No answer" on the Board.
5. **One demo sentence before the normal offer.** It identifies a call the judge asked for, and the rest stays word for word what caregivers hear. *Cost:* the opening is a little longer than on a real call.
6. **`libphonenumber-js` for numbers, countries and number types.** Its metadata is maintained, and a hand-written NANP check would miss Caribbean numbers that share +1 with the US. *Cost:* one new runtime dependency (MIT), used on the server only.
7. **The number is kept only while the run is live, plus an HMAC for the limits.** This is the least that makes the call and the per-number limit work. *Cost:* the owner cannot look up who tried phone mode, by design.
8. **The campaign stays `source = "sim"`.** The Board already says "Played by AI" per lane only for "sim", and two of the three are scripted. *Cost:* the real leg's tool timings read "simulated, not timed" until §8's refinement.
9. **One spend limit per run: `TRY_RUN_LLM_CAP_USD`, on the campaign's whole spend.** `Repo.campaignSpend` already adds `twilio_est` and `llm_est`, so the limit covers the call's minutes once it is also checked after each recorded usage (§3.4). *Cost:* the setting's name says LLM. Renaming it is left to a later clean-up so that existing `.env` files keep working.
