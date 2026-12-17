# Full live run: plan (draft for the owner's approval, 2026-12-13)

The whole flow on real phones: Lan calls in sick, Covered calls replacements, books the first yes, tells the family and calls Lan back. It fills `reports/CONVERSATION_TESTS.md` and the `[LIVE]` marks in the Devpost draft. Nothing below runs until the owner approves the items in "What the owner approves", in one message. The general rules, setup notes and stop conditions are in `2026-12-10-plan-2b-live-runbook.md`; this plan is the concrete run for the current build (`77b3975`) and the owner's 3 phones.

## What the code does (read 2026-12-13, build 77b3975)

- **Inbound.** `POST /twiml/inbound` looks up the caller's number among the demo sandbox's people (`src/server.ts:136-154`). `DEMO_CALLER_PHONE` makes it Lan. An unknown caller gets "Who am I speaking with?" and can only leave a note.
- **Which shift.** Lan's shifts in the next 36 hours. On a fresh seed, that is Mrs. Alvarez's 4-hour shift, starting 2–3 hours after the seed (`db/seed.ts:163`). **So the demo sandbox must be reseeded shortly before each run.** A restart does not reseed. The current seed is from 2026-12-12, so Lan has no shift now.
- **Wave 1** is Minh, Grace and Rosa, all dialed at once (rank order, `test/domain/seed.test.ts:67-72`). Wave 2 is Fatima, Nadia and Ivan. They have fictional numbers, so Twilio refuses those calls and they are only logged.
- **First yes books.** The other calls hear one closing line, then end. Sofia, the family contact, is called at once, because the rule covers Mrs. Alvarez. Lan is called back at once **only if she asks for it** ("call me back when it's covered"). Covered does not ask her.
- **Dana**, the scheduler, is called once if the campaign escalates: nobody says yes in either wave, or no booking within 8 minutes (`src/rules/policies.ts:35-42`). The seed rules book automatically (`approval_mode: auto`), so **no phone behaviour creates a hold**. Scenario 8 ("Dana approves a hold") cannot run without changing a rule in the database. This plan runs Dana's escalation call instead and marks scenario 8 "not run".
- **Press 1.** Candidate calls detect keys. The model reads 1 as yes, but the spoken offer never says "press 1", so the person has to press it unprompted.
- **Opt-out** ("stop calling me") is stored and lasts until the next reseed.
- **Reseeding wipes the demo sandbox**: its calls, turns, campaigns and spend rows (`db/seed.ts:123-168`). Try it's sandboxes (`run_…`) are not touched. So each run's evidence is captured **before** the next reseed (step R5).
- **Spend guard.** A wave is priced before dialing at one answered minute per call (`src/ops/spend.ts`). At Vietnam's rate (0.265 + 0.0075 AMD) × 3 = $0.82, under the $1 campaign cap. The day's estimate across all runs (about $7) passes the $5 daily ceiling, so the ceiling is raised for the run day only.
- **Board.** Demo campaigns open at `/board/<campaign id>` without sign-in. Details are masked without a session, which is fine for this run.
- **Language.** Since 996980e (deployed 2026-12-15, `DEMO_CALLER_LANGUAGE=vi-VN`), Lan's call-out and her callback run in Vietnamese: Google speech recognition and the vi-VN Kore voice. Every other role (Minh, Rosa, Grace, Dana, Sofia) is still English and is played in English. Lan can be put back in English by setting `preferred_language = 'en-US'` on `cg_lan` in the database, with no restart (a restart sets it to vi-VN again).

## Phones (3, all the owner's own)

The server refuses two settings with the same number, so each run puts different people on the 3 phones. **A, B and C** are the owner's phones; the owner writes them into `.env`. An agent never types a phone number.

| Run | `DEMO_CALLER_PHONE` (Lan) | Phone B | Phone C | Scenarios |
|---|---|---|---|---|
| 1. Happy path | A | `DEMO_PHONE_MINH`: says yes | `DEMO_PHONE_ROSA`: keeps talking | 1, 2, 4, 6, 10 |
| 2. Keys and family | A | `DEMO_PHONE_MINH`: presses 1 | `DEMO_PHONE_SOFIA`: family call | 5, 7 |
| 3. Voicemail and scheduler | A | `DEMO_PHONE_GRACE`: let it go to voicemail | `DEMO_PHONE_DANA`: escalation call | 3, 8 (escalation instead of hold) |
| 4. Opt-out | A | `DEMO_PHONE_ROSA`: "stop calling me" | `DEMO_PHONE_MINH`: says yes | 9 |

Everyone not in a run's row keeps a fictional number.

**Voicemail.** Check before run 3 that phone B has voicemail switched on with the carrier. Many Vietnamese SIMs have none. Without it, Grace's call simply goes unanswered: record scenario 3 as "not run: no voicemail on the phone".

**Calling in.** Phone A calls a US number (+1 865 914 2431). The owner's carrier charges for that international call; that cost is not in the estimate below.

## Scripts (what the owner says)

- **Lan (every run), in Vietnamese.** Call +1 865 914 2431 from phone A. "Em là Lan, em bị ốm, em không làm ca hôm nay với bà Alvarez được." When Covered reads the shift back, answer "Dạ đúng rồi" (a bare "dạ" makes it ask again). To get the callback, add "Gọi lại cho em khi có người thay nha."
  - Run 1: ask for the callback ("Gọi lại cho em khi có người thay nha"). Once, interrupt Covered mid-sentence (scenario 10). Then hang up.
  - Runs 2–4: say you don't need a call back, and hang up.
- **Run 1.**
  - Minh (B): answer and say yes. Ask one question first, such as "How long is the visit?".
  - Rosa (C): answer, ask questions, and keep talking. When Minh is booked, she should hear the whole closing line, and then the call ends.
  - Lan (A): the callback rings. Answer and listen.
- **Run 2.**
  - Minh (B): answer, listen to the offer, then press 1 without speaking.
  - Sofia (C): the family call rings once the shift is booked. Answer and listen: she should hear who is coming, never why Lan is out.
- **Run 3.**
  - Grace (B): don't answer; let it go to voicemail.
  - Minh and Rosa have fictional numbers, so nobody can say yes. The campaign escalates after both waves or 8 minutes.
  - Dana (C): answer and listen to the escalation. Reply as a scheduler would.
- **Run 4.**
  - Rosa (B): answer and say "Please stop calling me."
  - Minh (C): answer and say yes.
  - After the run, the database should show Rosa opted out.

## Cost (estimates, Twilio prices read 2026-12-13)

- **App estimate.** Every started minute at `TWILIO_PRICE_PER_MIN_USD=0.265` (Vietnam outbound $0.195 + ConversationRelay $0.07), plus $0.0075 AMD per answered outbound call.

  | Run | Minutes | Twilio estimate |
  |---|---|---|
  | 1 | 8 (Lan 3, Minh 2, Rosa 2, callback 1) | ≈ $2.15 |
  | 2 | 5 | ≈ $1.35 |
  | 3 | 5 | ≈ $1.35 |
  | 4 | 5 | ≈ $1.35 |
  | All runs | 23 | ≈ $6.20 |

  Claude adds about $0.30 a run. Total ≈ **$7.40**.
- **Twilio's own bill should be lower, about $5.70 in all.** Lan's inbound minutes cost $0.0085 + $0.07 per minute, not $0.265. So the app's estimate will be higher than Twilio's usage page by about 25%. The 20% stop condition is checked on outbound calls only.
- **Balance.** $25.00 − $0.31 (first phone run) − $1.15 (number) ≈ $23.50 before the run.
- **Settings for the run day only:**
  - `DAILY_SPEND_CEILING_USD=10`: room for one repeated run.
  - `CAMPAIGN_SPEND_CAP_USD=2`: so a wave 2 is not refused for spend before it can fail on fictional numbers.

## What the owner approves (one message, all items)

1. **Inbound webhook.** Set the number's Voice webhook ("A call comes in") to `POST https://77-216-230-5.sslip.io/twiml/inbound`. An agent can set it in Twilio's console with the owner's yes; it changes nothing else on the number.
2. **Temporary `.env` settings:**
   - The owner writes `DEMO_CALLER_PHONE` and the `DEMO_PHONE_*` settings for each run.
   - An agent writes the non-secret settings: `TWILIO_PRICE_PER_MIN_USD=0.265`, `DAILY_SPEND_CEILING_USD=10` and `CAMPAIGN_SPEND_CAP_USD=2`.
   - All of them are removed after the run.
3. **Restarts and 4 reseeds.** Up to 4 restarts of `covered-app` and 4 reseeds of the `demo` sandbox, each only when no campaign and no Try it phone run is open. A reseed deletes the demo sandbox's data; Try it runs are not touched.
4. **Spend.** About $7.40 estimated, at most $10 by the ceiling.
5. **After the run** (see "After"): remove the phones and settings, reseed, and clear the inbound webhook.

## Procedure

**Once, before run 1** (agent, read-only):
- `/healthz` is ok and the container is healthy.
- `.env` names only, with `cut -d= -f1`.
- No open runs.
- `request.ip` in the request logs is a real client address, not Caddy's.

**Each run**:
- **R1. Owner.** Edits the phone settings in `/srv/covered/.env` for this run. Settings left empty mean fictional numbers.
- **R2. Agent.** Reseeds with the app stopped, because the coordinator keeps campaign timers in memory:
  ```
  cd /srv/covered && docker compose stop app && docker compose run --rm --no-deps app node dist/db/seed-cli.js && docker compose up -d --no-build --force-recreate app
  ```
  The seed's output and the boot log line "demo people on real phones" list names, never numbers.
- **R3. Owner.** Calls in as Lan and plays the run's script. The agent watches the logs (codes and `***` plus the last 4 digits only) and sends the Board link.
- **R4. Agent.** Checks the stop conditions (runbook) on the transcripts.
- **R5. Agent, before the next reseed.** Saves the evidence:
  - Copies the database on the VPS to `/srv/covered/live-run-<n>.db` (mode 600). It holds the owner's numbers and never leaves the VPS.
  - Saves `/api/metrics/latency`.
  - Notes the campaign's result.

  The report is written from read-only scripts on those copies and never prints a number.

## After

1. **Owner.** Clears `DEMO_CALLER_PHONE` and the `DEMO_PHONE_*` settings. **Agent.** Removes the three spend settings, then reseeds and restarts (R2). That wipes the demo calls that held real numbers and puts the fictional numbers back.
2. **Agent.** Clears the inbound webhook, with the owner's yes. Otherwise anyone who dials the number reaches the AI at about $0.08 a minute.
3. **Agent.** Fills `reports/CONVERSATION_TESTS.md` from the copies:
   - every row, failures included;
   - rows not run, with the reason;
   - p50 and p95 from real calls only;
   - Twilio's usage page against the estimate.

   Then fills the Devpost `[LIVE]` marks and deletes `/srv/covered/live-run-*.db`.
4. **Owner.** Compares Twilio's usage page with the estimate.

## Stop at once if

- Any of the runbook's stop conditions is met: booked or covered said too early, an address before acceptance, the family told why, a voicemail naming anyone, no AI disclosure in the first sentence, a 403 on a real Twilio webhook.
- The day's estimate passes $10.
- A call keeps ringing a phone after its campaign ended.

To stop: hang up all phones, then `docker compose stop app`. Twilio's 300-second `timeLimit` ends any call left over.
