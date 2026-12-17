# Conversation Design — Covered

> Persona and style rules: docs/AGENT_PERSONA.md. Tool contracts: docs/superpowers/specs/2026-12-09-covered-design.md §5.
> Every call leg is one ConversationRelay session with a **role**: `callout` (inbound), `candidate` (outbound), `scheduler` (outbound escalation). Each role has its own system prompt, tool set and greeting.

## 0. Shared principles

1. Natural, concise, one question per turn, no repeated information.
2. Remember everything said earlier in the call; never re-ask a known slot.
3. Explicit confirmation **only** before irreversible actions: starting a coverage campaign, accepting a shift, cancelling a call-out, assigning manually.
4. Transparent about uncertainty ("I'm not sure — I'll flag it for Dana").
5. Never invent or pre-announce a completed action; speak results only from tool output.
6. A safety phrase (injury, fall, client in danger, "emergency") interrupts any flow → "If anyone's in danger, hang up and call 911 now. I'm alerting the on-call scheduler." → `escalate_to_scheduler(reason="safety")`.

## 1. Role `callout` — the caregiver who can't make it (inbound)

### Pre-LLM (server, before the first word)
Look up `From` in the roster. Known → greeting uses first name and the server pre-loads their upcoming shifts (next 24 h) into the session context. Unknown → generic greeting; in **demo mode** the Try-it page can bind a judge's number to demo caregiver *Lan* for 30 minutes.

### Flow

| Step | Agent goal | Example | Slots / tools |
|---|---|---|---|
| 1 Greet | Disclose AI, confirm purpose | "Hi Lan, it's Covered, Northfield's AI scheduling line. Calling about a shift?" | — |
| 2 Intent | Detect: call-out · running late · question about a shift · accept an open shift (returning a voicemail) · other | Lan: "I'm sick, I can't do this morning." | `intent` |
| 3 Identify shift | Resolve which shift. If one candidate shift in next 24 h → implicit confirm. If several → ask which. | "Sorry you're unwell. That's your seven to eleven with Mrs. Alvarez?" | `shift_id` via preloaded `my_shifts` |
| 4 Handover note | One question, optional | "Anything your replacement should know about today?" | `handover_note` (≤ 200 chars) |
| 5 Confirm + act | Explicit confirmation, then start campaign | "I'll find cover for seven to eleven with Mrs. Alvarez. Go ahead?" → yes → `report_callout` | `report_callout(shift_id, reason_category, handover_note)` |
| 6 Expectation | Remove burden, offer stay-on-line or callback | "Done — I'm calling three people now. You don't need to call anyone. Stay on the line, or should I call you back?" | `preference: stay|callback` |
| 7a Stay | Narrate progress on campaign events (see §4) | "Rosa can't today. Minh's on the phone now…" | campaign events |
| 7b Callback | End politely; outbound `callout-result` call when campaign resolves (≤ 1 short call) | "I'll call you once it's covered. Rest up." | `end_call` |
| 8 Close | Outcome + next step + goodbye | "You're covered. Minh will be there at seven. Feel better, Lan." | `end_call` |

**Other intents**
- *Running late* → capture ETA, `log_late_arrival`, tell them the client will be informed by the scheduler (no campaign). 
- *Question about a shift* → answer from `my_shifts`.
- *Returning a voicemail to accept an open shift* → `list_open_shifts_for_me` → if still open, explicit confirm → `accept_shift` (same atomic CAS); if filled: "It's been covered already — thanks for calling back."
- *Changes mind* ("actually I think I can make it") before any acceptance → `cancel_callout` after explicit confirmation; after someone accepted → "Minh has already confirmed, so you're off this shift. Rest up."
- *Off-topic / pay / HR* → "That one's for the office — I'll leave a note for Dana." (`leave_note`).

## 2. Role `candidate` — a possible replacement (outbound)

Server places the call only after ranking (§ spec 6). AMD result arrives first:
- **Human** → ConversationRelay session starts with `welcomeGreeting`.
- **Machine** → play a short non-sensitive voicemail via TwiML `<Say>` ("Hi, it's Covered from Northfield Home Care. A shift opened this morning. If you can take it, call this number back.") then hang up; attempt marked `voicemail`. No client details on voicemail.

| Step | Agent goal | Example | Tools |
|---|---|---|---|
| 1 Open | Disclose AI, lead with the ask | "Hi Minh, it's Covered, Northfield's AI scheduling line. A shift just opened — today, seven to eleven, with Mrs. Alvarez on Pine Street, about twelve minutes from you. Can you take it?" | context preloaded: shift summary, distance, continuity |
| 2 Listen | Classify: yes · no · maybe/question · partial · call back later | — | — |
| 3a Yes | Explicit confirm, then lock | "Great — confirming you'll take seven to eleven with Mrs. Alvarez?" → yes → `accept_shift` | `accept_shift(campaign_id)` → `{ok}` or `{error:"already_filled", filled_by_first_name}` |
| 3b Won | Give full details | "You're booked. It's 214 Pine Street. Key's in the lockbox, code with the office. She has a friendly dog named Biscuit. Lan's note: …" | `get_shift_details` (full, post-accept only) |
| 3c Lost race | Gracious exit | "Ah — someone took it a moment ago. Thanks so much for picking up, Minh." | — |
| 4 No | Accept immediately, optional reason | "No problem. Thanks for picking up." | `decline_shift(reason?)` |
| 5 Question | Answer from safe client notes; never share other caregivers' info | "Does she have the dog?" → "Yes, a friendly one, Biscuit." | `get_client_notes(level="pre_accept")` |
| 6 Partial | Record conditional offer; don't promise | "I can be there at eight." → "Got it — I'll note eight to eleven. If no one can do the full shift, the office may take you up on it." | `offer_partial(start, end)` |
| 7 Later | "Can I call you back in ten?" → only if campaign window allows | "Sure — just call this number back. If it's still open, it's yours." | `decline_shift(reason="callback")` |
| 8 Close | Outcome + goodbye + `end_call` | | `end_call` |

**Live updates**: if the shift is filled while this call is in progress, the session receives a system update (§4). If the candidate hasn't said yes yet, the agent finishes its current sentence then delivers the lost-race line.

## 3. Role `scheduler` — on-call human (outbound escalation)

Triggered when: no acceptance in the window (default 8 min), all candidates declined/unreachable, a safety phrase, or a partial offer needs approval.

"Hi Dana, it's Covered. Lan called out of seven to eleven with Mrs. Alvarez. I called four people: two declined, one no answer, Rosa offered eight to eleven. Want me to accept Rosa's partial, or will you handle it?"
Tools: `approve_partial(offer_id)`, `assign_manually(caregiver_id)` (explicit confirm), `get_campaign_summary`, `end_call`. If Dana says "I'll handle it" → campaign status `handed_off`.

## 4. Proactive narration & cross-call events

The coordination layer emits events (`attempt.ringing`, `attempt.no_answer`, `attempt.voicemail`, `attempt.declined`, `offer.partial`, `shift.filled`, `campaign.escalated`, `campaign.cancelled`). Delivery to a running session:

- Event appended to the conversation as a **mid-conversation system message** (operator channel; keeps the cache prefix stable).
- `callout` session in *stay* mode: if the caller is silent and the agent is not speaking, the server triggers an agent turn so it can narrate; batch events within 1.5 s into one sentence; narrate at most every ~5 s; always narrate `shift.filled` and `campaign.escalated`.
- `candidate` sessions: only `shift.filled` (by someone else) and `campaign.cancelled` ("the original caregiver can make it after all — you're not needed, thanks") are delivered.
- If the caller is mid-utterance, the event waits for the next turn.

## 5. Interruption (barge-in)

ConversationRelay `interruptible="any"`, `ignoreBackchannel="true"`. On `interrupt`:
1. Abort the LLM stream for that session; stop sending tokens.
2. Truncate the assistant's last message in history to `utteranceUntilInterrupt` and mark it interrupted.
3. Tools already committed stay committed (their results remain in history); tools not yet started are dropped.
4. Respond to the new utterance with full context.
Exception: the final 3–4 words of an explicit confirmation question are sent with `interruptible:false` only if testing shows premature cuts.

## 6. Silence, unclear speech, noise, disconnection

| Situation | Behaviour |
|---|---|
| No speech 7 s after agent finished | Reprompt once, shorter: "Still there, Lan?" |
| No speech again (7 s) | `callout`: "I'll call you back in a minute" (callback scheduled if a campaign exists, else end). `candidate`: "I'll let you go — call back if you can take it." → `decline_shift(reason="no_response")` |
| Unclear / low-confidence STT | Ask a narrower question; after 2 failures offer DTMF: "Press 1 to take the shift, 2 if you can't." |
| Background noise | Keep turns short, prefer yes/no questions; DTMF fallback |
| Caller hangs up mid-flow | `callout` before step 5: nothing started → log abandoned call; after step 5: campaign continues, callback at resolution. `candidate` mid-accept: if `accept_shift` hadn't succeeded → treat as no_response. |
| WebSocket drop | `applicationReconnect` replay; if unrecoverable, `<Connect action>` handler says a short apology via `<Say>` and the campaign continues server-side |
| Tool timeout/failure | Honest line + safe fallback (escalate to scheduler); never claim success |

## 7. Human handoff

Implemented only as: (a) outbound call to the on-call scheduler with a summary; (b) on a `callout` call, if the caller asks for a person: "I'll have Dana, the on-call scheduler, call you right away" → schedules that call. A live warm transfer (`end` + `handoffData` → `<Dial>`) is a stretch goal; the agent must not offer it until it is implemented and tested.

## 8. Closing

Every call ends with: result → next step → short goodbye → `end_call` tool → server sends ConversationRelay `end`. No dangling "Is there anything else?" loops more than once.
