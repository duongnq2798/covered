# Covered Plan 2b (web): handoff

Branch `feat/plan-2b` (Task 13 started from `9a9c10f`). Nothing is deployed and no real call has been placed: every run on the site is the simulated run.

## Shipped
- Plain words by default; engineer detail behind "For engineers" (landing) and "Technical details" (Board).
- Landing hero: the Board itself in a product frame on a peach band, playing the recorded run, with Lan's floating call-in card; the band warms only with the receipt. Below it, the loop (01 Hears to 04 Books and tells), one ember proof band and one ember limits band, every number from the run.
- The light, warm palette: `--sunrise` for actions only, orange never a state; the night palette is gone.
- Board: shift card, Needs you (only when needed), Who we're calling (Who Covered called once nothing is ringing), What happened, Why these people.
- The moment of covering on a live fill; never on reload.
- Staff passkeys: invite, enroll, sign in, 7-day session; the first owner's link from `npm run staff:invite` locally, or `node /app/dist/src/staff/cli.js` on the server (live runbook, "First owner").
- Gates: plain-language, motion-state and palette e2e; unit guards for orange-as-state and mono outside the disclosures; the screenshot matrix (11 pages x 4 widths plus 4 landing first frames, 48 shots) with a first-viewport assertion and a no-loading-state assertion.

## Rulings (from the plan's ledger)
- **B1.** the reducer's timeline sentences move to the §3.2 vocabulary inside `src/shared/board-reducer.ts` (text only, no state change). Narrowly overturns 2a P1 ("the engine is never edited to fit the web").
- **B2.** the hero stamp reads "Covered in {n} seconds" from the run's own `timeToFillMs`, and its second line names the follow-ups as planned ("Next: Covered lets Sofia know and calls Lan back."), not "were told". (Superseded wording: Task 13 changed the family follow-up to "lets the family (Sofia) know", so Sofia is introduced on the first screen.)
- **B3.** in the demo run the "others" settle into their real words ("Left a message", "Couldn't make it"), not "Thanked, not needed".
- **B4.** 2a's `BOARD_SOURCE = "sim"` constant is removed; the Board and replay read `source` from the snapshot / summary (spec §3.7).
- **B5.** the roster strip stays, inside the shift card, as a static picture; its `gap-pulse` loop is removed.
- **B6.** the landing makes no session request.
- **B7.** 2a's footer fact "No trackers · No cookies" becomes "No trackers · One cookie, only when staff sign in".
- **B8.** the owner's in-app invite panel lives on `/sign-in` in its signed-in state
- **B9.** the Board's "Needs you" region renders only when something needs the scheduler
- **B10.** the 2a Snap (`snap-win`, `snap-dim`, `snap-fill`, `snap-rise`) is replaced by the moment of covering
- **B11.** initial avatars take the first grapheme of the cleaned name and a tone from the person's state, never a colour derived from the name.
- **B12.** `/api/auth/*` takes the relying party (`rp.id`, `rp.origin`) from `buildServer` deps, not from `config.baseUrl` inside the route.
- **B13.** passkeys require resident keys and user verification
- **B14.** the hero primary CTA becomes "See a morning, start to finish"
- **B15.** Lan's floating call-in card (spec §3.3 "with her quoted line") shows the call-in as recorded ("Called in sick · 5:02 a.m.") and, once it exists, what Lan hears (`callerHears`) under the label "Lan hears", in the product voice.
- **B16.** `--dawn`, `--dawn-ink` and `--on-dawn` are retired in Task 3; the "live" and "wait" tones become ink (a solid ink edge while ringing or talking, a dashed edge while waiting), always beside their glyph and word.
- **B17.** the footer leaves the night for `--sunken` (Task 9), so the site has one dark surface, `--ember`, used only by the proof band and the limits band.
- **B18.** the proof band's "rules checked" fact is the number of people checked against the rules (`candidates + excluded + needsApproval`, "25 people checked against your rules" in the demo run).
- **B19.** the frame band's "slightly deeper wash" is `--sunrise-wash-deep` #FFE8D6, a layer faded in by opacity (the 720 ms `--dur-story` warming), and it never carries `--sunrise` text (4.38:1).
- **B20.** "01 Hears" shows the call-out as Covered recorded it (who, why, which shift, when) and Covered's recorded line to the caller; the caller's own lines appear only when a run records them.
- **B21.** in "04 Books and tells" the three items are "The family", "The others" and the caller's name, each worded from the run: planned follow-ups read "Covered will tell Sofia:" / "Covered will call Lan back:" with the planned line, and "The others" lists each other person's recorded final word ("Grace: Left a message").
- **B22.** the landing's 02 card uses the spec's heading "Why these people", so that string leaves `BOARD_ONLY_COPY` in `web/scripts/prerender.ts` (Task 9).
- **B23.** every Covered cell of the comparison table carries the event type that proves it, and a test checks the recorded run holds that event; the other two columns describe the kind of tool fairly, never a named product.
- **B24.** "every section keeps a For engineers disclosure" covers the nine content sections of §3.4; the closing call to action makes no claim and carries none, and the hero keeps its event list instead.
- **B25.** the hero's three phase tabs are Call-in (`campaign.created`), Calling (the first `attempt.answered`, else the first `attempt.dialing`) and Covered (`shift.filled`, only if present), and a tab at the same instant as the one before it is dropped
- **B26.** the limits band's ✕ is ink on a white (`--on-ember`) disc
- **B27.** Ruling (coordinator, third pass): the Board's quoted words are `saidLine(l)`: the engine's frozen `Lane.decisiveLine` (mini-task after engine Task 6), else the latest held caregiver turn while the call is live; the rail also shows every held caregiver turn. (Its last clause, "a decline with no words shows the person's reason", is reversed by final review I4: the reason is the model's summary and is said in the product voice, never quoted.)
- **B28.** the "Next" line is the engine's `escalateAt` only: "Next: if nobody says yes by 5:10 a.m., Covered calls you."
- **B29.** "an empty Board" is a Board whose call-out was taken back (`CANCELLED`): it shows "No open shifts" with a check and keeps every panel's frame
- **B30.** the invite page names the inviter from `staff_invites.created_by` through a new `InviteInfo.invitedBy` (Task 5); a CLI invite says "Your agency invited you to Covered"
- **B31.** the loop's step vignettes sit in the intro's four stops, not inside the step sections
- Added during Task 13 (not in the plan's ledger):
  - **L-a.** A caller line from a callback that is only planned reads "Lan will hear" and shows no time; "hears" only for a line actually said in a call.
  - **L-b.** Needs-you wording is derived from the lanes: nobody callable, everyone said no or did not answer, or someone said yes and nobody is booked (names only from the data).
  - **L-c.** Rail sentences go through one formatter on the Board and the landing (times spelled, a decline's reason in the product voice without quote marks since final review I4, numbers kept with their units); "call-out" is written with a non-breaking hyphen in headings.
  - **L-d.** The landing's status request waits for the page's `load` event so it cannot race the largest paint.

## Budgets at handoff
Measured on the production build of commit `6d594df`, the last code commit of the final-review fix wave (I1 to I5). The previous version of this section was labelled `123aad7`, but its numbers came from `7a874c6`; every number below is a new measurement.

`npm run web:size` (gzip; budgets 105 kB landing entry, 125 kB heaviest route, 160 kB all JS; forbiddenInEntry passes):

```
web:size first load 95.0 kB, largest lazy route adds 14.9 kB (a route loads 109.9 kB), all JS 121.9 kB (gzip)
```

`npm run lhci` medians of 3 runs (thresholds: Performance >= 95, Accessibility = Best Practices = SEO = 100, CLS = 0):

| URL | Performance | Accessibility | Best Practices | SEO | LCP | CLS |
| --- | --- | --- | --- | --- | --- | --- |
| `/` | 99 | 100 | 100 | 100 | 909 ms | 0 |
| `/status` | 100 | 100 | 100 | 100 | 905 ms | 0 |
| `/campaigns/cmp_demo_run/replay` | 100 | 100 | 100 | 100 | 908 ms | 0 |

Other gates at that commit: typecheck clean; `npm test` 1492/1492; web tests 690/690; e2e 67/67 (the screenshot matrix retaken).

LCP note. The three runs per page were:
- landing: 909, 1405 and 906 ms (the 1405 ms run scored Performance 0.97);
- `/status`: 905, 905 and 1959 ms (Performance 0.99 on the slow one);
- replay: 908, 916 and 905 ms.

The slow single runs are the same pattern as before: one run in three spikes, and the median holds.

That passing set was the third attempt. The machine was at 100% CPU from other projects' builds while lhci ran:
- The first attempt was stopped after a Lighthouse run sat for 8 minutes.
- The second finished and failed. Landing and replay medians scored Performance 0.94 (Total Blocking Time 254 and 279 ms, against 32 to 143 ms in the passing set), and one `/status` run measured CLS 0.00013.

No threshold was changed. Re-run lhci on a quiet machine before trusting a single set.

## Screenshot review
Findings from the controller's look at the 390 shots and the first frames, each fixed in commit `123aad7` with a test (mostly in `web/test/look-fixes.test.tsx`):

- L1 Needs-you text contradicted the screen: header and card now come from the lanes (nobody callable / everyone said no / someone said yes and nobody is booked, with names). `123aad7`; round 1: a released hold whose reason rules the person out (booked elsewhere, changed mind, withdrawn, a rule) no longer counts as a yes, and people with one first name stay two. `7a874c6`; final review I2: no released hold counts at all, so no free-text reason is read.
- L2 "Lan hears" before Lan had heard: a planned callback now reads "Lan will hear", without a time. `123aad7`; round 1: it quotes the callback's own line ("Good news: ..."), the same one landing 04 quotes. `7a874c6`
- L3 24-hour times and an ISO date on the landing rail: the landing rail uses the Board's formatter; a gate test scans the visible landing and Board text. `123aad7`
- L4 sign-in and invite-open shots were skeletons: the readiness wait ignored the skeleton's own h1; it now waits for no busy element, and the matrix asserts none at capture. `123aad7`
- L5 a number split from its unit: `UntrustedText` re-joins number and unit after cleaning; time ranges break only at the en dash. `123aad7`
- L6 a decline's reason read as Covered speaking: it was quoted in `123aad7`. Reversed by final review I4: the reason is the model's summary, so it is said in the product voice without quote marks, quote card or human voice.
- L7 ambiguous hold line: it says "Minh is booked elsewhere 8:00 a.m.–12:00 p.m." (the engine writes "already booked" only for a different shift). `123aad7`, wording in `7a874c6`
- L8 What happened at 390: the time goes under the sentence below 48rem. `123aad7`
- L9 "call-out" broke at its hyphen: non-breaking hyphen through the shared glue list. `123aad7`
- L10 invite-expired card flush to the screen edge: 16 px gutter restored. `123aad7`
- L11 board-missing used technical words: "We can't find this call-out" and a plain sentence. `123aad7`
- L12 "Who we're calling" after the call-out ended: "Who Covered called" once nothing is ringing. `123aad7`
- L13 unitless timers: spoken duration in words and a visible unit ("min", "h"). `123aad7`
- L14 "Font licences" in a US-English page: "Font licenses". `123aad7`
- L15 "Sofia" not introduced on the first screen: "lets the family (Sofia) know". `123aad7`

## Final review fixes
The final whole-branch review (`.superpowers/sdd/2026-12-10-covered-plan-2b-web/final-review.md`) found five Important issues; each is fixed with tests:

- **I1** An open Board stream outlived its session. The stream re-asks the staff gate before new events go out and on every heartbeat, without counting as activity, and ends on sign-out, idle or absolute expiry, a disabled person, or any change between the full and masked view; the client reconnects and is answered afresh. `e9005c1`
- **I2** "Said yes earlier" read the engine's free-text release reasons. It now counts only a standing yes from lane state (held, partial, won without a receipt, or stood down for another yes); a released hold never counts, and `RULED_OUT` is gone. Engine-driven tests cover a rule exclusion and the scheduler's "no". `267328e`
- **I3** Production could not make its first owner. The invite CLI moved to `src/staff/cli.ts` and builds to `dist/src/staff/cli.js` (plain `node` in the image); `npm run staff:invite` runs it locally; `--recover` keeps the person's role and refuses a disabled person; the live runbook gives the `fly ssh console` command. `19f080c`
- **I4** A decline's reason (the model's summary) was shown as the caregiver's words. It is now said in the product voice, without quote marks, quote card, "said" label or the human voice, identically on the landing, the Board and the replay; the human voice stays for `decisiveLine` and held turns. `75193bf`
- **I5** Lone single-digit engine times ("until 5:12", "0:30") reached the rail without a.m./p.m. The first fix padded them in `plainTimes` (replaced by N1 below); the clock gate catches one-digit hours and runs on every Board state (filled, held, escalated, every replay step) in unit tests and on every route, main state and replay second in e2e. `08e438d`, `6d594df`

The scoped re-review (`.superpowers/sdd/2026-12-10-covered-plan-2b-web/final-rereview.md`) found one more Important issue, fixed with tests, and one Minor taken here:

- **N1** The I5 padding ran over the whole rail sentence, so a time in free text gained an invented a.m. ("appointment at 2:30" became "2:30 a.m.", a "4:25" duration became "4:25 a.m.", "can't do 2:30–4:00" became a.m.–a.m.). The shared reducer now spells its own clock where it writes it (ruling B1, text only): "8:00 a.m.–12:00 p.m. shift", "can do 9:00 a.m.–12:00 p.m.", "until 5:12 a.m.", "until 12:30 a.m.". The web no longer reads a whole sentence for times: `railEventText` spells only what the engine itself writes: in a released hold, a yes the rules don't allow and a person not called, the reason is split on "; " and each part that is an `evaluate.ts` reason template ("already booked 08:00–12:00", "quiet hours until 06:00", "unavailable 06:00–12:00 until 2027-03-01", "CPR expired 2026-11-30", "would reach 42 h") is spelled, while any other part is left as written; the catalog's suggested-rule sentence is spelled too. Decline reasons, the free-text parts of release reasons (the scheduler's words) and scheduler notes keep their times as written, and the 24-hour gate's doc says so: a time in free text may not be a clock time. `aaaff30`; the second re-review found that the first rewrite had stopped spelling `evaluate.ts` reasons in the released-hold and rules-say-no sentences (NB1), fixed in `2cacc1e` with engine-driven tests and two more states in the 24-hour gate (a rule-excluded yes, a hold released for two rule reasons).
- **N4** The runbook and this handoff give the image's absolute path, `node /app/dist/src/staff/cli.js` (the Dockerfile's `WORKDIR /app`), since `fly ssh console -C` need not start in the working directory.

## Engine follow-ups (not in this plan)
Questions for the owner. **Answered on 2026-12-12:** re-offer the earlier yeses first, end a hold by the shift's start, and keep "changed their mind". Both engine changes are built; see the end of `docs/superpowers/notes/2026-12-11-plan-2b-web-rulings.md`.

1. **Re-offer earlier yeses first?** On the held Board, after Minh's hold ended Covered called Rafael and then passed the shift to the scheduler. Ivan and Omar had both said yes and had been told they were not needed for now, and Covered never went back to them. Should the engine offer the shift again to people who already said yes before it calls anyone new, or before it escalates?
2. **How long should a hold last?** The hold on the same Board runs until 10:34 a.m. for an 8:00 a.m. shift, which is past the shift's start. Is that intended, or should a hold end no later than the shift's start (or earlier)?
3. **Pronoun in an engine reason.** The engine's release reason "Minh changed their mind" (pinned in `test/coordination/outcomes.test.ts`) uses a pronoun, while product copy never infers pronouns. Should the engine's wording avoid it (for example "Minh changed the answer")?

## Open
- The "Take the call yourself" button stays disabled until a public number exists.
- The first owner of an agency is made on the server: `fly ssh console -a <app> -C "node /app/dist/src/staff/cli.js --sandbox demo --name <first name>"` (live runbook, "First owner"). Later invites come from an owner in the app.
- `SESSION_SECRET` must be set in production before the first invite; startup fails without it. The owner generates and sets it (see the live runbook); no value is in the repository.
- The live run with real phones waits for the owner's approval of the items in the runbook.
