# Twilio Architecture Decision

> Status: **proposed** (pending concept approval). Sources: research/VOICE_AI_RESEARCH.md and the links therein; organizer guide https://www.twilio.com/en-us/blog/developers/tutorials/building-blocks/getting-started-voice-ai ("pick the highest abstraction layer that doesn't block your core requirements").

## Requirements from the concept (Covered)

1. Claude as the LLM, streaming tokens for low time-to-first-audio.
2. Real tool calling with side effects, under our control.
3. **Many concurrent calls** (1 inbound + up to 4 outbound) sharing state, with live updates injected into running conversations.
4. Barge-in, silence handling, DTMF fallback, voicemail detection, human handoff.
5. Works on an upgraded (paid) account within a ~$25–150 budget; always-on for judging.
6. Passes Stage One ("reasonably applies the required APIs").

## Comparison (1–5, 5 = best)

| Criterion | Agent Connect | **ConversationRelay** | Media Streams | Elastic SIP |
|---|---|---|---|---|
| Development speed | 4 | **5** (official Anthropic starter, 3-part tutorial) | 2 | 1 (DIY) / 3 (vendor) |
| Technical flexibility | 3 | 4 | **5** | 2 |
| Latency control | 3 (token streaming of `sendResponse` unverified) | **4** (stream tokens with `last`) | 3 DIY cascade / 5 with S2S (not Claude) | 4 vendor-dependent |
| Reliability | 4 | 4 (`<Failover>`, `applicationReconnect`) | 3 (we own VAD/STT/TTS) | 3 |
| Integration simplicity | 4 (more products in Orchestrator mode) | 4 | 1 | 2 |
| Cost / min (Twilio) | ~$0.08 + extras | ~$0.08 | ~$0.013 + STT/TTS vendors | ~$0.004 + vendor |
| Trial-account compatible | ✗ | ✗ (explicit) | ✗ (`<Stream>` blocked on trial) | unverified |
| Production readiness | GA May 2026 (young) | GA, mature | GA, mature | GA, mature |
| Competition fit | Recommended; no scoring bonus | Recommended; no scoring bonus | Allowed | Allowed |
| Claude support | No Anthropic sample | **First-party Anthropic sample** | None (S2S samples are OpenAI) | None |
| **Total (excl. cost/trial)** | 25 | **30** | 17 | 15 |

## Decision

**ConversationRelay, used directly**, as the single primary Twilio voice technology, plus the Twilio REST API for outbound calls, status callbacks and answering-machine detection.

Why not Agent Connect even though it is "recommended": for cascaded voice it *is* ConversationRelay underneath, it adds an Orchestrator/Memory dependency we don't need, ships no Anthropic example, and we could not verify token streaming — which matters for the Technological-Implementation question about latency. The rules give it no scoring bonus.

Why not Media Streams / SIP: Claude is text-in/text-out; we would rebuild STT, VAD, endpointing, TTS and barge-in ourselves — weeks of work that ConversationRelay already does well.

## Call topology

```
                 ┌────────────── Twilio ───────────────┐
Lan (caller) ──► │ US number → POST /twiml/inbound     │
                 │   <Connect action=/relay/ended>      │
                 │     <ConversationRelay url=wss://…/relay?role=callout …/>
Minh/Rosa/Grace ◄│ REST calls.create(to, twiml=<Connect><ConversationRelay role=candidate>,
                 │                   statusCallback, machineDetection)
Dana (on-call) ◄─│ REST calls.create(to, role=scheduler)
                 └─────────────┬────────────────────────┘
                               │ wss (one socket per call leg)
                 ┌─────────────▼───────────── Covered server ───────────────┐
                 │ RelaySession(role) ⇄ LlmAdapter(Anthropic) ⇄ ToolRegistry │
                 │            ▲                     │                        │
                 │            └── CoverageCampaign (state machine, event bus)│
                 │                        │                                  │
                 │                  SQLite (roster, shifts, campaigns, log)  │
                 │                        │                                  │
                 │                  SSE → Web Board / Try-it page            │
                 └──────────────────────────────────────────────────────────┘
```

### Try it, phone mode: the judge calls in (2026-12-18)

The account behind the demo was registered outside the US and has no Business Primary Customer Profile, so Twilio refuses its outbound calls to +1 numbers (error 21216); inbound calls from +1 numbers work. A judge in the US or Canada therefore tries Covered by calling it:

```
judge's phone ──► US number → POST /twiml/inbound (caller not on the demo roster, phone mode on)
                    <Gather input="dtmf speech" action=/twiml/try/code>   "enter your access code, then #, or say it"
                  POST /twiml/try/code (signed): code right → a judge run (mode call_in) with its own sandbox
                    <Say>you're Lan…</Say><Connect><ConversationRelay role=callout callId=…>   (the normal call-out agent)
                  report_callout → the run's campaign: Minh, Rosa, Grace ring on the judge sandbox's fake phone
                  (all three follow a script; no REST call is made) → each "caller hears" line is said on the judge's call
                  → the last one, then a goodbye, closes the call
```

The access code is `TRY_PHONE_ACCESS_CODE`: its keypad form (letters on their phone keys) or its spoken form. `TRY_PHONE_KEYPAD_CODE`, when set, is a second code of digits only that opens the same runs. Wrong codes, runs per number (`TRY_PHONE_CALLS_PER_NUMBER_PER_DAY`, one live at a time), phone runs per day, the daily spend ceiling, the run's time limit and its spend cap all apply; the number is kept only as a keyed hash. "Call my phone" (Covered calls the judge) is offered only for countries outside +1, and a phone run whose call Twilio refuses with 21216 says so on its page.

## Configuration as built

- English: `ttsProvider` is ElevenLabs by default (`TTS_PROVIDER`, `TTS_VOICE`), with `transcriptionProvider="Deepgram"`. Vietnamese: a Google `vi-VN` Chirp 3 HD voice and Google transcription, with `partialPrompts="true"`.
- `interruptible="any"`, `dtmfDetection="true"`, and a `speechTimeout` per role (900 ms for a yes or no, 1500 ms for the person explaining an absence).
- `welcomeGreeting` is the AI disclosure alone ("Hi, this is Covered, the AI scheduling line for <agency>."); a caller can interrupt it, but on outbound calls it always plays in full and names nobody: the person's name, the client, the shift and any news are spoken only after AMD says a person answered (or gives no verdict in time), so nothing identifying lands on a voicemail.
- `<Connect action>` is always set (`/relay/ended`). Covered keeps its own silence timer, because `speechTimeout` only starts after speech.
- Validate voice/provider combination at deploy time (invalid combos end calls with 64101).
