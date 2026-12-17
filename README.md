# Covered

**One call. Shift covered.** Covered is a phone line for home-care agencies. When a caregiver calls in sick, a voice agent built on Twilio ConversationRelay and Claude takes the call. It phones the best-matched replacements at the same time, books the first one who says yes, tells the family, and calls the caregiver back. A live Board shows every step as it happens.

Built for the Twilio Voice AI Hackathon, Track 1 (The Voice AI Agent).

> **Status, honestly.** Every run so far is simulated, and every screen that shows one says "Simulated run". The real-call code (Twilio Calls API, answering-machine detection, ConversationRelay) is built and tested against a fake Twilio, but no real replacement call has been placed yet and there is no public phone number yet. Try it (below) uses the same agent, the same tools and the same booking as a phone call, over text.

## Try it (about 90 seconds, no sign-up)

Open **https://77-216-230-5.sslip.io/try** and press Start.

1. Lan, a caregiver, calls in sick. Her call-out starts the run.
2. Covered calls three caregivers at once: you are **Minh**. Rosa (played by AI) says no, and Grace's voicemail picks up.
3. Answer Minh's phone and type as you like: ask where the shift is, offer to come late, say yes or no.
4. Say yes and you are booked through the real booking. The Board snaps to "Covered", and only then does Covered tell you the client's address. Say no and you watch Covered move on and escalate to the scheduler.
5. At the end you get a receipt you can share: the steps in order, the transcript, and the response latency measured in your run.

This is text mode: no phone rings, and every page of a run says so. To keep the bill bounded, each address gets 3 runs a day, a run lasts at most 5 minutes and 20 messages, and a run stops taking messages after $0.75 of Claude usage.

**Phone mode** is live on the VPS since 2026-12-13. Its first live run that day called the owner's own phone: it rang, the owner answered and said yes, and the run booked Minh. The card offers "Call my phone": with an access code the owner gives out privately, a number in the US or Canada and a tick saying it is your phone, Covered calls you once as Minh. You hear Covered's greeting saying it is an AI scheduling line, then a sentence saying this is the demo call you asked for, then the shift offer. Rosa and Grace stay simulated, and the Board says so. Covered leaves no message on your voicemail. Your number is used for that one call: it is masked on every page and the receipt, and erased when the run ends.

The landing page alone (no server) is also at https://covered-gules.vercel.app.

## How a real call-out works

1. The caregiver calls the agency's Twilio number. `/twiml/inbound` connects ConversationRelay to `/relay`, and Covered takes the call-out by voice.
2. Covered ranks replacements by drive time and the agency's rules (credentials, the client's language, overtime, quiet hours) and dials the first wave through Twilio's Calls API with async answering-machine detection. Status callbacks go to `/twilio/status` and the AMD result to `/twilio/amd`, all signed and idempotent.
3. Each answered leg fetches `/twiml/outbound`, which writes the call to the database before Covered speaks. Covered introduces itself as the AI scheduling line. Nothing the other end says is acted on until AMD says it is a person (or gives no verdict in time); a machine's words are dropped, and it gets a short voicemail that names no client, caregiver or shift.
4. The first yes books the shift with a compare-and-set, so two yeses can never both win. Every other live call hears one closing line, in full, and then ends.
5. The family, the caller (if they asked) and any held caregiver are called back once each. After a restart, owed calls under 30 minutes old are still placed; older ones expire. When the shift needs a decision, the scheduler gets one call and can approve a held caregiver by voice after Covered reads the name back.

Covered places real outbound calls only when `TELEPHONY=twilio` is set. Anything else keeps every caregiver played by a scripted persona, and nothing is dialed. The server refuses to start with `TELEPHONY=twilio` when a setting real calls need is missing or unsafe, and names that setting without printing its value.

### Limits that protect the bill

| Setting | Default | What it does |
|---|---|---|
| `MAX_LIVE_LEGS` | 6 | Most calls up at once, across all campaigns |
| `DAILY_SPEND_CEILING_USD` | 5 | Before each wave, Covered prices it at one answered minute per call. If that would pass the day's estimate, the wave is not dialed and the call-out is escalated to the scheduler; calls already up finish |
| `CAMPAIGN_SPEND_CAP_USD` | 1 | The same, per campaign |
| `TRY_RUNS_PER_IP_PER_DAY` | 3 | Try it runs one address may start per day (counted from midnight UTC) |
| `TRY_RUNS_AT_ONCE` | 5 | Try it runs live at the same time, across everyone |
| `TRY_RUN_MAX_MINUTES` | 5 | Minutes before a Try it run ends on its own |
| `TRY_MESSAGES_PER_RUN` | 20 | Messages a visitor may type in one run |
| `TRY_RUN_LLM_CAP_USD` | 0.75 | Claude spend after which a run stops taking messages; a phone run ends there, its live call's cost included |
| `TRY_PHONE_ACCESS_CODE` | unset | Phone mode's access code, at least 12 characters. Phone mode is on only when this is set and `TELEPHONY=twilio` |
| `TRY_PHONE_COUNTRIES` | US,CA | Countries phone mode may call; keep it the same as Twilio's Geo Permissions |
| `TRY_PHONE_CODE_TRIES_PER_IP_PER_DAY` | 5 | Wrong access codes one address may try per day |
| `TRY_PHONE_CALLS_PER_NUMBER_PER_DAY` | 2 | Phone runs one number may get per day, and never two at once |
| `TRY_PHONE_CALLS_PER_DAY` | 10 | Phone runs per day, across everyone |

Follow-up calls (family, callback, scheduler) are counted against the estimate but never blocked by it. The `/status` page (JSON at `/api/status`) shows the day's estimated spend against the ceiling. The estimates use the prices in `.env.example`, with their sources.

## What it is built with

- **Server:** Node 22.19+, TypeScript (ESM), Fastify 5 with WebSockets, `node:sqlite`, zod. One process: the campaign coordinator's timers live in it, ConversationRelay connects to it over a WebSocket, and its SQLite file sits on a persistent disk.
- **Voice:** Twilio ConversationRelay for speech in and out, the Twilio Calls API with async AMD for outbound legs, and Claude (`claude-opus-5-5` by default, `LLM_MODEL`) for the conversation and its tools.
- **Web:** React 19 and Vite, server-rendered. The Board, the replay and the receipt all fold the same event log with one pure function (`src/shared/board-reducer.ts`), so they cannot disagree.
- **Tests:** vitest for the engine and the web app, Playwright with axe for end-to-end and accessibility, Lighthouse CI, and an offline fake Twilio for the real-call path.

| Folder | What is there |
|---|---|
| `src/coordination` | The campaign state machine: waves, holds, the race to book, wrap-ups, timers that survive a restart |
| `src/conversation`, `src/relay`, `src/llm` | The voice agent: turn engine, ConversationRelay session, prompts, the lines Covered may say |
| `src/tools` | The tools Claude can call on a call (`accept_shift`, `decline_shift`, `offer_partial`, ...) |
| `src/domain`, `src/rules` | Shifts, caregivers, bookings, and the agency's rules |
| `src/telephony` | The Twilio dialer and the fake one, behind one seam |
| `src/tryit` | Try it: runs, limits, and the judge's side of Minh's call over a text socket |
| `web/` | The landing page, the Board, the replay, Try it, the receipt, staff sign-in |
| `docs/` | Design specs, plans, and every decision made along the way |
| `deploy/vps/` | How the server runs in production (Docker Compose and Caddy) |

## Run it locally

You need Node 22.19 or later.

**Without any accounts** (simulated, nothing is dialed, no Claude calls):

```bash
npm install
npm run build && npm start
```

Then open `http://localhost:8080` (the `PORT` default) and visit `/` for the landing page, `/campaigns/cmp_demo_run/replay` for the recorded simulated run, and `/status` for service health.

`/board/:id` needs a running campaign, and `npm start` does not create one. To see the Board, run `npm run build && npm run e2e:server` (a throwaway simulated world on `http://127.0.0.1:4173`, or `E2E_PORT`), then open `/board/<id>` with an id from `/api/campaigns`.

**With Claude** (Try it and the text simulator): `cp .env.example .env`, set `ANTHROPIC_API_KEY`, then `npm run build && npm start` and open `/try`. For a text-only conversation in the terminal: `npm run sim`.

**With a phone** (the inbound line):

1. An ngrok static domain, and a Twilio account upgraded past trial (ConversationRelay does not run on trial accounts).
2. In `.env`, fill in Twilio, Anthropic and `PUBLIC_BASE_URL`.
3. `npm install && npm run seed && npm run dev`
4. `ngrok http --url=<your-domain> 8080`
5. Point your Twilio number's voice webhook to `https://<your-domain>/twiml/inbound` (POST).
6. Call the number from the phone in `DEMO_CALLER_PHONE`.

Run the offline proof before any real outbound call:

```bash
npx vitest run test/integration/fake-twilio.test.ts
npm run eval
```

## Checks

- Tests: `npm test` · Types: `npm run typecheck` · Latency report: `npm run report:latency`.
- Web quality gates, after `npm run build`: `npm run web:size` (JS budgets), `npm run e2e` (Playwright and axe, with screenshots in `reports/ui-review/screens/`) and `npm run lhci` (Lighthouse CI).
- CI (`.github/workflows/ci.yml`) runs all of them on every push and builds the container image on `main`.

On Windows, `npm run lhci` needs `CHROME_PATH` set to Playwright's headless shell, as a Windows path with backslashes: Lighthouse cannot drive the full Chromium that Playwright installs, nor an installed Google Chrome (every page served with `Cross-Origin-Opener-Policy: same-origin`, which this app sends, fails with NO_NAVSTART). After `npx playwright install chromium`, in PowerShell:

```powershell
$env:CHROME_PATH = (Get-ChildItem "$env:LOCALAPPDATA\ms-playwright\chromium_headless_shell-*\chrome-headless-shell-win64\chrome-headless-shell.exe" | Select-Object -Last 1).FullName; npm run lhci
```

Linux and CI need nothing.

## Honesty rules

These are enforced in code and tests, not only in copy:

- Nothing says booked, covered or "hears" before the data shows it. "Real calls" appears only when a run's source is exactly `live`.
- Every number on screen comes from data. Untrusted text (anything a caller said) renders only through one component that never treats it as markup.
- Covered says it is an AI in its first sentence on every call, voicemails included.
- The photos on the landing page are illustrations from Pexels. None of the people shown use Covered (credits in `docs/credits/photos.md`).

## License

MIT. See [LICENSE](LICENSE).
