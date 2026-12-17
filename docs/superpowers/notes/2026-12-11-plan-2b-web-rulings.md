# Plan 2b web: rulings, deferred minors and open items

Copied verbatim from the SDD ledger when the web plan finished (2026-12-11), because the ledger lives in a git-ignored workspace. Each ruling reads: what was decided — why — what it costs if wrong. Web commits: 70a93fb..16a9c36 on feat/plan-2b. Handoff: docs/superpowers/handoffs/2026-12-10-covered-plan-2b-web.md.

## Pre-flight ruling table (adopted as written)


Rulings take the form: decision — why — cost if wrong.

| # | Sev | Finding | Proposed ruling |
|---|---|---|---|
| D6 | defect (build) | Task 10 adds `"Needs you"` to `BOARD_ONLY_COPY` (P:6293). `forbiddenInEntry` checks `js.includes(t)` (web/scripts/prerender.ts:37). Task 9's landing ships "Needs your OK first" (P:5335), which contains "Needs you". The prerender fails the build from Task 10 onwards. | Add only "Technical details" and "Who we're calling"; leave "Needs you" out of the list (or match it as `/\bNeeds you\b(?! r)/`). — Including "Needs you" trips on the landing's own copy. — Cost: one weaker leak check for a 9-character phrase. |
| D7 | defect (suite) | Task 10 Step 4 deletes `snap-win`, `snap-dim` and `crossfade` (P:6249). The 2a `web/test/snap-css.test.ts` reads `block("@keyframes snap-dim")`, so it fails at Task 10 Step 9 (`vitest --project web`) **(verified: the test exists and asserts it)**. Task 11 replaces the test only later. | Move the snap-css.test replacement (Task 11 Step 1, the snap-css part) into Task 10 Step 4, or keep the 2a snap rules until Task 11. — Every commit must be green. — Cost: one task's ordering. |
| D2 | defect (typecheck) | Task 2's test imports `../../web/src/runs/demo-run.js` from `test/shared` (P:600). The root tsconfig is NodeNext with no paths, so it fails with TS2307 `@shared/recorded-run` and TS1543 (JSON import needs a type attribute) **(verified with tsc)**. | Read the run with `JSON.parse(readFileSync(new URL("../../web/src/runs/demo-run.json", import.meta.url), "utf8"))`, as test/web/protection.test.ts:114 does. — Root tests cannot use web aliases. — Cost: none. |
| D3 | defect (engine regression) | Task 4 replaces `Config` with `z.infer<typeof Env> & { wsUrl; baseUrl; sessionSecret }` and a matching return (P:1670–1672). This drops the engine's `telephony` and `voiceModel`, and with them the default TELEPHONY=fake. | Extend: `& { wsUrl; baseUrl; telephony; voiceModel; sessionSecret }`, and add `sessionSecret` to the existing return object. Leave the rest of loadConfig untouched. — The engine reads both fields. — Cost: buildLive no longer compiles. |
| D1 | defect (engine regression) | Task 2 Step 3's `case "campaign.created"` snippet (P:635) rebuilds the state without `source: e.source ?? "sim"`. | Keep the `source` line verbatim and change only the `line(...)` text. — BoardState/StreamSnapshot.source feed Task 7's SourceLabel. — Cost: every live Board labelled "Simulated run". |
| D4 | defect (test) | Task 7's approval test asserts `not.toMatch(/bk_/)` on the whole body (P:3559). approval-card.tsx:75 still renders "Approved: booking `<Mono>{bookingId}</Mono>`". | Reword line 75 in Task 7 as well (e.g. "Approved and booked at {time}"), moving the id to Technical details. — Plain words in the default view. — Cost: a red Task 7. |
| D8 | defect (test) | Task 10's `getByText("Chloe: already booked 8:00 a.m.–12:00 p.m.")` (P:5833) and its hold-sentence `getByText` (P:5862) put an NBSP in the matcher. The default normaliser turns the DOM's NBSP into a space, so the match fails **(verified: throws)**. | Use plain spaces in getByText strings. Assert NBSPs only through `textContent` or pure-function `toBe` (P:5863 is fine). — This is how DTL works. — Cost: two red tests. |
| D9 | defect (test) | `getByText("Lan can't make it · Called in sick")` (P:5800) targets a `<p><bdi>Lan</bdi> can't make it · …</p>`. getByText matches only an element's own text nodes **(verified: throws)**. | Assert `shift.querySelector("p."+callout)!.textContent` (or the `toHaveTextContent` equivalent). — Names stay in `<bdi>`. — Cost: one red test. |
| D11 | defect (test) | Task 11 has `getByText("Covered by Minh", { selector: "p" })` (P:6661). The stamp `<p>` is `Covered by <bdi>Minh</bdi>` (P:~5970), so this has the same cause as D9 **(verified)**. | Use `container.querySelector('.stamp[data-state="shown"]')!.textContent === "Covered by Minh"`, or drop the selector (the status-line span matches). — Cost: one red test. |
| D10 | defect (test) | In the hostile-name test (P:5848), `row.querySelector("[aria-hidden='true']")` returns the `.phone` glyph span, which comes first in the row and has empty text, not the Avatar's "X" **(verified: first match is "")**. | Give Avatar a hook (`data-avatar`) and query that. — Cost: one red test. |
| D12 | defect (test) | Task 10 changes statusSentence to "… is booked for …" (P:6182). board-page.test.tsx:97 still expects "Covered. Minh booked for Mrs. Alvarez.", and the second h1 expectation at board-page.test.tsx:158 is not listed (Step 8 updates only "the first case", :28). | Add both lines to Task 10 Step 8. — The plan must name every pinned string it changes. — Cost: a red suite at Task 10. |
| D13 | defect (copy/trust) | The People row falls back to quoting `l.reason` in the **human voice** for any settled lane (P:6036). The reducer also writes engine text there: "the call-out was withdrawn" (board-reducer.ts:335) and the hold-release reason (:299). | Limit the fallback to `state === "declined"`, as `railItems` already does (P:~6470). — A caregiver's serif voice must be their words. — Cost: engine text shown as a caregiver quote. |
| D14 | defect (copy) | For a live run, the Task 9 limits list says both "No run on this site was recorded from real calls. The one run here is recorded…" and "The run above is a recording of real calls." (P:5505–5506). The test only checks for the absence of "simulated". | Make the first and fourth bullets conditional on `sim`. Add a test that the live list does not contain "No run on this site was recorded". — Lens 4 (Task 13) bans contradictions on one screen. — Cost: a self-contradicting proof band. |
| D5 | defect (compile) | Task 3 Step 1 uses `kebab(name)` at module level (P:813). In web/test/tokens.test.ts `kebab` is defined inside the "exist in both places" `it` callback. | Hoist `kebab` to module scope in Step 1. — Cost: TS2304 and a red Task 3. |
| D15 | defect (doc) | P:5144 is a truncated parenthetical, ``(`"Take th``, which runs straight into Step 4. The explanation of the comparison rows is lost. | Restore or delete the sentence before execution. — Cost: an implementer guessing intent. |
| C2 | conflict | Task 10 ignores the engine's `Lane.decisiveAt` (board-reducer.ts:42–43, 245). `saidLine` derives `at` only from held turns (P:~5990). The rail shows Minh's yes with **no time** (ruling B27, P:6469), and the test pins that (`querySelector("time")).toBeNull()`, P:6378). The cross-plan fact says Task 10 shows `decisiveAt` when it is present. | `saidLine` returns `at: l.decisiveAt ?? null`. `railItems` adds the decisive quote when its turn is no longer held (test: `!said.some(t => t.text === decisiveLine)`) and times it with `decisiveAt`. The test expects `"5:02 a.m. · 27 s ago"` on Minh's card (10:02:41 − 10:02:14.5, rounded). — The engine added the field for this. — Cost: B27's "no known time" is now false. |
| C1 | conflict | The cap line "…stays eligible for the next wave." (board-reducer.ts:285) keeps "wave", which spec §3.2 replaces ("wave 2" → "Calling 3 more people"). Task 2 rewrites `line()` templates but does not list this one. The plain gate `\bwave\s*\d` misses it. | In Task 2, reword it to "…stays eligible for the next round of calls." and pin it in board-reducer.test. — Keeps the engine ruling's facts (failed, call limit, stays eligible). — Cost: owner-facing jargon on capped runs. |
| M1 | mismatch | Task 2's Files list (P:556) omits `test/shared/board-fold.test.ts`, which pins feed sentences. | Add it. — Cost: a surprise red file. |
| M2 | mismatch | Task 3 Step 5 (P:927) expects "today's offenders" to include street rules that do not exist at HEAD. | Expect the list the guard actually prints (verified offenders, no street). — Cost: confusion only. |
| M3 | mismatch | Task 7's tests use `fakeStreamDeps`, `filledSnapshot`, `renderHeld` and `holdToConfirm` (P:3499–3550). The real helpers are `fakeDeps(fetchStatus)` (fake-event-source.ts:68), `snapshot(n)`, `setup(fetchImpl,o)` and `enter(el)`. | Write the tests against the real helpers; `fakeDeps(401)` already gives the 401 follow-up. — Cost: none. |
| M4 | mismatch | The main.ts controller note (P:2373) opens the db itself. buildLive then has `ownDb = false` (live.ts) and never closes it. | main.ts closes the db on shutdown after `app.close()`. — Cost: an unclean WAL on SIGTERM. |
| M6 | mismatch | Task 10's Interfaces say `People({ board, now, source, order })` (P:~5765), but the code is `People({ board, source, snapping })`. | Fix the Interfaces line to match the code. — Cost: none. |
| M7 | mismatch | Cookie sentence: the footer says "No cookies" (site-footer.tsx:31), and Task 9 says "One cookie, only when staff sign in." with the hedge "if Task 6 worded … differently". | Pin one sentence in Task 6 (B7) and quote it verbatim in Task 9. — Cost: two facts that disagree. |
| M5 | mismatch | Task 13 says pages.ts "lists" pages. It is `gatePages(request)`, a function returning `{name,path,heading?}[]`. | Add the invite-open entry inside the function's return. — Cost: none. |
| M8 | mismatch | The Task 13 handoff says "copy the B1–B24 table", but the ledger is B1–B31 (P:86–118). | Copy B1–B31. |
| M9 | mismatch | Task 10 Step 4 says the lane-card cases move "see Step 5"; the move is in Step 4. | Fix the reference. |
| M10 | mismatch (weak test) | Task 5's idle test (P:1816) does not assert at exactly 12 h ± 1 ms (Review Focus 5). The staff list `ORDER BY s.created_at` (P:1556) ties within the same millisecond in tests. | Assert `now = last_seen + 12h − 1` (alive) and `+ 12h` (expired). Order by `created_at, id`. — Cost: an unguarded boundary and a flaky order. |
| M11 | mismatch | Task 6's ErrorBox shows "Code auth_unreachable" in the default view (P:3081). That snake_case trips `PLAIN_RULES` "tool name" if an error card is ever scanned. | Keep the code visually but wrap it in `[data-technical]`, or render it as "Code AUTH-UNREACHABLE". — Cost: low; Task 12 scans only the default sign-in page. |
| M12 | mismatch | Task 12's motion-state comment, "the whole recorded run plays once (fill time 18 s)", sits above a 19 s wait. The run lasts 28.5 s (last event 10:02:28.5). | Wait 29 s, or reword the comment to "through the booking". — Cost: tail animations unchecked. |
| G1 | gap | Task 10 deletes `web/test/lane-card.test.tsx` but moves only its P13 cases. Two cases are lost with no successor: "cleans a hostile tool name before it reaches an attribute" (TechnicalDetails now puts names in an `aria-label`) and "keeps hostile transcript text inert". | Port both to `describe("TechnicalDetails")` / People in board-view.test.tsx. — Review Focus 1. — Cost: an unguarded attribute sink. |


## Rulings (in the order they were made)

- Pre-flight: Ruling: every proposed ruling in preflight.md's ruling table (D1–D15, C1–C2, M1–M12, G1) is adopted as written and carried into its task's dispatch — each was checked against code at HEAD 70a93fb, several verified by running them — cost: if one is wrong, that task's review catches it.
- Pre-flight: Ruling (D15): the truncated sentence at P:5144 is ignored (deleted in intent); Task 9's implementer follows the comparison rows as listed — the plan file is not edited mid-run — cost: the lost explanation; the rows themselves are complete.
- Task 1: Ruling: five Minors pulled into one fix round ("call-out" not "campaign" on screen; narrow the street.test skip; "1 hour" plural; PLAIN_RULES false positive on the name "Lane" and "Ms.", capitalised snake_case caught; shared lane-word pairs asserted by name) — each would show on a screen or trip a later gate — cost: one short round.
- Task 2: Ruling: decline reasons are shown without quotation marks (they are the AI's summary from a tool argument, not the caregiver's words); real quotes only from Lane.decisiveLine — spec §3.2's quote marks would put words in a person's mouth — cost: slightly less vivid feed. Pulled in with the single-name "at once" grammar fix.
- Task 4: Ruling: Minors 1, 2, 6 pulled in before Task 5 (enroll takes invite facts from the consumed DB row via RETURNING; recovery invite for missing/other-sandbox/disabled staff refuses and rolls back; credential-id comment corrected) — sign-in builds on this store, so trust boundaries must be right first — cost: one short round.
- Task 6: Ruling (M7): the one cookie sentence is "No trackers · One cookie, only when staff sign in." — the footer's "No cookies" stops being true once staff sign in; Task 9 quotes it verbatim — cost: none.
- Task 6: Ruling: Minors pulled in: replaceState drops the used token from the address bar; failed sign-out shown, not swallowed; backslash guard test made real; vacuous route test fixed; app.tsx line endings renormalised; invite URL not marked data-technical (honest exclusion instead) — each is a user-visible or security-adjacent gap — cost: one round.
- Task 8: Ruling: take the reviewer's design fix (stamp becomes full-width window footer; source label + phase tabs in a band header row) — fills the 1440 gap and lifts the Board into the first viewport — cost: one round of layout work.
- Task 8: Ruling: proof line becomes ONE sentence at every width: "Every step here is written down · how it works →" — "recorded" implies call audio, "logged" is jargon, two variants said different things — cost: test string updates.
- Task 8: Ruling: the brief's reduced-motion warming was wrong; global 120ms crossfade rule wins — cost: none.
- Task 9: Ruling: the owner line "Shifts are covered under the rules you set, before the morning starts." promises an outcome Covered can't guarantee — reword to a fact (e.g. "Call-outs are handled under the rules you set, and every step is written down.") in the fix round — cost: one string.
- Task 9: Ruling: the comparison column = what Covered is built to do, with a source-driven caption ("…The run on this page is simulated: no phone rang.") — resolves the contradiction without hiding the product — cost: one caption.
- Task 9: Ruling: other-tools cells hedge ("usually/often/in many setups") + caption "A typical setup. Tools vary." — the plan's absolutes are unbackable claims about others — cost: copy.
- Task 9: Ruling: take all three design cuts (one line + four stops, no vignettes, Lan's reply ≤2×; ONE "For engineers: how each step is checked" disclosure; drop 04's receipt card + duplicate fact) — page was ~10k px with 5 repeats and 9 same-named controls — cost: plan-specified sections change shape.
- Task 9: Ruling: controller polish round after viewing 1440 crops (intro cards empty → compact 4-step strip; 24h/ISO rule times → plain format; engineers disclosure needs a visible affordance; transcript card's empty column) — visible quality gaps the owner would see — cost: one short round + scoped re-review. Polish dispatched (FIX_BASE bca1c9e).
- Task 9: Ruling: no separate re-review for the polish round — controller checked the 1440 crops and the four items are visibly done, tests were written first and the full suite + e2e + Lighthouse pass; the final whole-branch review covers it — cost if wrong: a polish defect caught at final review.
- Task 10: Ruling (I1): during a hold → "Someone else said yes first"; "took it" only once taken; rail mirrors the engine's actual line — the engine forbids "taken" while held — cost: none.
- Task 10: Ruling (I2): carry by/reason into board state; system end → "The shift ended before anyone was booked." (neutral); agency → "You cancelled this call-out."; "No open shifts" only with a booking/receipt — cost: reducer field.
- Task 10: Ruling (I3): notes-only suggestion moves to a neutral "Suggested rule" card stating rules can't be turned on from this page yet; red "Needs you" only for actions available here — no web confirm route exists — cost: a confirm route remains a gap (post-contest).
- Task 10: fix round 1 implemented e62900f (I1/I2/I3 + Minors a–d; engine constants in shared/events.ts, outcomes.test pinned line updated to the honest one; e2e 41/41). Ruling: a cancel with no by is unknown → neutral line, never green; DbRepo.cancelCallout emits by:'caller' — the implementer's default (missing by = caller = green) would overclaim — cost: one tiny commit, folded into round 1 before re-review.
- Task 12: Ruling: fix LCP now — spec §3.8 binds "Lighthouse 1.0 medians" and /status + replay are 0.99 (LCP ~2.0 s, real content always late behind entry→route chunk→API) — per-route modulepreload from the Vite manifest, session fetch after first paint, prerendered /status (and replay) shell; add SEO=1 asserts — cost: one round on the serving path.
- Task 12: Ruling: accept the reload-restored-scroll CLS (0.07–0.14) on an open Technical details for now — the only fix is an inline head script, which means relaxing the no-inline-script CSP (hash) for a rare reload-in-view case; lab Lighthouse CLS stays 0 — cost if wrong: a small shift a returning staff member may notice; the final review can choose the CSP-hashed script.
- Final review: Ruling (I4): the Task 2 ruling stands and my Task 13 L6 is reversed — decline_shift.reason is the model's summary, so it renders in the product voice without quote marks; quote cards / human voice only for decisiveLine and held turns — cost if wrong: a slightly flatter rail.
- Final review: Ruling (I2): stop counting released holds as standing yeses at all (count only lanes whose state is a current yes the data shows) instead of matching reason strings — cost if wrong: Needs you names fewer people who might still be willing.
- Final review: Ruling (N1): load-bearing honesty bug (fabricates a.m.) — no second fix wave per the process; surfaced to the owner at finish as a must-fix before merge (pad only the reducer's own clock() times; test "2:30" in a reason), with N4 alongside — cost if wrong: a wrong time label in a reason until fixed.

## Deferred minors and parked items

- Task 1: minor (deferred): transcript speaker label "Covered" collides with the status word on the same card; personLook "Thanked, not needed" on any board, not only filled.
- Task 2: minor (deferred): "Left a message for X" on a voicemail lane state asserts slightly more than the event proves (spec mandates it).
- Task 2: minor (deferred): a reason that already ends with "." gives ".." in "X couldn't make it: reason.".
- Task 3: minor (deferred): unstatedAnimations passes any [data-*] selector (incl. non-state, :not(), ancestor-only), skips CSS nesting/-webkit-animation/inline tsx animations — Task 12's browser gate is the backstop; orangeStateViolations only matches literal var(--sunrise|spark|ember-accent); roster reduce test no longer asserts the dashed gap border.
- Task 4: minor (deferred): Minors 3,4,5,7,8 of task-4-review.md; refused recovery attempts are not visible to the owner.
- Task 5: minor (deferred): DB error while saving the signature counter is reported as a rejected passkey; reused credential id gives 500 not 400; +5 more in task-5-review.md.
- Task 6: minor (deferred): focus hook never disarms after one click (a later reload/recovery also pulls focus); a dead/used invite keeps its spent token in the URL.
- Task 8: minor (deferred): Lan's card keeps an empty reserved "hears" area at 768 "calling" (cost of CLS 0); review Minors not pulled in remain in task-8-review.md.
- Task 9: minor (deferred): intro stop cards short/empty at 1440; Minors 11 (O(n²) refold), 12 (row gap), 14 (space beside transcript card at 1440); partsOf reads steps before its const; "Minh is covering" count test checks exact string only.
- Task 10: minor (deferred): no web route to turn a suggested rule on (post-contest); review Minors not pulled in remain in task-10-review.md.
- Task 11: minor (deferred): held rects drop on any intervening commit (none can occur as wired: activation follows synchronously).
- Task 12: minor (deferred): client-only Board paints a remembered Technical details closed for one frame (useSyncExternalStore with server snapshot false).
- Task 12: minor (deferred): technical-details.tsx:24-26 comment claims CLS 0 — reload with the panel in view shifts the footer.
- Task 12: minor (deferred): remembered-panel.spec.ts:125 checks document position, not in-view.
- Task 12: minor (deferred): no-JS e2e checks <noscript> in served HTML only (could page.route-rewrite to a div and assert visible).
- Task 13: minor (deferred): hold-line says "Minh is already booked 8:00 a.m.–12:00 p.m." without "elsewhere".
- Task 13: minor (deferred): handoff "Budgets at handoff" labels numbers as measured at 123aad7; they are from 7a874c6.
- Task 13: minor (deferred): I1 RULED_OUT filter matches engine free-text reasons (no reason codes exist); fails open on unlisted rule reasons; nothing pins the strings to the engine's.
- Task 13: minor (deferred): review M5, M6, M7 left open (see task-13-review.md).

## Engine follow-ups raised by the web review (owner questions)

- Task 13: engine follow-up (not web scope): E1 after a hold ends Covered escalates without re-offering to people who said yes (Ivan, Omar told "isn't needed for now"); E2 hold expiry 10:34 a.m. runs past an 8 a.m. shift start.

## Final review: Minor findings (not fixed; from final-review.md)


1. **Landing "real calls" copy is keyed on `!== "sim"`, not `=== "live"`** (web/src/landing/hero.tsx:49, 113; sections.tsx:57, 235, 292-296). It is safe today, since `demoRun.source` is typed and bundled. But the binding rule is "Real calls only when source is exactly live". Write `const live = run.source === "live"` and branch on it.
2. **Two vocabularies for one escalation** (src/shared/board-reducer.ts:141-151 `ESCALATION_TEXT` vs web/src/board/words.ts:18-28 `ESCALATION_WORD`). Both show on the same Board: the rail says "Needs you: everyone who could go was called." while the card says "Everyone called said no or didn't answer." For `timer`, the rail's "nobody said yes in time" can sit beside the card's "Ivan said yes earlier". Use one table and derive the card sentence from it.
3. **One planned follow-up, three wordings**:
   - the Board receipt: "Let Sofia know" (receipt-card.tsx:34-39);
   - the hero stamp: "lets the family (Sofia) know" (vocabulary.ts:138-144);
   - landing 04: "Covered will tell Sofia:" (sections.tsx:190).
   The approval card also says "Booked Minh at 5:02:18 a.m." with seconds (approval-card.tsx:70, 77) while the receipt says "Booked at 5:02 a.m.". Pick one verb table for follow-ups and drop seconds outside Technical details.
4. **One reason, two date styles on one Board.** "Why these people" uses `plainReason` ("Nov 30", vocabulary.ts:69) and the rail uses `plainRule` ("November 30, 2026", :86). Use one.
5. **The live region can say "Covered." with no receipt** (board-view.tsx:18-22). `statusSentence` uses `CAMPAIGN_STATUS.FILLED.word` while ShiftCard says "Booking in progress" in that case. Mirror ShiftCard's guard.
6. **/status default view shows "{n} ms (n=… turns)" and "4 min ago" / "3 h ago" with breakable spaces** (status-page.tsx:48; live-line.tsx:22-23). The plain-language e2e never sees these, because the e2e world has no real calls. Use human words with `keepNumberWithUnit`, or put the latency figure in `[data-technical]`.
7. **Rail and rule text bypass `UntrustedText`.**
   - `railEventText` / `plainReason` / follow-up lines are cleaned (they call `cleanUntrusted`) but render as bare `<bdi>` (timeline.tsx:82, hero.tsx:31, people.tsx:137, receipt-card.tsx:66).
   - This is a second sanctioned path that the rule "untrusted text only through UntrustedText" does not name.
   - Fix: add a `preCleaned` prop to UntrustedText (skip `cleanUntrusted`, keep the `<bdi>`) so there is still one component, or document the exception in global.md.
8. **Ceremony eviction lets a few IPs block sign-in** (auth-routes.ts:28). The 1,000-entry FIFO plus 30 POSTs/min/IP means about 7 IPs can keep evicting everyone's 5-minute challenges. Cap per IP, or keep ceremonies in a signed, short-lived cookie.
9. **The invite page gives an expiry time without a day** ("Works once, expires 5:02 a.m.", invite-page.tsx:218, 238). The link lives 24 h, so the time alone is ambiguous. Add the weekday or "tomorrow".
10. **An invite tick promises an outcome** ("You'll watch call-outs get covered", invite-page.tsx:250). Use "You'll watch Covered handle call-outs…".
11. **Web unit tests leak real network calls.** The vitest run prints `ECONNREFUSED` / `ETIMEDOUT` to `localhost:3000`, most likely the landing's `LiveLine` (`useAfterLoad` → `/api/status`) under jsdom. Inject `fetchImpl` in those tests, or stub `fetch` globally in the web vitest setup.
12. **The staff chip goes stale.** It never learns that the session ended mid-page (staff-chip.tsx:11); after I1's fix the Board will say signed out while the chip still shows the name. Reload the chip on a 401 from any staff call.
13. **ngrok and passkeys.** The runbook allows an ngrok `PUBLIC_BASE_URL`. Passkeys bind to that hostname (main.ts:25-26), so they die when the ngrok URL changes. Add one line to the runbook.

Minor count: 13.


## Final fix-wave re-review: new findings (from final-rereview.md)

## New Breakage in the Fix Diff

- **N1 (Important). The I5 lone-hour pad invents a.m. for single-digit times in free text** (web/src/words/vocabulary.ts:164-166, inside `plainTimes`, which `railEventText` applies to the whole sentence).
  - The pad assumes every `H:MM` is the reducer's 24-hour `clock()`. But rail sentences also carry free text:
    - the decline reason (the model's summary, board-reducer.ts:275);
    - the release reason, including the scheduler's own `reject` text (:319);
    - the model-written suggested-rule sentence (:382).
  - Measured with the same regexes:
    - "Rosa couldn't make it: has a doctor appointment at 2:30." becomes "…at 2:30 a.m.";
    - "talked 4:25" becomes "4:25 a.m.";
    - "0:18 min" becomes "12:18 a.m. min".
  - Before this wave a free-text "2:30" stayed as written, which is ambiguous but honest. Now the Board states a false fact in Covered's voice. That breaks "nothing is added that it does not hold" (railEventText's own doc).
  - The fix: spell lone single-digit hours only in the reducer's own output. Either the reducer's `clock()` emits two digits in the text it writes (ruling B1 allows reducer text changes), or the pad is anchored to the engine's templates ("until H:MM." in the `pending_approval` line, and the shift and partial ranges). Leave free-text times alone.
  - Add a test with a reason containing "2:30".
  - The same over-reach already existed for ranges in free text ("can't do 2:30–4:00" becomes a.m.–a.m.); see Out-of-Scope.
- **N2 (Minor). Fail-open edge at connect** (sse.ts:57-61).
  - `denial()` and `reader` are two separate gate calls. If the second call returns `"denied"`, `view` is the identity (full), and `viewHolds` then compares equal to `"denied"` and keeps the stream open.
  - In practice this is unreachable: the calls run in the same synchronous tick, and the first one touches the session, so only the 7-day absolute boundary landing on the same millisecond could cause it.
  - The fix is cheap: call the gate once, derive the 401/403 from that value, and have `viewHolds` return false whenever `reader !== "full" && reader !== "masked"`.
- **N3 (Minor). "Watching a Board never extends a 12 h idle session" is slightly too strong** (staff-auth.ts comment, fix report, handoff I1).
  - Every EventSource reconnect (network blip, deploy, proxy reset) is a connect-time `reader(req)` with the default touch, so it extends the idle window.
  - This is harmless, but the wording should say so, or the connect read should also use `touch: false`. The client's other requests still count as activity either way.
- **N4 (Minor). The runbook's `fly ssh console -C "node dist/src/staff/cli.js …"` is relative to the working directory** (runbook:38; handoff:121).
  - Fly's ssh console is not guaranteed to start in the image's `WORKDIR /app`. Fly's own framework guides use absolute paths in `-C`.
  - Use `node /app/dist/src/staff/cli.js …`, which works either way. Not verified against a live machine.
- **N5 (Minor). A first-person reason in the product voice reads as Covered speaking.**
  - The demo run's recorded reason now renders "Rosa couldn't make it: I can't do mornings now." This was the original L6 complaint.
  - The I4 ruling is correctly applied. The remaining issue is in the data: the recorded reason, or the sim/model's `decline_shift.reason` phrasing, should be third person ("can't do mornings now"). This is for the owner or the engine, not a web code fix.
- **N6 (Minor). The 20 s timeout** (web/test/board-view.test.tsx:111).
  - This is a runner timeout, not a loosened assertion: every step still runs both scans.
  - The cost is about 45 full `BoardView` renders. It is acceptable as is.
  - It could be cheaper: run `railEventText` and the plain-language check over every fold's `timeline` texts as pure functions (no render), and keep full renders for the states that change other panels (open, held, filled, escalated).

## Out-of-Scope Observations

- `plainTimes`' range padding (from Task 13, not this wave) applies to free-text ranges in the same way, so "can't do 2:30–4:00" in a reason becomes "2:30 a.m.–4:00 a.m.". The N1 fix should cover both.
- The snapshot's `canApprove` is decided once at connect (sse.ts:98). The approve route presumably re-gates each request; I did not verify this.


## After the export (owner said: decide yourself)

- Finish: rulings exported to docs/superpowers/notes/2026-12-11-plan-2b-web-rulings.md (233301f). Workspace kept until N1 is fixed.
- Finish: owner said 'ok, bạn cứ tự quyết định' → N1+N4 fix dispatched to the fix-wave implementer (FIX_BASE 233301f); then scoped re-review, tests + quiet lhci, local merge into main (no push).
- Finish: N1+N4 fixed aaaff30..a4e1cce (reducer clock() now writes 12-hour a.m./p.m.; web spells only engine template parts; npm test 1492 + 4 load timeouts that pass alone; e2e 67/67). Re-review dispatched (opus).
- Finish: re-review-2 — N1, N4 ADDRESSED; new Important NB1 (railEventText stopped spelling multi-part engine rule reasons in 'can't take it under your rules' and released-hold lines → 24h/ISO back); 2 Minor (NB2 contrived scheduler text, NB3 doc wording). NB1+NB3 fix dispatched (FIX_BASE a4e1cce).
- Finish: NB1+NB3 fixed 2cacc1e..3623b94 (plainRuleReasons per evaluate.ts template; npm test 1500/1500). Re-review dispatched (sonnet).
- Finish: re-review-3 — NB1, NB3 ADDRESSED; no new Critical/Important; NB2 left open (Minor, deferred: a scheduler note reading exactly like an engine template would be spelled).
- Final review: clean (commits 70a93fb..3623b94).
- Finish: fast-forward merge of feat/plan-2b into local main (no push). Full suite under 100% CPU from other sessions: 3 server tests timed out at 5 s; re-run alone, one spawn test still exceeded its 20 s limit because plain `node -e 1` took 3 s — run by hand it exits 1 with the three expected messages and no secrets. Lighthouse not re-run on this load; last pass at 6d594df, changes since are wording and docs only. Re-run both on a quiet machine.


## Quiet-machine re-verification (2026-12-12, new account)

- npm test 1500/1500 at f5d6df0, with the CPU at 37% and `node -e 1` taking 81 ms. The spawn test from the merge note passes inside its limit.
- Lighthouse failed at f5d6df0 on the replay: CLS 0.0002, in the median run of three. Cause: a race. When Geist 400 arrived after the first paint, the header nav moved about 3 px. The metric-adjusted fallback matches Geist's average width on the landing's prose (size-adjust 102.2%), but the short labels are 1–4 px wider in Geist ("Simulated run", "Status", "Staff sign-in"). This is the residual risk the Plan 2a handoff named. A new e2e (`web/e2e/late-fonts.spec.ts`: every woff2 delayed 1.5 s, at 412 px and 1440 px) reproduced it, with 5 of 6 cases failing on `/`, `/status` and the replay.
- Ruling: the two faces that every page preloads (FIRST_PAINT_FONTS, ruling W12) get `font-display: optional`. Geist Mono and Instrument Serif keep `swap`. Why: a preloaded face is ready at the first paint on any normal connection. CDP's platform-font check rendered Geist 400 and 600 on every cold load of all three pages. On a slow load, the page keeps the metric-matched fallback for that view and never moves. Retuning size-adjust to fit the labels would mismatch the prose, and making the header independent of text width still leaves right-aligned and centred labels moving. The faces no page preloads would usually miss the `optional` window, so they stay on `swap`. Cost if wrong: on a slow first visit, that page shows Arial-metric text until the next page load.

## Owner answers to the three engine questions (2026-12-12)

Asked in chat; the owner picked these options. Engine not changed yet.
1. Re-offer earlier yeses first: yes. When a hold ends, Covered offers the shift again to the people who already said yes, before it calls anyone new and before it escalates to the scheduler.
2. Hold length: a hold ends no later than the shift's start.
3. Pronoun: keep "changed their mind". Singular they is the neutral default and infers nothing.

## Building the two engine answers (2026-12-12, owner said go ahead)

- Hold cap: `acceptShift` sets `holdUntil` to the earlier of the timeout and the shift's start. At the start, a hold that books on timeout is settled before the shift closes (`settleDueHold`, called from both `decide()` and `shiftStarted()`), so a "book" yes is booked instead of closing UNFILLED. A keep-waiting hold is released at the start, as before; the Board's "until" time just no longer runs past the start.
- Re-offer marker: a new `attempts.yes_while_held` column (DB only; the web never sees it). It is set when `accept()` finds the shift held for someone else. Someone who was only wrapped up mid-call never said yes and is not called again.
- Re-offer step: once the campaign is no longer held and not escalated, and the current wave is decided, `decide()` dials earlier yeses first, in rank order. Each is re-checked under the pinned rules (purpose "dial"); someone no longer eligible is skipped with the usual `attempt.skipped`. The spend gate applies. Each flag is cleared when its yes is re-offered or skipped, so each yes is re-offered once. More yeses than one wave holds wait for the next re-offer wave.
- A re-offer wave does not count against `maxWaves`: it calls people already tried, so waves of new people keep their full budget. An escalation that already happened, including the deadline passing during the hold, still stops all dialing.
- Events: `campaign.wave_started` and `attempt.dialing` carry an optional `reoffer: true`; `Lane.reoffer` folds from it. Timeline: "Calling Rosa again: Rosa said yes while the shift was held." It uses the name, never a pronoun, and "they" only for several people.
- The call: `candidateOffer` with `reoffer` says "Rosa, the shift with Mrs. Alvarez today at 8 a.m. is open again after all: can you still take it?" in one sentence with no booking words, after the usual AI-disclosing greeting. `candidateContext` tells the model it is a second call. The live kit reads `attempts.reoffer` through `attemptForCall`; the SIM reads `Lane.reoffer`.
- Board: the second call is its own row, with the reason "Said yes earlier; asked again" in place of the ranking reason. `saidYesNotBooked` judges each person by their latest call that has an outcome: the earlier yes counts while the second call rings, and no longer once it was declined or went unanswered.
- Independent review (one reviewer, given the diff only), and what came of it:
  - Fixed, review 2: after an outage, a "book" hold could be booked once the shift had already begun or ended. Settling now happens only within 5 minutes of the hold's end (`SETTLE_GRACE_MS`); past that the shift closes UNFILLED, as it did before. Two-process recovery tests cover both sides of the window, and the late-booking test fails without the guard.
  - Fixed, review 3: a re-offer could ring a phone that was still on its first call (the "not needed for now" goodbye) and use up the one re-offer. It now waits for that leg to end.
  - Fixed, review 4: a re-offer the dialer refused for the call cap was lost. It is now owed again: it waits while any leg of this campaign is up, then gets one more try. A second refusal is skipped ("the call couldn't be placed"), so it can never loop.
  - Fixed, minor: someone skipped at re-offer time is no longer listed as "said yes" on the Board.
  - Review 1, the owner's call, answered 2026-12-12: **yes, re-offer after an `approval_pending` escalation too.** With the defaults, most holds pass the escalation deadline (8 minutes, while the approval timeout is 10), and an escalation stopped all calling. Now, after the scheduler's "no", the earlier yeses are still called again. Nobody new is called: every other escalation, and anything past the re-offer, still stops calling.
    - Board wording: an approval waits only while something is held. While a re-offer rings, the card and headline say "Covered is calling Rosa again: Rosa said yes earlier." and the people heading is present tense ("Who we're calling"). A held re-offered yes shows "An approval is waiting for you." again. With nothing held and nobody being called, the card says "Nobody is booked.", plus who said yes, if anyone still counts.
    - Found while doing it: the engine used one reason (`held`) both for "said yes while the shift was held" and for "a call cut short when the hold began", so the Board's "said yes earlier" could name someone who never said yes. The yes now has its own reason (`heldAfterYes`), recorded even when the yes arrives after the call was already being cut short. The timeline then adds "Rosa said yes too, but the shift is held for someone else, so Rosa isn't needed for now."
    - Gates: npm test 1530/1530, typecheck clean, e2e 73/73, lhci passes, web:size 95.6 kB first load.
- Gates after the fixes: npm test 1522/1522, typecheck clean, e2e 73/73 on a quiet run, lhci passes, web:size 95.4 kB. Two runs taken while other work was going on had 2 axe colour-contrast failures on mid-transition text (a crossfade's leaving word, the roster block label). Both pass alone and in the quiet full run, and neither element reads hold data.

## The web pages on Vercel (owner, 2026-12-12)

The owner asked to deploy the web to Vercel now (the Vercel CLI was already signed in on this machine), with Supabase and Resend allowed if needed.
- **Static files only.** Vercel cannot host Covered's server: ConversationRelay needs a WebSocket server, and campaigns run on in-process timers. Supabase and Resend change neither, and nothing in this step needs them (staff sign in with passkeys, so no email is sent). The server still goes on a long-running host (Fly in the plan), behind the owner's approval and the Twilio upgrade.
- **Built here, uploaded as files.** `npm run web:vercel` builds with `VITE_STATIC_SITE=1` into `dist/vercel` (and restores the normal `dist/web`), then `vercel deploy dist/vercel --prod --yes --project covered --create-if-missing`. No source and no `.env` leave the machine; the folder was scanned for keys before the first upload.
- **No dead ends (owner's pick).** A build with no server leaves out the Status and Staff sign-in links. The landing's status sentence becomes "This preview has no server yet: service health and spend appear once it runs." The live line and the staff chip make no request. /status, /sign-in, /board/…, /invite/… and any replay but the recorded one say "This page needs Covered's server", with a link to the simulated run.
- **`vercel.json` is generated from the server's own rules** (`web/scripts/vercel.ts`): the same security headers (`SECURITY_HEADERS`, nosniff, no-referrer), the same asset caching, and one rewrite per page of `PAGE_DEFS` to the file `pageFile` names. Unknown URLs get `404.html` (the app shell, which draws the not-found page) with status 404.
- **Deployed and checked, 2026-12-12:** production URL https://covered-gules.vercel.app.
  - Checked with curl and in the browser: the landing and the recorded replay render with no console errors, the headers match the server's, /status and /board/… show the needs-server page, an unknown URL is a 404 with the site's not-found page, and /api/… is a 404.
  - Known blemish: before JavaScript runs, the raw HTML of /status still carries the title "Status · Covered" and the shells the landing's title; the page corrects it on load.
- Gates: npm test 1543/1543, typecheck clean. Lighthouse and e2e still run against the Fastify build, which this change leaves as it was.
