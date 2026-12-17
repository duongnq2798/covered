# Plan 2b live run: runbook (needs the owner's approval before step 1)

Every step below spends money or changes a live system. Nothing here runs without the owner's explicit yes, given for this run. As of this writing, no real replacement call has been placed, there is no public number, and nothing is deployed.

## Before asking
- [ ] `npm run typecheck && npm test` passes on `feat/plan-2b`, and `test/integration/fake-twilio.test.ts` passes.
- [ ] `npm run eval` passes, including every relay scenario (dtmf, per-kind voicemail wording, family, scheduler voice approval, spend ceiling, AMD gate).
- [ ] The estimate for this run is written down. A sensible ceiling is 10 calls of up to 3 minutes:
      10 × 3 × $0.084 + 10 × $0.0075 ≈ $2.60 Twilio (prices read 2026-12-10, see `.env.example`), plus model tokens, estimated at about $0.50.
      `DAILY_SPEND_CEILING_USD=5` stops new waves past the day's estimate; follow-up calls are counted but never blocked.

## Real phones for the demo people (closed 2026-12-13)
The demo sandbox is synthetic: every person has a fictional `+1555010xxxx` number that Twilio cannot reach. For a live run the owner writes their own phones into `/srv/covered/.env` themselves (an agent never types them), one setting per person, each a different number in E.164:

| Setting | Person | Role in the run |
|---|---|---|
| `DEMO_CALLER_PHONE` | Lan | Calls in sick (the inbound call comes from this phone) |
| `DEMO_PHONE_MINH` | Minh | First wave; says yes |
| `DEMO_PHONE_ROSA` | Rosa | First wave; keeps talking, then hears the closing line |
| `DEMO_PHONE_GRACE` | Grace | First wave; let it go to voicemail |
| `DEMO_PHONE_DANA` | Dana | The scheduler, called only when the shift needs a decision |
| `DEMO_PHONE_SOFIA` | Sofia | The family contact, called once the shift is covered |

- Every boot puts these on the demo sandbox (`db/demo-phones.ts`); an empty setting puts the fictional number back, so the sandbox always matches `.env`. Try it's copies of the agency are never touched.
- The boot log line "demo people on real phones" lists the names, never a number. Check it with `ssh ledgerline-vps 'cd /srv/covered && docker compose logs app | grep "demo people"'`.
- The server refuses to start when two settings share a number, or one is the Twilio number, and names the settings.
- After editing `.env`, `docker compose up -d` (in `/srv/covered`) recreates the app with the new settings. Only when no campaign is open.
- Phones outside the US: Twilio must allow calls to that country (Console → Voice → Settings → Geo permissions), and the per-minute price there is higher than US calls. Set `TWILIO_PRICE_PER_MIN_USD` to the real rate for that country, read from Twilio's pricing page, so the spend estimate and the daily ceiling stay honest.
- Only Minh, Rosa and Grace have real phones among the caregivers. If all three say no, a second wave dials fictional numbers: Twilio refuses to create those calls, so nobody else is reached. Plan the run so someone in the first wave says yes.

## What the owner approves (one message, all items listed)
1. Twilio: the account upgrade, the credit code or spend for this run, and the number in use (a number purchase only if named).
2. Deploying to the owner's VPS (`deploy/vps/README.md`) with `TELEPHONY=twilio` set explicitly (any other value keeps outbound calls simulated). Secrets are written by the owner into `/srv/covered/.env`; they are never typed by an agent.
3. Which real phones are called: the owner's own phones only, set as `DEMO_CALLER_PHONE` and `DEMO_PHONE_*` (see above), and for phones outside the US, the country and its per-minute price.
4. `VOICE_MODEL` (default: same as `LLM_MODEL`, which stays `claude-opus-5-5`).

## Run (after approval)
1. `ssh ledgerline-vps 'cut -d= -f1 /srv/covered/.env'` shows `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` and `ANTHROPIC_API_KEY` and `SESSION_SECRET` (names only). `SESSION_SECRET` is required: production refuses to start without it (staff sign-in sessions). The owner generates it locally with `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` and writes it into `/srv/covered/.env` themselves; it is never printed, committed or typed by an agent.
2. Deploy only when no campaign is open: a restart drops calls in progress and the new process cannot hang up the old one's legs. The log line "Covered is listening" shows `telephony: "twilio"`. A missing or unsafe setting stops the boot and names the setting, never its value.
3. Check that `request.ip` in the request logs is the caller's address, not Caddy's. If it is Caddy's, the proxy hop count is wrong and rate limits must be fixed before going further.
4. In the Twilio console, the number's Voice webhook is `POST https://<app>/twiml/inbound`.
5. Plan 1 Task 13, steps 2–5, again on this build:
   - (2) Call the number from Lan's phone, report sick and ask for a callback.
   - (3) Answer Minh's phone and say yes. Let Grace's go to voicemail. Answer Rosa's and keep talking.
   - (4) Check that Grace's voicemail names no client, caregiver or shift; that Rosa hears the whole closing line and then the call ends; that the family phone gets the family call; and that Lan gets the callback.
   - (5) Open the Board and the `/status` page. The run shows "live", the spend estimate has moved, and the last real call time is now.
6. Run 10 calls in all (spread over 2–3 runs) and fill in `reports/CONVERSATION_TESTS.md`, failures included.
7. Latency: `npm run report:latency` on the server's database. Record the p50 and p95 of turn latency from real calls only.

## First owner (once per agency, after the deploy, before opening the Board)
Nobody can sign in until an agency has its first owner, and only the server can make that person: later invites come from an owner in the app. The owner runs, from their own machine:

```
ssh -t ledgerline-vps docker exec -it covered-app node /app/dist/src/staff/cli.js --sandbox demo --name <first name>
```

- It prints a one-time sign-up link that expires after 24 h. The owner opens it and makes a passkey. The link is a credential: do not paste it into chat, a ticket or a log.
- `--role scheduler` makes a scheduler instead of an owner. `--recover <staffId>` sends an existing person a new-passkey link with their own name and role, and refuses a disabled person.
- The command reads `DB_PATH`, `PUBLIC_BASE_URL` and `SESSION_SECRET` from the container. If it stops with a `SESSION_SECRET` message, the secret is not set on the app: set it first (Run, step 1).
- The link must start with the public `https://<app>` address. Passkeys are bound to that host name, so a passkey made on another host (a local or ngrok URL, which changes) does not work here.
- Locally the same command is `npm run staff:invite -- --sandbox demo --name <first name>`.

## Try it phone mode (owner steps)

Phone mode lets a judge enter an access code and a US or Canadian number, and Covered calls that phone once as Minh. It has been live since 2026-12-13. These are the steps that turned it on. An agent never types a secret into `.env`: the owner pastes `TWILIO_AUTH_TOKEN` themself. The access code is generated on the VPS and never printed; the owner reads it there.

1. Finish the Twilio account steps: the ID check, the upgrade, and a number. A trial account can call only numbers verified on it.
2. In Twilio's console, set Geo Permissions to only the countries in `TRY_PHONE_COUNTRIES` (default `US,CA`), plus any the owner adds for their own test.
3. In `/srv/covered/.env`, set `TELEPHONY=twilio`, the existing live settings and `TRY_PHONE_ACCESS_CODE` (at least 12 characters; `[OWNER: the code]`). `TRY_PHONE_COUNTRIES` is optional. Then approve a deploy.
4. Run one phone run to a phone the owner can answer, and put the code in Devpost's testing instructions.
   - Use a phone that is not set in any `DEMO_*` setting (`DEMO_CALLER_PHONE`, `DEMO_PHONE_*`) and is not `TWILIO_PHONE_NUMBER`. Phone mode refuses those numbers with "That number can't be called".
   - If that phone is outside the US and Canada, add its region to `TRY_PHONE_COUNTRIES` and to Twilio's Geo Permissions for the test only, then remove it from both after the run.
   - `TRY_PHONE_COUNTRIES` and Twilio's Geo Permissions must always list the same countries.

Limits, all per day from midnight UTC and kept in the database (so they survive restarts): `TRY_PHONE_CODE_TRIES_PER_IP_PER_DAY` (5 wrong codes per IP), `TRY_PHONE_CALLS_PER_NUMBER_PER_DAY` (2), `TRY_PHONE_CALLS_PER_DAY` (10, all numbers). One number can be in only one live run at a time. The text-mode limits also apply to phone runs: `TRY_RUNS_PER_IP_PER_DAY`, `TRY_RUNS_AT_ONCE`, `TRY_RUN_MAX_MINUTES`, `TRY_RUN_LLM_CAP_USD` and `DAILY_SPEND_CEILING_USD`.

- **The configured worst case for one day.** With the defaults in `src/config.ts`, the day can reach about $8.75 of estimated spend, not $5. The daily ceiling (`DAILY_SPEND_CEILING_USD`, $5) is checked only when a run starts, and a live phone call is not counted until it ends. So up to 5 runs can start just under $5 (`TRY_RUNS_AT_ONCE`), and each one stops near its own cap of $0.75 (`TRY_RUN_LLM_CAP_USD`): $5 + 5 × $0.75 = $8.75. A run can pass its cap by one Claude turn, the turn whose usage is checked last. These are estimates from the configured prices (`TWILIO_PRICE_PER_MIN_USD`, `TWILIO_AMD_PRICE_USD`, `LLM_PRICE_*`), not Twilio's or Anthropic's bills.

- **Log check.** After the run: `docker logs covered-app | grep "twilio"`. The logs show only codes, never phone numbers.
- **Hard cap on one call.** The Twilio call `timeLimit` (300 s) ends any single call, whatever else fails.
- **Turning phone mode off.** Clear `TRY_PHONE_ACCESS_CODE` in `/srv/covered/.env` and run `docker compose up -d`, with no phone run open.

Live phone run: 2026-12-13, to the owner's Vietnamese mobile.
- Setup: Twilio number +18659142431 (US local, $1.15/month). Geo Permissions already allowed US/Canada and Vietnam on this account (low risk), so nothing changed there. For the test only, `.env` got `TRY_PHONE_COUNTRIES=US,CA,VN` and `TWILIO_PRICE_PER_MIN_USD=0.265` ($0.195/min to Vietnam + $0.07 ConversationRelay); both were removed right after.
- Result: the phone rang from the Twilio number; the owner answered, heard the call through and said yes; the page showed "Covered by Minh" and "Booked automatically on the first yes"; the receipt link appeared once the run ended.
- Checks: the logs show the number only as `***` plus its last 4 digits; in the database, after the run, Minh's phone is the fictional seed number again, the run's calls row holds no number, and only the number's hash stays for the per-number limit. `/api/status` showed 2 turns, p50 latency 651 ms, and an estimated $0.31 for the day ($0.27 Twilio, $0.04 Claude), an estimate, not Twilio's bill.
- Left as is: Vietnam stays allowed in Geo Permissions (it was on before the test); the app itself calls only `TRY_PHONE_COUNTRIES` (US, CA). The number's inbound Voice webhook is not set.

## Stop conditions
- Any call says "booked", "covered" or "taken" before a booking, gives an address before acceptance, or tells the family why: stop and file the transcript.
- Any call fails to say it is the AI scheduling line in its first sentence, or a voicemail names a client, caregiver or shift: stop.
- The spend estimate passes $5, or Twilio's own usage page disagrees with it by more than 20%: stop.
- Any webhook answers 403 for a real Twilio request: stop. The signature or the base URL is wrong.

## After
- Set `TELEPHONY=fake` again unless the owner says to keep live calls on.
- Write the results into `reports/CONVERSATION_TESTS.md` and the latency numbers into the PR description. Report only what the calls actually did.
