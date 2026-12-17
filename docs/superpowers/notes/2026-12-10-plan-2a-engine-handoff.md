# Plan 2a (engine): handoff to the web plan and Plan 2b

Branch `feat/plan-2a`, at fd8e130 (main) → 330d3ef. All 18 tasks were reviewed one by one. After that, a whole-branch review (opus) and one fix wave, which had its own re-review.

| Check | Result at 330d3ef |
|---|---|
| `npm test` | 448/448 passed |
| `tsc` | clean |
| `npm run eval` | 26 SIM scenarios passed, 12 not run (they need a real model or the relay), 0 failed; identical on a second run |
| `npm run sim:campaign` | FILLED, labelled as a simulated run |

Commitments 7 and 8 are not checked in SIM, and the eval output says so. Commitments 1–6 are checked against the SIM stand-in agent lines, not against a model.

## The web plan must patch these during its pre-flight (residual R1)

The engine's shared types changed after the web plan was written. Each change is correct, but the plan's snippets will not compile as written.
- `LaneState` gains `talk_limit`. Add it to `LANE_STATE: Record<LaneState,StateLook>` (web plan ~2945) and to `WRAP_UP: Record<LaneState,string>` (~4417).
- `PartialOfferView` gains a required `status` (`open | superseded | …`).
  - Add `status: "open"` to the roster fixture (~3708).
  - The roster (~3816/3830) must hide superseded offers.
- `followup.planned.kind` gains `replacement` (call the held caregiver back after approval or timeout booking) and `hold_released`. The follow-up list (~4818) needs its own wording for each; it must not reuse the callback wording.
- `BoardState.flags` and `scheduler.flag` timeline lines must be rendered (added in Task 16).
- New escalation reasons: `shift_already_started` (late call-out) and `approval_pending` (the deadline passed while a hold awaits Dana).
- From the T10 carry list:
  - add `never` exhaustiveness to switches over event types;
  - fix the `boardAt` ordering (it filters by `at` but folds by id);
  - check ICU timeline formatting;
  - the replay sentence "1 call-out" needs plural agreement.
- `/status` must not imply spend is 0, or that a self-check passed when none ran.
- Render free text as text only: decline reasons, `note_availability` text and reject reasons.

## Plan 2b must wire or fix these

**Seams that are not wired yet:**
- Call `recoverCampaigns` once on boot, after the coordinator exists. It is idempotent and closes stale CREATED campaigns. Pass `onError`.
- Add a candidate engine factory with its own role. `makeEngineFactory` registers only the callout tools today. Wire `coordinatorOnError(log)` and give `EventStore` a logging `onListenerError`.
- Identity of a call:
  - Put the attempt id in the TwiML custom parameters, which the Twilio signature covers.
  - Derive `ctx.attemptId` and `personId` from that same server-side row: `personId = attempts.caregiver_id`, never a phone-number lookup.
  - `ownAttempt` must check the sandbox.
- `TwilioDialer`:
  - set `timeLimit` (it is the only bound on lanes that have an outcome but are still on the phone);
  - set `timeout = ringTimeoutSeconds`;
  - keep an attempt-to-CallSid map even when `dial()` throws after the call was created;
  - `hangup` must never throw for an unknown leg.
- **Residual R2, fix this in the dialer task.** `start()` awaits every in-flight effect of its campaign. With real dials slower than 5 s, `report_callout` can return a false "timeout" even though the call-out started. Make `start()` wait only for its own transaction's dial effects, capped at about 3 s, then read the board.
- `LaneConversation.wrapUp` must return promptly. It must never say "taken" or "it's yours" while a shift is only held.
- Add a runtime guard against `store.commit` inside `inTransaction`. Keep one `EventStore` per process, shared by the coordinator and SSE.
- Add a timeout to `LlmPersona` if it is reused outside the `--llm` CLI (for example in Try it text mode).

**Behaviour to finish:**
- **Residual R4.** A held caregiver who becomes ineligible after an `approval_pending` escalation is released only at the next lane event or at shift start. Re-check on a periodic or rules-change trigger.
- **Residual R3.** `FILLED_CLAIM`'s `\btaken\b` flags lines like "I've taken note". Narrow it before real model text feeds the contracts.
- A talking lane at the moment of a crash holds the next wave. Fix with status callbacks or `<Connect action>`.
- The "call you right back" lines need the real callback flow. The engine now plans `replacement` and `hold_released` follow-ups; 2b must place those calls.
- Exact interval maths in `rules/time.ts`. The 5-minute grid sampling can miss HH:MM values the LLM produces.
- Spanish: language normalisation.
- Bound the `lastRealCallAt` scan when real calls arrive.
- Use Haiku 5.5 for live voice turns and measure latency. `LLM_MODEL` defaults to Opus 5.5 today.

## Rulings made during execution (decisions taken on the owner's behalf)

Each ruling gives the decision, then its cost if it is wrong.

**Pre-flight (B1–B11):**
- B1–B4, vacuous plan tests strengthened:
  - quiet-hours tests now run after 06:00;
  - loose regexes became exact assertions;
  - the "does not use reliability" check became a real comparison.

  Cost: none.
- B5, consistent pluralisation in the replay summary. Cost: none.
- B6, no silent error sinks: the registry, coordinator and recovery all log. Cost: none.
- B7, one source for each duplicated helper or SQL list (finished in the final wave). Cost: none.
- B9, the secrets for commitment 5 are only `full_address` and `notes_post_accept`. Cost: pre-accept notes are not checked.
- B10, absence words match as whole words; "reason", "car" and "ride" are dropped and inflected forms added. Cost: paraphrases slip through until a model-based check exists.
- B11, `PERSONA_MODEL` goes through the zod config and defaults to Haiku 5.5. Cost: none.

**Per task:**
- **T5.** A credential is checked on the local date the shift ends. Cost: an overnight caregiver is excluded one day early.
- **T8.** Seed addresses on real Albany streets were renamed to invented ones. Cost: none.
- **T10.** The terminal-status guard was fixed even though the plan mandated it: once a status is terminal, status events change nothing. Cost: none.
- **T12.**
  - A needs_approval hold never auto-books on timeout, and `holdOnTimeout` is the single source for that rule. Cost: an ask_first demo with an overtime candidate waits for Dana.
  - Hold hygiene: `approveHold` releases when the caregiver is lost or the campaign is closed; `releaseHold` is a no-op on campaigns that are not active. Cost: none.
- **T13.**
  - The scheduler lookup was unified as `schedulerName`. Cost: none.
  - Terminal campaigns keep their lane timers while a leg is up. Cost: none.
  - `shiftStarted` emits `hold_released`. Cost: none.
  - The round-2 fix was verified by the controller instead of a third reviewer. Cost: a weak test could slip through.
- **T14.** A lane released by the scheduler's reject cannot hold again. Cost: none.
- **T15.** Its cheap minors were still fixed in a round because the kill test is a success criterion. Cost: one extra round.
- **T16.**
  - A decline on a held lane withdraws the yes. A decline on a won lane never unbooks: it says "already booked" and flags Dana. Cost: Dana handles a can't-come booking by hand.
  - The silent catch in the registry now logs. Cost: none.
  - New `scheduler.flag` event, with `BoardState.flags`. Cost: the web Board renders one more item.
  - No inferred pronouns in product copy. Cost: none.
- **T17.** A `--llm` persona reply that never settles hangs the CLI; parked, see the `LlmPersona` timeout above. Cost: a hung opt-in demo run.
- **T18.**
  - DB-state assertions were added to eval, because spec §9.2 asks for them. Cost: a few assertions to maintain.
  - Commitment 4 is tightened for opt-out. Cost: SimLane lines may need tweaks.
  - Commitment 8 is reported as "not measurable in SIM". Cost: none.
  - Scenarios added for the escalation deadline and needs_approval. Cost: two more to keep.
  - Parked: a timed-out scenario keeps spinning until the process exits, and `dbChangesAt` has no doc comment. Cost: a slow mutated run.
- **Final review.**
  - I2 (effects run detached) and I4 (the escalation deadline stays armed during a hold) were fixed now instead of in 2b. Cost: a larger fix wave.
  - All 11 minors were fixed now. Cost: churn in shared files.
  - New follow-up kinds `replacement` and `hold_released`. Cost: the web plan renders two more kinds.
  - The 2b carry list above.
  - Residuals R1 (patch the web plan), R2 (dialer task), R3 and R4 (2b).
