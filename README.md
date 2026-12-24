<div align="center">

# Covered

**Every call-out leaves a receipt.**

A phone line for home-care agencies. When a caregiver calls in sick, Covered phones the best three replacements at once, books the first yes, tells the family, and writes down every step.

[![License: MIT](https://img.shields.io/badge/license-MIT-516F05)](LICENSE)
[![Twilio Voice AI Hackathon, Track 1](https://img.shields.io/badge/Twilio_Voice_AI_Hackathon-Track_1-121B10)](#built-for)
[![Built on ConversationRelay](https://img.shields.io/badge/Twilio-ConversationRelay-F22F46)](https://www.twilio.com/docs/voice/conversationrelay)
[![Claude](https://img.shields.io/badge/Claude-tools-D97757)](https://www.anthropic.com/claude)

[**Take the call yourself**](https://77-216-230-5.sslip.io/try) · [Watch a simulated morning](https://77-216-230-5.sslip.io/campaigns/cmp_demo_run/replay) · [Docs](https://77-216-230-5.sslip.io/docs) · [Status](https://77-216-230-5.sslip.io/status)

<img src="docs/readme/landing.jpg" alt="Covered's home page: the headline 'Every call-out leaves a receipt.' beside the receipt of a simulated run, from Lan's call-out to Minh's booking in 18 seconds." width="900" />

</div>

## Contents

- [What Covered does, in one minute](#what-covered-does-in-one-minute)
- [Try it in 90 seconds, no install](#try-it-in-90-seconds-no-install)
- [Quick start for developers](#quick-start-for-developers)
- [How it works](#how-it-works)
- [What is real today](#what-is-real-today)
- [Promises, and the tests that hold them](#promises-and-the-tests-that-hold-them)
- [Running it for real](#running-it-for-real)
- [Project map](#project-map)
- [Privacy](#privacy) · [License](#license)

## What Covered does, in one minute

**For an agency owner.** A caregiver calls at 5 a.m.: they are sick and can't make Mrs. Alvarez's 8 a.m. visit. Today a scheduler wakes up and phones people one by one. With Covered, the caregiver talks to Covered instead, and goes back to bed.

1. **It takes the call.** Covered answers, says it is an AI, and asks which shift.
2. **It picks who to call.** Everyone is checked against your rules (credentials, the client's language, overtime, quiet hours) and ranked by drive time. Anyone who needs your OK first is held, not called.
3. **It calls three people at once.** The first person who says yes is booked; only one booking can ever win. If nobody can do the whole shift, it puts part offers together: two people whose hours cover it are booked in one step, and if there is a gap Covered asks, on the call, for the missing hours. Agencies that want to approve every booking get the two offers side by side instead.
4. **It closes the loop.** The family hears who is coming, the sick caregiver hears the shift is covered, and every other call ends politely.
5. **It leaves a receipt.** Every step, every word, every time and every cent is written down, and the Board, the replay and the receipt all read that one record.

**For a judge or an engineer.** One Node.js process runs the voice agent (Twilio ConversationRelay and Claude with tools), the call-out coordinator (parallel outbound legs, answering-machine detection, a compare-and-set booking, spend gates) and the web app, on one SQLite event log.

| The replay of a simulated morning | A Try it receipt you can share |
|---|---|
| <img src="docs/readme/replay.jpg" alt="The replay of the simulated run at its end: covered by Minh, booked 18 seconds after Lan called, with every step on the right." width="440" /> | <img src="docs/readme/receipt.jpg" alt="A Try it receipt: what happened, the booking, how fast Covered answered, and the conversation." width="440" /> |

## Try it in 90 seconds, no install

Open **[Take the call yourself](https://77-216-230-5.sslip.io/try)** and press Start.

1. Lan, a caregiver, calls in sick. Her call-out starts the run.
2. Covered calls three caregivers at once. **You are Minh.** Rosa (a scripted caregiver) can only do the first half of the shift, and Grace's voicemail picks up.
3. Answer Minh's phone and type as you like: ask where the shift is, offer to come late, say yes or no.
4. Say yes and the real booking runs: the Board snaps to "Covered", and only then does Covered tell you the client's address. Offer only part of the shift, and Covered checks it against Rosa's hours: if the two cover the whole shift, you are both booked; if they leave a gap, it asks you for the missing hours. Say no and watch Covered pass it to the scheduler.
5. You get a receipt: the steps in order, the conversation, and the reply times measured in your run.

**Phone mode: call Covered.** On the Try page choose **Call Covered**: it shows the number to call (Covered's own Twilio number, read from `TWILIO_PHONE_NUMBER`).

1. Call that number from your phone. Covered answers, says it is an AI, and asks for the access code the team gives out.
2. Enter the code on your keypad and press #, or say it. You get three tries.
3. You are **Lan**, a caregiver, and you are sick. Tell Covered you can't make your shift, and say yes when it checks which one.
4. Covered calls Minh, Rosa and Grace at once. These three calls follow a script on a simulated phone, so no other phone rings; the ranking, the rules that split the shift and the booking are the live ones. Rosa can only do the first half, Grace's voicemail picks up, and Minh offers the last hour until Covered asks for the rest of the shift.
5. Stay on the line: Covered tells you who is covering which hours, reads you a six-digit receipt code, then hangs up. Type the code on the Try page to open the receipt of your call. It never calls you back and sends no texts.

Covered never stores your number, only a keyed hash of it for the limits: 2 runs per number a day and one at a time, 20 phone runs a day in all on the live line (`TRY_PHONE_CALLS_PER_DAY`, 10 by default), 5 wrong codes per number a day, and the same 5-minute and spend limits as any run. A call-in run has no live Board; its receipt opens with the code read out at the end of the call.

Why you call Covered and not the reverse: the Twilio account behind this demo was registered outside the US, and Twilio refuses its calls to +1 numbers (error 21216). Calls *to* it work. Covered can still call your phone, as Minh, in a country outside +1 that `TRY_PHONE_COUNTRIES` allows; the Try page offers **Call my phone** only then.

To keep the bill bounded: 3 runs per address a day, 5 minutes and 20 messages per run, and a run stops taking messages after $0.75 of Claude usage. The pages alone (no Try it) are also at https://covered-gules.vercel.app.

## Quick start for developers

You need **Node 22.19 or later**. No accounts are needed: everything is simulated, nothing is dialed and Claude is never called, except in the two rows below marked "with Claude", which need an Anthropic key.

```bash
git clone https://github.com/duongnq2798/covered.git && cd covered
npm install
npm run build && npm start
```

Open http://localhost:8080. Then:

| To see | Open or run |
|---|---|
| The landing page | `/` |
| The recorded simulated run | `/campaigns/cmp_demo_run/replay` |
| Service health | `/status` (JSON at `/api/status`) |
| A live Board in a throwaway world | `npm run e2e:server`, then `http://127.0.0.1:4173/board/<id>` with an id from `http://127.0.0.1:4173/api/campaigns` |
| Try it, with Claude | `cp .env.example .env`, set `ANTHROPIC_API_KEY`, restart, open `/try` |
| A text conversation in the terminal, with Claude | set `ANTHROPIC_API_KEY` in `.env` as above, then `npm run sim` |

## How it works

### Architecture

```mermaid
flowchart LR
  subgraph People
    caller(["Caregiver who is sick"])
    reps(["Replacement caregivers"])
    family(["Client's family"])
  end
  subgraph Twilio
    num["Phone number<br/>Calls API + async AMD"]
    cr["ConversationRelay<br/>speech to text, text to speech"]
  end
  subgraph Server["Covered: one Node.js process"]
    relay["Relay session<br/>one WebSocket per call"]
    agent["Turn engine<br/>Claude + tools"]
    coord["Coordinator<br/>rules, spend gate,<br/>compare-and-set booking"]
    db[("SQLite<br/>event log")]
    web["Web app<br/>Board, replay, receipt"]
  end
  claude["Claude (Anthropic)"]

  caller -- calls --> num
  num <--> cr
  cr <-- text --> relay
  relay <--> agent
  agent <-- messages --> claude
  agent -- tool calls --> coord
  coord -- dial three at once --> num
  num -- rings --> reps
  num -- follow-up call --> family
  coord --> db
  db --> web
```

Twilio carries the audio; ConversationRelay turns speech into text and Covered's replies into a voice. Claude writes each reply and asks for actions through tools (`accept_shift`, `decline_shift`, `offer_partial`, ...). The tools, not the model, decide what is booked: the coordinator checks the rules, the spend, and whether the shift is still open, in one transaction.

### One call-out, step by step

```mermaid
sequenceDiagram
  autonumber
  participant L as Lan (sick)
  participant C as Covered
  participant T as Twilio
  participant M as Minh
  participant R as Rosa
  participant F as Family
  L->>C: "I can't make Mrs. Alvarez's shift"
  C->>C: Check rules, rank by drive time
  par Three calls at once
    C->>T: Call Minh
    C->>T: Call Rosa
    C->>T: Call Grace
  end
  T-->>C: Machine or person? (async AMD)
  R->>C: "I can't do mornings"
  M->>C: "Yes, I can take it"
  C->>C: Book Minh (compare-and-set: one winner)
  C->>R: One closing line, then hang up
  C->>F: "Minh will be with Mrs. Alvarez at 8 a.m."
  C->>L: "Good news: the shift is covered"
```

Until answering-machine detection says a person picked up (or gives no verdict in time), Covered acts on nothing the other end says. A machine gets a short message that names no client, caregiver or shift. More in [the Docs page](https://77-216-230-5.sslip.io/docs) and [docs/TWILIO_ARCHITECTURE.md](docs/TWILIO_ARCHITECTURE.md).

## What is real today

Covered is not the first product to phone caregivers with AI: Phoebe, Zingage, Caribou and HHAeXchange's CareMatch, among others, sell shift filling to home-care agencies. What this entry adds is a part-shift negotiation by voice, a record of every decision that anyone can read back, code you can run, and a demo you can call without a sales meeting.

Covered is a hackathon entry on one server, with no customers yet. Every screen that shows a simulated run says "Simulated run".

| Date | What happened | Build |
|---|---|---|
| 2026-12-13 | **First real call.** Covered rang the owner's own mobile; the owner answered as Minh and said yes. Median reply time 0.65 s over 2 turns, spend estimate $0.31. | `dba2cc4` |
| 2026-12-17 | **Real phones, end to end.** The owner's two phones played Lan (in Vietnamese) and Minh. Filled 40 s after the call-out, which started 52 s into Lan's call. Two bugs found, each fixed with a test. | `22e14fd` |

## Promises, and the tests that hold them

These are enforced in code and tests, not only in copy:

- **Covered says it is an AI** in its first sentence on every call, voicemails included.
- **One booking wins.** Two yeses in the same second cannot both book (compare-and-set).
- **Nothing is acted on before a person is confirmed.** A machine's words are dropped.
- **Nothing says booked or covered before the record does.** Every number on screen comes from data, and what a caller said is shown only through one component that never treats it as markup.
- **The bill is bounded.** Every round of calls is priced before it is dialed (see the limits below).

Checks: `npm test` (vitest, about 1,950 tests), `npm run typecheck`, and after `npm run build`: `npm run e2e` (Playwright with axe, zoom to 200 %, reduced motion, keyboard, no JavaScript), `npm run lhci` (Lighthouse) and `npm run web:size` (JS budgets). CI runs all of them on every push.

## Running it for real

Real outbound calls happen only when `TELEPHONY=twilio` is set. The server refuses to start in that mode when a setting real calls need is missing or unsafe, and names the setting without printing its value.

1. An ngrok static domain, and a Twilio account upgraded past trial (ConversationRelay does not run on trial accounts).
2. In `.env`, fill in Twilio, Anthropic and `PUBLIC_BASE_URL`.
3. `npm install && npm run seed && npm run dev`
4. `ngrok http --url=<your-domain> 8080`
5. Point your Twilio number's voice webhook to `https://<your-domain>/twiml/inbound` (POST), and call it. With `TRY_PHONE_ACCESS_CODE` set, a caller not on the demo roster is asked for that code and plays Lan in a Try it run of their own (the same webhook; the code's answer posts to `/twiml/try/code`).

Run the offline proof before any real outbound call: `npx vitest run test/integration/fake-twilio.test.ts` and `npm run eval`. Production runs with Docker Compose and Caddy: see [`deploy/vps/`](deploy/vps).

<details>
<summary><strong>Limits that protect the bill</strong> (all settings, with defaults)</summary>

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
| `TRY_PHONE_ACCESS_CODE` | unset | Phone mode's access code, at least 12 characters. Phone mode (calling in, and Call my phone) is on only when this is set and `TELEPHONY=twilio`. On a call it is entered on the keypad (letters on their phone keys, then #) or said; a code of digits only is the easiest to give |
| `TRY_PHONE_KEYPAD_CODE` | unset | A second code of 8 to 12 digits, short enough to press on a phone. It works beside the access code and does not turn phone mode on by itself |
| `TRY_PHONE_COUNTRIES` | US,CA | Countries Call my phone may call; keep it the same as Twilio's Geo Permissions. +1 countries are never offered on the Try page (Twilio error 21216 on this account) |
| `TRY_PHONE_CODE_TRIES_PER_IP_PER_DAY` | 5 | Wrong access codes one address, or one calling number, may try per day |
| `TRY_PHONE_CALLS_PER_NUMBER_PER_DAY` | 2 | Phone runs one number may make or get per day, and never two at once |
| `TRY_PHONE_CALLS_PER_DAY` | 10 | Phone runs per day, across everyone, calls in included |

Follow-up calls (family, callback, scheduler) are counted against the estimate but never blocked by it. The estimates use the prices in `.env.example`, with their sources.

</details>

<details>
<summary><strong>Running Lighthouse on Windows</strong></summary>

`npm run lhci` needs `CHROME_PATH` set to Playwright's headless shell: every page is served with `Cross-Origin-Opener-Policy: same-origin`, which the full Chromium and an installed Chrome fail on (NO_NAVSTART). After `npx playwright install chromium`, in PowerShell:

```powershell
$env:CHROME_PATH = (Get-ChildItem "$env:LOCALAPPDATA\ms-playwright\chromium_headless_shell-*\chrome-headless-shell-win64\chrome-headless-shell.exe" | Select-Object -Last 1).FullName; npm run lhci
```

Linux and CI need nothing.

</details>

## Project map

| Built with | |
|---|---|
| Voice | Twilio ConversationRelay, Twilio Calls API with async AMD |
| Conversation | Claude (`LLM_MODEL`, default `claude-opus-5-5`) with tools |
| Server | Node 22.19+, TypeScript (ESM), Fastify 5 with WebSockets, `node:sqlite`, zod |
| Web | React 19 and Vite, server-rendered; CSS modules, self-hosted fonts |
| Tests | vitest, Playwright with axe, Lighthouse CI, an offline fake Twilio |

| Folder | What is there |
|---|---|
| `src/coordination` | The campaign state machine: waves, holds, the race to book, wrap-ups, timers that survive a restart |
| `src/conversation`, `src/relay`, `src/llm` | The voice agent: turn engine, ConversationRelay session, prompts, the lines Covered may say |
| `src/tools` | The tools Claude can call on a call |
| `src/domain`, `src/rules` | Shifts, caregivers, bookings, and the agency's rules |
| `src/telephony` | The Twilio dialer and the fake one, behind one seam |
| `src/tryit` | Try it: runs, limits, and Minh's side of the call over a text socket |
| `web/` | The landing page, the Board, the replay, Try it, the receipt, Docs, staff sign-in |
| `docs/` | Design specs, plans, and every decision made along the way |
| `deploy/vps/` | How the server runs in production (Docker Compose and Caddy) |

## Built for

The [Twilio Voice AI Hackathon](https://www.twilio.com/), Track 1: The Voice AI Agent.

## Privacy

No analytics, no trackers, no call recording. A Try it run deletes itself after 7 days; a caller's number is kept only as a keyed hash, and a number Covered called is erased when its run ends. The full account, read from the code, is on the [Privacy page](https://77-216-230-5.sslip.io/privacy); the [Terms](https://77-216-230-5.sslip.io/terms) say what this demo is and isn't for.

## License

MIT. See [LICENSE](LICENSE).
