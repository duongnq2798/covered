# Try it, text mode: rulings made on the owner's behalf

Written 2026-12-12 when the build on branch `try-it-text` finished. While building, the controller made these decisions for the owner, where the spec or plan was silent, wrong, or conflicted with another rule. Each one reads: the decision, why, and what it costs if the owner would have chosen otherwise. Nothing here has been pushed or merged.

## Server

- **Judges get a made-up call ID, `TRY` plus the attempt id.** When a judge answers, Covered creates the call record with this synthetic ID. The engine checks that the ID in the session's setup message matches the call's own ID, so a record without one would never open. The spec said "no call_sid"; it is corrected in section 3.2. Cost if wrong: a different naming scheme means changing one line and the matching test.
- **The "per person per day" limit is counted from the runs table, not in memory.** The spec said a counter in the process. A count in memory resets on every restart, so a restart would hand each visitor fresh runs. The table survives restarts. Cost if wrong: one database count per start request. The spec's limits table now says so (see R24 below for the day it counts).
- **Text mode has its own timing (`TEXT_TIMING`).** A person typing is slower than a person speaking, so the silence prompt waits 45 seconds, there is no per-character speaking delay, and the end-of-call delays are 1.5 seconds. Cost if wrong: numbers to retune in one place.
- **A judge's chat does not survive a restart.** The text session lives in memory and cannot resume. On startup every run that was live is ended with the reason "dropped", and the page says "The call dropped." The spec already described this ending. Cost if wrong: a run in progress at a restart is lost.
- **If Claude does not answer, the lane says its fallback line and then ends.** The spec requires this, and without it a typing judge would keep paying for failing model turns. To do it, the engine factory got one optional hook that phone calls leave unset. Cost if wrong: one optional field.
- **When a lane ends for any reason (talk limit, run end), its text session is closed and forgotten.** Otherwise an ended call would keep accepting typed input. Cost if wrong: none.
- **Cleaning up an expired run first ends it, cancels its timers, then deletes its data.** No timer or session may outlive the data it points at. Cost if wrong: an unusual end reason on a run nobody can open any more.
- **Deleting a run folds its spend rows into a shared "unattributed" bucket for that day instead of dropping them.** The daily spending ceiling adds up every sandbox, so dropping them would let the ceiling creep up. Nothing carrying the run's id remains, as spec section 3.6 requires. Cost if wrong: per-run spend history of expired runs is gone (it was being purged anyway).
- **Message length is measured after trimming, and the write key is compared by hashing both sides and using a constant-time compare.** What is checked is what is sent. Cost if wrong: none.
- **The status route also reports `maxMinutes`.** The run page shows the real time limit, not a hard-coded 5. Cost if wrong: one extra field.
- **There is a `/status` route for a run, and the run page reads its state from it** (ended or not, end reason, messages left, minutes allowed). Cost if wrong: a route and its tests to rename.
- **The per-run spend cap ends the run without a spoken closing line** (superseded by R27 below: the line is now spoken when the call is still open). Spec section 5 said Covered says a closing line when the cap is hit; it now says what was built. A spoken line needs an engine entry point that does not exist yet. So the run ends and the page shows "This run has reached its limit." Cost if wrong: the judge sees a plain notice, not a line in the call. Adding the spoken line means a new engine entry point.

## Limits and copy

- **The daily-budget refusal says "come back after midnight UTC", not "00:00 UTC".** The owner's standing rule bans 24-hour times on screen, and it outranks copy in the spec. Cost if wrong: one string.
- **The `/try` fine print says anyone with the run's link can read it.** This makes the spec's link-is-the-key model visible to the visitor. Cost if wrong: a sentence.

## Run page

- **When Claude does not answer, the page shows the fallback line and then "Call ended.", not "The call dropped."** The spec lists these as two different cases. "Dropped" is reserved for a lane that failed or a restart. Cost if wrong: one state's wording.
- **At 20 messages the page refuses to send and says why.** The spec says so; the first version of the page did not. The limit of 300 characters is fixed in the page for now, not read from the server. Cost if wrong: if the server's limit is changed, the page needs the same change.
- **The chat is seeded from the receipt.** The Board keeps only a lane's last 3 turns, so the full conversation cannot be read from the lane. On load and on every reconnect the chat takes the transcript from `/receipt`, then merges new turns without dropping or repeating a line. Cost if wrong: one extra request on load.
- **Placeholder pages from the routing task already take the props the later tasks use** (run id, injectable fetch). Cost if wrong: a prop rename.

## Receipt

- **The receipt's header takes the client and shift from the run's summary** (one more request), formats it with the existing helpers, and leaves the line out when absent. Nothing is hard-coded. The receipt itself has no client or shift fields. The header shows the client's name only, since the summary has no shift times. Cost if wrong: one extra fetch.
- **The receipt says "Minh was booked." in plain words.** The tool result `accept_shift returned won` moved inside Technical details. The plain-language rule bans tool names outside that section, and the owner's honesty rules outrank copy in the plan. Cost if wrong: one sentence.
- **The judge's lines are labelled "Minh", not "You".** A shared receipt may be read by someone who was not the judge. Cost if wrong: a label.

## Tests and gates

- **Where a plan test calls a helper or option that does not exist, the implementer used the harness's real API and kept the assertion.** The same for ring timeouts: the harness's real timeout plus one second. The intent is the assertion, not the helper's spelling. The rig's `onAnswered` is bound after construction, and `answerMinh` is async and awaited so that a message sent right after finds the lane open. Cost if wrong: a test checks the same thing through a different call.
- **The test judge script identifies a caregiver by the end of the id** (for example `cg_minh`), never by splitting at an underscore, because a base64url run id can contain one. Cost if wrong: none.
- **The browser tests wait for the Board's existing "covered" marker.** No new test-only attribute was added to the Board. Cost if wrong: a locator change.
- **The judge wiring moved out of `src/app/live.ts` into one function in `src/tryit/wiring.ts`**, which both the live app and the e2e server call. Reusing the whole live builder would have made it answer every non-judge call and break the older e2e worlds. Now the e2e tests what production runs. Cost if wrong: one refactor.
- **The accessibility and screen gates scan a run that has already finished**: one run per server, ended, waited on until its lanes ended. Live phone states are covered by the accessibility step inside the try-it flow test. Cost if wrong: the watcher's live view is scanned only there.
- **The accessibility test waits for finite animations to finish before reading colour** (and for the word crossfade to finish), instead of a fixed pause. No rule or threshold changed. Cost if wrong: none.
- **The work stayed on the local branch `try-it-text` in this checkout**, no separate worktree, so installed packages and Playwright browsers stayed usable. Nothing is pushed or merged without the owner. Cost if wrong: a branch is cheap to move.

## Final review rulings

Made in the final whole-branch review, 2026-12-12, and fixed in its fix wave.

- **R23. An early end is Covered stopping the calls, never Lan taking the call-out back.** A run that ends before its campaign settles (time limit, spending limit, a restart, the sweep) stops the campaign through a new coordinator step that records "Covered stopped the calls" with the run's reason in plain words ("this Try it run reached its time limit", "this Try it run reached its spending limit", "the server restarted", "this Try it run was closed"; a run that fails while starting says "this Try it run could not start"). Before, the run used the caller's cancel, so the timeline and the receipt said "Lan took the call-out back" and the shift went back to Lan, which never happened. The plan said to use the cancel; the spec's honesty rule wins. The stamp, clock and roster say "Calls stopped" for this ending. Cost if wrong: one coordinator method.
- **R24. The per-person limit counts runs since the last midnight UTC, not over a rolling 24 hours.** The refusal tells people to come back after midnight UTC, and that is now true. Cost if wrong: someone who started late at night gets 3 more runs after midnight.
- **R25. The spending cap is still checked when a message is sent, and the spec says what that means.** The daily ceiling is checked when a run starts, so the runs already open can still finish: the ceiling can be overshot by at most 5 runs × $0.75 (the settings `TRY_RUNS_AT_ONCE` × `TRY_RUN_LLM_CAP_USD`) plus one turn each. Both are bounded by the 20-message limit. No per-turn check was added now. Cost if wrong: a few dollars a day under abuse.
- **R26. The spec follows what was built where the plan and its reviews settled it:** the coach lines as shipped, "midnight UTC", the booking line derived from the stored receipt ("Minh was booked."), the run created in separate steps with clean-up on failure, and the file name `judge-lanes.ts`. Cost if wrong: spec wording.

- **R27. A system stop's closing line is true.** The new stop first reused the "shift closed" wrap-up, so at a time-limit or spending-limit end Covered told the judge "Good news: this shift isn't needed anymore." A system stop now has its own wrap-up: "I'm sorry, I have to stop here. Thanks for picking up, bye!" (with the AI disclosure first if Covered had not spoken yet). This also gives spec section 5 its spoken closing line. "Calls stopped" shows only when a call was placed. A watcher sees no "who" line before Minh's call exists. Cost if wrong: one wrap-up reason.
- **R28. The Vercel redeploy went to a preview URL.** Production keeps serving main until the branch is merged. Cost if wrong: production waits for the merge.
- **Parked: the late-message race** (see Notes for the owner). Real, narrow, deferred. Cost if wrong: one rare false sentence in a judge transcript.
- **R29. The late-message race is fixed in the coordinator, not in the judge engine (2026-12-12, owner: "Có, sửa đi").** A yes that reaches `accept` after Covered stopped the calls itself (the campaign is CANCELLED by the system) now returns `{ kind: "stopped" }`: `accept_shift` says "I'm sorry, I have to stop here. Thanks for picking up." (result `stopped`), and no "Told Minh the shift isn't needed anymore." line is written to the timeline. A yes after the caller took the call-out back still hears "isn't needed anymore", which is true there. Turns still queued in the engine were already dropped by the session's `closeWith` (it disposes the engine); the gap was a turn already inside the booking tool. The note's suggestion, dropping queued prompts in the judge engine, would not have covered that turn. Cost if wrong: one more outcome kind for the coordinator's callers.

## Gate results

As reported at Task 12, 2026-12-12. Lighthouse and `web:size` come from the first Task 12 run (commit c84c452); typecheck, tests, build and e2e from the run after its fix (commit ea2f93b):

- Typecheck: pass.
- `npm test`: 166 files, 1674 tests passed.
- Build: ok.
- `web:size`: first load 96.3 kB, within budget.
- e2e: 77 of 77, run twice back to back.
- Lighthouse: passed on 4 URLs, 3 runs each, including `/try`.

After the final review's fix wave, 2026-12-12, all from one run in order:

- Typecheck: pass.
- `npm test`: 166 files, 1698 tests passed. The web suite on its own: 62 files, 799 tests passed.
- Build: ok.
- `web:size`: first load 96.3 kB, within budget.
- e2e: 77 of 77.
- Lighthouse: passed on 4 URLs, 3 runs each, including `/try`.

After the R27 fix, 2026-12-12: typecheck pass; `npm test` 166 files, 1703 tests; the web suite 62 files, 801 tests; build ok; `web:size` first load 96.4 kB; e2e 77 of 77. Lighthouse was not re-run, since the R27 copy is on no Lighthouse page.

## Notes for the owner

- **An unanswered Minh means Covered escalates at about 25 seconds, and the run finishes by itself.** This is product behaviour: if the judge never answers the ringing call, the campaign escalates and the run ends.
- **At the spend cap, and at any other early end, Covered now says "I'm sorry, I have to stop here. Thanks for picking up, bye!"** if Minh's call is still open (R27).
- **Fixed (R29): the rare false line at a limit.** A message sent in the last moment before a limit used to make the booking tool answer "Good news: this shift isn't needed anymore." It now says "I'm sorry, I have to stop here. Thanks for picking up."
- **A won judge run's timeline says "Will let Sofia know: …"**, but no follow-up is ever placed in a judge run. This is the same convention the simulated demo uses. Say if you want these lines hidden for judge runs.
- **The per-IP count is kept in the database** (the runs table), so it survives restarts, and it counts from midnight UTC (R24). The spec's limits table says so.
- **The fine print says anyone with the link can read the run.** Treat a run link as private to whoever you share it with.
- **The Vercel static redeploy went to a preview URL, not production (R28).** Production is updated after the branch is merged to main.
