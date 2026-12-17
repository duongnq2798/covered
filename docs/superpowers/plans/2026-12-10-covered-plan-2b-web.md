# Covered Plan 2b (web track) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Runs after the engine plan** (`docs/superpowers/plans/2026-12-10-covered-plan-2b-engine.md`). At this plan's BASE the engine plan has already landed:
> - `src/web/staff-auth.ts` exports `interface StaffSession { staffId: string; sandboxId: string; name: string; role: "owner" | "scheduler" }`, `interface StaffAuth { sessionFor(req: FastifyRequest): StaffSession | null }`, `const noStaffAuth: StaffAuth`, and the pure gates `canReadTranscripts(kind, session, sandboxId): "full" | "masked" | "denied"` and `canApprove(kind, session, sandboxId): boolean`;
> - `buildServer` accepts `staffAuth?: StaffAuth` and the engine's routes call the gates;
> - `src/domain/types.ts` exports `SandboxKind = "demo" | "judge" | "agency"` and `sandboxes.kind` allows `'agency'`;
> - `StreamSnapshot` and `CampaignSummary` (in `src/shared/api.ts`) carry `source: "sim" | "live"`;
> - `src/main.ts` builds a campaign coordinator and passes `approve`.
>
> If any of these is missing when you start, stop and report it: do not re-implement engine work here.

> **Revision 2026-12-11 (writesonic direction).** The owner picked writesonic.com's UI/UX; spec §3.0, §3.3, §3.4, the first line of §3.5 and ruling 15 were rewritten and bind this plan (evidence: `research/UI_REFERENCES_2B.md` §4). What changed here:
> - **Task 3**: new steps 8–13 add the §3.0 palette (`--sunrise`, `--on-sunrise`, `--sunrise-wash`, `--sunrise-wash-deep`, `--spark`, `--on-spark`, `--ember`, `--on-ember`, `--ember-accent`, `--on-ember-muted`, `--ember-line`), prove every ratio §3.0 states, retire `--dawn` / `--dawn-ink` / `--on-dawn` ("orange never means a state"), make cards 16 px, h1/h2 tracking -0.04em, the pill eyebrow, the sunrise primary button (full width on phones) and Geist Mono outside disclosures gone from the global classes. Geist 600 already ships (checked, no font work).
> - **Task 6**: the avatar's live and wait tones lose the amber.
> - **Task 8**: rewritten. The hero is the Board itself playing the recorded run in a product frame on a peach band, with Lan's floating call-in card; no night sky, no street; the band warms over 720 ms when the shift is covered. Every `--art-*` token is deleted here.
> - **Task 9**: rewritten. The landing becomes the §3.4 loop (loop intro, 01 Hears, 02 Chooses, 03 Calls, 04 Books and tells, ember proof band, comparison table, Built for, ember limits band, closing CTA), every number computed from the run, today's 01–06 proof mapped into "For engineers". The footer leaves the night; every night token and `.night` is deleted here.
> - **Task 10**: Board styling per §3.5's first line (white cards, pill eyebrows, Geist 600, sunrise only for actions, mono only in Technical details, with a guard).
> - **Task 12**: a third gate, `palette.spec.ts` (no white text on `--spark`, no night surface).
> - **Task 13**: first-viewport assertions for the light hero and its frame; lenses updated.
> - Also changed: Goal, Architecture, Global Constraints, State matrix, rulings B14 and B15, new rulings B16–B24, File structure, Self-review. The engine contract above is unchanged.
>
> **Second pass 2026-12-11 (spec 950fc1e §3.5 "Gallery patterns" and §3.6; spec 1619e97 hero line; engine Tasks 3–4 on the branch).** Each pattern lives in the task that owns its screen, with tests:
> - **Task 2**: `ESCALATION_TEXT` gains the engine's `spend_ceiling` ("Needs you: today's call budget is used up."); the engine's `ESCALATION_WORD.spend_ceiling` in `web/src/board/words.ts` is kept as the engine wrote it.
> - **Task 5**: `InviteInfo` gains `invitedBy` (the inviting owner's name from `created_by`, `null` for a CLI invite), with route tests.
> - **Task 6**: the invite page is a single card (who invited you, three ticks from `inviteTicks(role)`, one "Create your passkey", "Works once, expires …" in small print); `/sign-in`'s only button is the passkey (tested); every dead-invite and network card is one sentence, one action and "ask your agency owner".
> - **Task 7**: a signed-out Board or replay is `SignedOutBoard`: the Board's faint, text-free frame behind one card with one link.
> - **Task 8**: phase tabs above the frame ("Call-in · Calling · Covered", times from the run) jump the run like the slider (`phaseTabs`, `currentPhase`).
> - **Task 9**: the hero line is "Built on Twilio Voice · an AI that says it's an AI" (no real-call claim beside a simulated run); each loop stop carries a vignette (`vignette()`: one quoted line, one outcome chip); the comparison's Covered column is raised and filled; the limits list has equal rows with ✕ in ink on a white disc.
> - **Task 10**, new Step 7: the event rail (time on the right, "· 12 s ago", quote cards), the "Next:" line from `escalateAt` only, the hatched "Not covered yet" block, "No open shifts" with a check for a call-out taken back, the source label beside the clock, Technical details remembered for the session.
> - Engine facts checked against the code: `source` on `StreamSnapshot` / `CampaignSummary` / `BoardState`; `followup.planned.toId` (not in `FollowupView`, which keeps `to`, "Sofia" / "Lan"); `boardAt` folds the id-ordered prefix (C10); `replay-page.test.tsx` already seeks to 17; `SandboxKind` gained `agency` (no web change).
> - Also changed: State matrix, rulings B25–B31, File structure, Self-review, Task 13 lens 4.
> - **Third pass**: Board rows and the rail quote `saidLine(l)`, built on the engine's new `Lane.decisiveLine` (mini-task after engine Task 6), so the end Board keeps Minh's yes; the rail test is back on the end Board (B27). The "Next" line stays `escalateAt`-only: Plan 2b adds no next-wave timer (B28).

**Goal:** Staff sign in with passkeys, and every page an agency owner or a judge sees (landing, Board, replay) speaks plain words on a light, warm canvas (spec §3.0), shows the Board itself calling three people at once with the first yes winning, and moves only when something real changes.

**Architecture:** Server side, a `PasskeyStaffAuth` (implements the engine's `StaffAuth`) reads a server-side session from an HttpOnly cookie; `/api/auth/*` routes run the WebAuthn ceremonies with `@simplewebauthn/server`; a CLI issues the first invite. Web side, one vocabulary module and one plain-language rule set feed every screen; one palette (`tokens.css`, spec §3.0) with one accent and one dark band; the landing's night street is replaced by a product frame (the Board's shift card and people rows, driven by the recorded run's own events) followed by the §3.4 loop; the Board is reordered around people, a "Needs you" card and a sentence feed, with every engineer detail moved behind "Technical details". Three new gates (plain-language scan, motion-follows-state, palette) join every 2a gate, whose thresholds do not move.

**Tech Stack:** TypeScript ESM, Node ≥ 22.19, Fastify 5.12, `node:sqlite`, zod 4, `@simplewebauthn/server` **14.2.0** (exact, runtime dependency), `@simplewebauthn/browser` **14.2.0** (exact, devDependency: bundled by Vite), React 19.3.1, Vite 8.4.2, CSS Modules over `web/src/styles/tokens.css`, vitest 5 (server project in Node, web project in happy-dom), Playwright 1.65.2 (Chromium, CDP virtual authenticator), axe 4.14.1, lhci 0.16.1.

**Spec:** `docs/superpowers/specs/2026-12-10-covered-plan-2b-design.md` (this plan implements §0, §3 in full including §3.0, the §4 rows `staff`, `passkeys`, `staff_sessions`, `staff_invites`, §5 `SESSION_SECRET`, the web part of §6, §7, and rulings 7–11 and 15 of §9). Research: `research/UI_REFERENCES_2B.md` §2A, §2B, §2D, §3, §4 (writesonic, the take/refuse list). Still-binding 2a rulings: `docs/superpowers/notes/2026-12-10-plan-2a-web-handoff.md` and `docs/superpowers/plans/2026-12-10-covered-plan-2a-web.md` (W1–W26, P1–P18).

## Global Constraints

- **No third-party scripts, fonts or trackers.** Nothing is loaded from another origin; CSP in `src/web/static.ts` stays `default-src 'self'`. The only new runtime code is `@simplewebauthn/server` (server) and `@simplewebauthn/browser` (bundled into the sign-in chunk).
- **Board words stay out of the landing entry chunk.** The existing `forbiddenInEntry` gate in `web/scripts/prerender.ts` keeps running; this plan adds the new Board-only and sign-in-only strings to it (Task 10, Task 6). Never weaken it.
- **Untrusted text only through the existing path.** Every caregiver, client, caller name, reason, quote and engine sentence renders through `UntrustedText` / `cleanUntrusted` (`web/src/ui/untrusted-text.tsx`). Initial avatars take their letter from `cleanUntrusted` output (Task 1 `initialOf`).
- **Motion tokens only from `web/src/motion.ts`** (mirrored in `tokens.css` as `--dur-*` / `--ease-*`; `web/test/tokens.test.ts` checks both directions). Animate `transform` and `opacity` only. Every animation this plan adds or touches uses a token, never a raw duration or curve.
- **Every animated element carries a `data-*` state attribute** and starts animating only when that state changes (Task 3 static guard, Task 12 e2e gate).
- **Reduced motion:** every transition becomes a crossfade of `--dur-reduced` (120 ms); nothing moves; no information is removed.
- **Never infer pronouns in product copy.** Use names ("Minh said yes", "Thanked Grace"), never he/she/they for a caregiver, caller or client.
- **No "Covered" or "booked" before the receipt exists.** A lane that said yes reads "Said yes" until `bookingFacts(...).laneBooked`; the status word "Covered", the stamp and "Booked" appear only when `board.status === "FILLED" && board.receipt`.
- **Every state is designed**: loading, empty, error, signed out, unsupported browser, cancelled prompt, expired / used / unknown invite, reconnecting, missing.
- **Plain words by default** (spec §3.1–3.2): no tool names, no "lane", no number followed by "ms", no ids (`c_`, `att_`, `bk_`, `cmp_`, `CA` + 32 hex) outside a `[data-technical]` ("Technical details") or `[data-engineers]` ("For engineers") disclosure.
- **Human time:** clock times like "5:02 a.m.", durations like "18 seconds"; never milliseconds in the default view. A simulated run never shows a measured millisecond anywhere (2a P13 stays).
- **Older eyes:** Board body text ≥ 17 px (`--step-body` at its 1440 value or larger); text contrast ≥ 4.5:1 on every surface (existing contrast test reads `tokens.css`).
- **Budgets never raised:** JS gzip landing ≤ 105 kB, heaviest route ≤ 125 kB, all JS ≤ 160 kB (`web/scripts/check-size.ts`); Lighthouse medians on `/`, `/status`, replay: performance ≥ 0.95, accessibility / best practices / SEO = 1; CLS = 0; axe clean; full keyboard path; reduced-motion e2e; zoom gates (20/24/32 px × 320/360/390); clip gate.
- **No spend:** no image generation, no paid API; avatars are initials drawn in CSS.
- **Visual language (spec §3.0):** light warm canvas (`--paper`, white `--surface` cards, `--sunrise-wash` bands); one accent, `--sunrise`, for primary buttons, the accent second line of headlines, step pills and highlights; `--spark` only as a fill or stroke that carries no text, or under `--on-spark` (ink) text, never white; `--ember` only for the proof band and the limits band; green and red mean states, orange never does. Geist 600 for headings; Geist Mono only inside `[data-technical]` / `[data-engineers]`; Instrument Serif italic only for words a person actually said (`voice="human"`), never for Covered's own lines. Never a logo wall, rating, testimonial, customer count, compliance badge, pop-up on load or chat widget.
- **Sessions:** cookie `__Host-covered_staff`, `HttpOnly; Secure; SameSite=Strict; Path=/`; 12 h idle, 7-day absolute; stored server-side as an HMAC of the token; the existing Origin check (`isSameOrigin`) guards every auth POST.
- **Never create a Supabase or any hosted database**; everything lives in the existing SQLite file.
- **Commits:** one per task at its last step, message ending with the trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never `git add .impeccable/`; stage named paths only.

## Review Focus

1. **A name that is empty, emoji-first, accented, CJK, bidi-wrapped or 200 characters long** must still give a readable initial avatar (first grapheme, upper-cased, or "?") and never break a row or leak control characters. Test: Task 1 `initialOf` cases; Task 10 people-row render with the hostile names.
2. **The same invite link opened in two tabs, or after 24 h, or after it was used** must enroll at most one passkey; the second ceremony gets a designed "already used" state, never a 500. Test: Task 5 "two verifies race one invite" and "expired / used invite" route tests; Task 6 invite-screen states.
3. **A passkey prompt the person cancels, a browser without WebAuthn, and a network drop mid-ceremony** must each end in a designed, retryable state, never a stuck spinner. Test: Task 6 sign-in screen state tests with a stubbed `@simplewebauthn/browser`.
4. **A Board opened (or reloaded) after the shift was already covered** must show the final order and the "Covered by Minh" stamp without playing the moment of covering; only a live fill plays it. Test: Task 11 "snapshot of a filled board never sets data-moment" unit test and e2e reload check.
5. **A session that expires (or a sign-out in another tab) while the scheduler is about to confirm a hold** must answer "Sign in to confirm. Nothing was booked." with a link back to this Board, and the hold card stays. Test: Task 7 approval 401 test; Task 5 idle-expiry boundary test (12 h exactly is expired).

## State matrix (screens this plan adds or changes)

| Screen | Loading | Empty / none | Error | Special |
|---|---|---|---|---|
| `/sign-in` | "Checking your sign-in" skeleton (h1 present) | — | "Couldn't reach Covered" + retry | unsupported browser; prompt open ("Waiting for your passkey…"); cancelled ("Sign-in was cancelled" + try again); no passkey on this device; signed in (name, role, sign out, owner panel) |
| `/invite/:token` | "Checking this invite" skeleton | unknown invite (404) | network error + retry ("ask your agency owner") | open: one card, who invited, three ticks, one button, "Works once, expires …"; expired (410), used (410), each a card with one sentence, one link and "Ask your agency owner for a new invite."; unsupported browser, prompt open, cancelled, already registered on this device, done (signed in, link to Board list) |
| Header chip (lazy pages only) | nothing rendered (no layout shift: chip area reserved at fixed width) | "Staff sign-in" link | link stays | signed in: initial avatar + first name, menu-less link to `/sign-in` |
| Landing hero (product frame) | first frame prerendered (CLS 0): shift card, three rows "Ringing…", Lan's card | run with no first wave: Lan's card + "Nobody could be called under the rules." | error boundary keeps copy and CTAs ("The run can't be drawn") | reduced motion: final frame + sentence list; hidden tab pauses; band warm only with the receipt |
| Landing loop sections | static from the run (no fetch) | a run without a booking: no big number ("This run has no booking, so there is no time to show."), "Nothing was booked in this run." | — | no follow-up planned: "No family call is planned in this run."; no one ruled out: "Nobody was ruled out in this run." |
| Board | 2a skeleton | nothing needs you → no "Needs you" region; call-out taken back (CANCELLED) → "No open shifts" with a check, panel frames kept ("Nobody was called.", "Nothing yet.") | 2a error / missing / unreachable | signed out (401) → the Board's faint frame behind "Sign in to see this Board" (one link); uncovered → hatched "Not covered yet"; moment of covering (live only) |
| Approval ("Needs you") | 2a phases | — | 2a HTTP map + 401 "Sign in to confirm. Nothing was booked." | hold deadline and consequence in words |
| Replay | 2a skeleton | 2a missing | 2a error | signed out (401) → the same faint frame behind "Sign in to see this replay"; source label from the summary |

## Rulings on spec ambiguity (B-rulings; 2a rulings stay unless named here)

- **B1. Ruling: the reducer's timeline sentences move to the §3.2 vocabulary inside `src/shared/board-reducer.ts` (text only, no state change). Narrowly overturns 2a P1 ("the engine is never edited to fit the web").** Why: the feed is one fold shared by live Board, reload, replay and landing; a web-side rewrite would need the raw events the Board no longer holds after a snapshot. Cost: pinned sentences in the reducer test and engine tests are updated in the same task (Task 2); "Booked X for C." stays word for word because it arrives with the receipt.
- **B2. Ruling: the hero stamp reads "Covered in {n} seconds" from the run's own `timeToFillMs`, and its second line names the follow-ups as planned ("Next: Covered lets Sofia know and calls Lan back."), not "were told".** Why: spec §3.3's "41 seconds" and "were told" are not in the recorded run (fill is 18 s; the run holds `followup.planned`, no event proves a follow-up call happened), and 2a P14 says every number comes from the run. Cost: the stamp is longer than the spec's; it changes by itself when a real run with `followup.done` events replaces the simulated one.
- **B3. Ruling: in the demo run the "others" settle into their real words ("Left a message", "Couldn't make it"), not "Thanked, not needed".** Why: the run says so (Grace's voicemail, Rosa's decline); "Thanked, not needed" is used whenever a lane was answered and then stopped because the shift was covered (`cancelled` with `answeredAt`). Cost: none.
- **B4. Ruling: 2a's `BOARD_SOURCE = "sim"` constant is removed; the Board and replay read `source` from the snapshot / summary (spec §3.7).** Labels: "Simulated run" / "Real calls". The landing's run file stays the simulated run until the owner approves a real one (spec §3.3).
- **B5. Ruling: the roster strip stays, inside the shift card, as a static picture; its `gap-pulse` loop is removed.** Why: spec §3.5 omits the strip but it is 2a's metaphor; the people rows now carry the ringing motion and one motion means one sayable change. Cost: the strip no longer signals "dialing" by itself.
- **B6. Ruling: the landing makes no session request.** The header chip appears only on lazy pages (Board, replay, status, sign-in); the landing footer carries a "Staff sign-in" link. Why: no extra request or layout risk on the Lighthouse-gated first paint. Cost: a signed-in owner does not see their chip on `/`.
- **B7. Ruling: 2a's footer fact "No trackers · No cookies" becomes "No trackers · One cookie, only when staff sign in".** Section 06 says the same. Why: the session cookie exists now.
- **B8. Ruling: the owner's in-app invite panel lives on `/sign-in` in its signed-in state** (spec names only `/sign-in`, `/invite/:token` and a chip). Cost: none; no new route.
- **B9. Ruling: the Board's "Needs you" region renders only when something needs the scheduler** (a hold, an escalation, a flag or a rule proposal). 2a's always-present "Needs the scheduler" panel with "Nothing needs the scheduler right now." is removed. Why: spec §3.5 "only when engine holds a decision". Cost: 2a tests pinning the empty sentence are replaced.
- **B10. Ruling: the 2a Snap (`snap-win`, `snap-dim`, `snap-fill`, `snap-rise`) is replaced by the moment of covering**; `data-snap` and `useSnap` (window `DURATION.snap`, 1200 ms) stay as its trigger, so 2a's "only a live fill plays it" rule holds.
- **B11. Ruling: initial avatars take the first grapheme of the cleaned name and a tone from the person's state, never a colour derived from the name.** Why: colour by name would read as meaning. Cost: avatars of the same state look alike; the name is always beside them.
- **B12. Ruling: `/api/auth/*` takes the relying party (`rp.id`, `rp.origin`) from `buildServer` deps, not from `config.baseUrl` inside the route.** `main.ts` derives it from `PUBLIC_BASE_URL`; the e2e server passes `localhost:4173`. Why: WebAuthn refuses an IP as RP ID, and e2e runs on `127.0.0.1`. Cost: one more dependency field.
- **B13. Ruling: passkeys require resident keys and user verification** (`residentKey: "required"`, `userVerification: "required"`), so sign-in never asks for a name. Cost: very old security keys without discoverable credentials cannot enroll; the invite screen says so.
- **B14. Ruling: the hero primary CTA becomes "See a morning, start to finish"** (spec §3.3), still pointing at the replay; the disabled "Take the call yourself" with "Opens once Covered has a public phone number." stays (2a CTA ruling) and is the spec's outline secondary. Both go full width on phones (§3.0). The closing call to action repeats the same two.
- **B15. Ruling: Lan's floating call-in card (spec §3.3 "with her quoted line") shows the call-in as recorded ("Called in sick · 5:02 a.m.") and, once it exists, what Lan hears (`callerHears`) under the label "Lan hears", in the product voice.** The run holds no transcript of Lan's own words and 2a W10 forbids inventing one; the line Lan hears is Covered speaking, so it is not set in Instrument Serif (§3.0 keeps the serif for words a person said). Cost: the card has no serif quote in the demo run.
- **B16. Ruling: `--dawn`, `--dawn-ink` and `--on-dawn` are retired in Task 3; the "live" and "wait" tones become ink (a solid ink edge while ringing or talking, a dashed edge while waiting), always beside their glyph and word.** Why: §3.0 "orange never means a state", and `--dawn` (#C2700A) is orange. The hold-to-confirm wipe keeps its covered green (2a, `approval-css.test.ts`): it is the state the hold creates. Cost: six small CSS edits in Task 3; ringing rows look calmer.
- **B17. Ruling: the footer leaves the night for `--sunken` (Task 9), so the site has one dark surface, `--ember`, used only by the proof band and the limits band.** Why: §3.0 "one dark band … for the proof-number band and the limits band only"; a navy footer would be a second dark band and keep the whole night palette alive. Cost: the 2a navy footer goes.
- **B18. Ruling: the proof band's "rules checked" fact is the number of people checked against the rules (`candidates + excluded + needsApproval`, "25 people checked against your rules" in the demo run).** Why: the run records who was checked, not how many rule evaluations ran; any other count would be invented (2a P14). Cost: it counts people, not rules.
- **B19. Ruling: the frame band's "slightly deeper wash" is `--sunrise-wash-deep` #FFE8D6, a layer faded in by opacity (the 720 ms `--dur-story` warming), and it never carries `--sunrise` text (4.38:1).** Why: motion is transform and opacity only; ink, muted, green and red stay ≥ 4.5:1 at both ends of the fade. Cost: one more surface token.
- **B20. Ruling: "01 Hears" shows the call-out as Covered recorded it (who, why, which shift, when) and Covered's recorded line to the caller; the caller's own lines appear only when a run records them.** Why: spec §3.4 asks for "the caller's lines and Covered's lines", but the run has no call-in transcript (B15, 2a W10). Cost: the vignette is shorter than the spec's until a real run records the call-in.
- **B21. Ruling: in "04 Books and tells" the three items are "The family", "The others" and the caller's name, each worded from the run: planned follow-ups read "Covered will tell Sofia:" / "Covered will call Lan back:" with the planned line, and "The others" lists each other person's recorded final word ("Grace: Left a message").** Why: the run holds `followup.planned`, not a finished call (B2), and nobody in it was thanked (B3); the spec's past-tense titles ("Told the family", "Thanked the others", "Called Lan back") would claim what the run does not show. "Thanked" appears only for a person whose word is "Thanked, not needed". Cost: titles differ from the spec's.
- **B22. Ruling: the landing's 02 card uses the spec's heading "Why these people", so that string leaves `BOARD_ONLY_COPY` in `web/scripts/prerender.ts` (Task 9).** The chunk canary keeps "Tool calls", "Escalates to the scheduler in", "Auto-book the first yes", "Covered before the deadline", and gains Task 10's "Technical details", "Who we're calling", "Needs you". Cost: one fewer canary string.
- **B23. Ruling: every Covered cell of the comparison table carries the event type that proves it, and a test checks the recorded run holds that event; the other two columns describe the kind of tool fairly, never a named product.** Why: spec §3.4 "Covered's cells are only things this build does", made checkable. Cost: fewer, plainer rows.
- **B24. Ruling: "every section keeps a For engineers disclosure" covers the nine content sections of §3.4; the closing call to action makes no claim and carries none, and the hero keeps its event list instead.** The hero eyebrow is exactly "For home-care agencies" (§3.3): the 2a start time leaves it (Lan's card carries "5:02 a.m."), and so does its test. Cost: none.
- **B25. Ruling: the hero's three phase tabs are Call-in (`campaign.created`), Calling (the first `attempt.answered`, else the first `attempt.dialing`) and Covered (`shift.filled`, only if present), and a tab at the same instant as the one before it is dropped** — why: the demo run dials at the call-in's own millisecond, so a "Calling" tab at the dial would show the same frame as "Call-in"; the first answer is the first moment the calls look different. Times show seconds (all three fall at 5:02). The slider stays (keyboard, e2e and fine seeking). Cost: "Calling" is 7 s into the run, not at the dial.
- **B26. Ruling: the limits band's ✕ is ink on a white (`--on-ember`) disc** — why: the spec says ink, not red, and bare ink on `--ember` would not read; the disc keeps it ink. Cost: one small shape per row.
- **B27. Ruling (coordinator, third pass): the Board's quoted words are `saidLine(l)`: the engine's frozen `Lane.decisiveLine` (mini-task after engine Task 6), else the latest held caregiver turn while the call is live; the rail also shows every held caregiver turn, and a decline with no words shows the person's reason** — why: `turns` keeps only the last three, so Minh's yes would roll out of the end Board. The rail places a decisive line whose turn is no longer held at the end of that call and shows no time for it, because `decisiveLine` carries no time and the rail never shows a time it does not know. Cost: on the end Board, Minh's quote card has no time of its own. The hero frame quotes nobody (its rows are state words only), so it does not change; 03 Calls reads the whole transcript from the run's events.
- **B28. Ruling: the "Next" line is the engine's `escalateAt` only: "Next: if nobody says yes by 5:10 a.m., Covered calls you."** — why: the snapshot has no next-wave time, so the spec's "calls 3 more people" form cannot be computed and is never typed. Plan 2b adds no next-wave timer (coordinator, third pass). Cost: none.
- **B29. Ruling: "an empty Board" is a Board whose call-out was taken back (`CANCELLED`): it shows "No open shifts" with a check and keeps every panel's frame** — why: there is no Board index route (`src/shared/routes.ts`), so the only empty Board is a cancelled one. "Needs you" still renders only when needed (B9). Cost: none.
- **B30. Ruling: the invite page names the inviter from `staff_invites.created_by` through a new `InviteInfo.invitedBy` (Task 5); a CLI invite says "Your agency invited you to Covered"** — why: spec §3.6 "who invited you", and the column already exists. Cost: one store lookup per invite view.
- **B31. Ruling: the loop's step vignettes sit in the intro's four stops, not inside the step sections** — why: each step section already shows the same lines in full (the 01 reply, the 02 sentences, the 04 family line), and a second copy in the same section would read twice. Cost: the quotes appear twice on the page, once as a teaser per stop.

## File structure

```
src/
  staff/
    tokens.ts            NEW  random tokens, HMAC hashing, ids
    store.ts             NEW  SQL for staff, passkeys, staff_sessions, staff_invites
  web/
    passkey-auth.ts      NEW  PasskeyStaffAuth implements StaffAuth; cookie read/write
    auth-routes.ts       NEW  /api/auth/* (WebAuthn ceremonies, session, invites)
  shared/
    auth-api.ts          NEW  request/response shapes shared with the web
    routes.ts            MOD  signIn and invite pages, safeNext()
    board-reducer.ts     MOD  timeline sentences in §3.2 words (B1)
  config.ts              MOD  SESSION_SECRET (if the engine did not add it)
  server.ts              MOD  passkeys dep → registerAuthRoutes
  main.ts                MOD  build PasskeyStaffAuth, pass staffAuth + passkeys
db/schema.sql            MOD  four staff tables
scripts/
  staff-invite.ts        NEW  npm run staff:invite
  e2e-server.ts          MOD  passkeys on localhost:4173, fixed invites
  e2e-invites.ts         NEW  E2E_INVITES (fixed invite tokens)
web/index.html           MOD  theme-color is --paper (Task 9)
web/src/
  motion.ts              MOD  settle, spring, ring tokens + EASING.spring
  styles/tokens.css      MOD  motion mirrors; §3.0 palette (Task 3); --dawn* retired (Task 3); --art-* deleted (Task 8); night palette deleted (Task 9)
  styles/base.css        MOD  -0.04em tracking, pill eyebrow, mono only in disclosures, .ember band (Task 3); .night deleted (Task 9)
  words/
    vocabulary.ts        NEW  initialOf, humanDuration, plainReason, personLook, followupLine
    plain-language.ts    NEW  banned patterns + plainLanguageViolations()
  ui/
    state-words.ts       MOD  §3.2 words
    avatar.tsx(.module.css)          NEW  initial avatar
    crossfade-word.tsx(.module.css)  NEW  240 ms status-pill crossfade
    for-engineers.tsx(.module.css)   NEW  ForEngineers (landing); TechnicalDetails lives in board/
    source-label.tsx     NEW  "Simulated run" / "Real calls"
    page-frame.tsx, site-header.tsx, site-footer.tsx  MOD  account slot, footer facts; tone prop gone, footer light (Task 9)
    pill.module.css      MOD  sunrise primary, ink outline secondary, full width on phones (Task 3); night variants gone (Task 9)
    proof-line.module.css, status-chip.module.css  MOD  no mono, no amber (Task 3)
    states.module.css    MOD  breathe tied to data-state
  staff/
    use-staff-session.ts NEW  GET /api/auth/session
    staff-chip.tsx       NEW  header chip
    ceremony.ts          NEW  wraps @simplewebauthn/browser, maps errors to states
  pages/
    sign-in-page.tsx(.module.css)    NEW
    invite-page.tsx                  NEW  single card; inviteTicks(); dead and error cards say whom to ask
    board-page.tsx, replay-page.tsx  MOD  signed-out states, chip, source
  landing/
    hero-frame.ts        NEW  pure frameCast(), heroFrame(), frameLabel(), phaseTabs(), currentPhase()
    product-frame.tsx, product-frame.module.css  NEW  the Board in a frame on a peach band + Lan's floating card
    loop.ts              NEW  LOOP_STOPS, proofFacts(), callSteps(), comparison(), BUILT_FOR, vignette()
    hero.tsx, hero.module.css        MOD  light canvas, two-line headline, frame instead of street
    sections.tsx, sections.module.css, call-path.ts  MOD  the §3.4 loop; For engineers in every section
    street.ts, street-scene.tsx, street.module.css   DELETE
  replay/scrubber.module.css         MOD  no mono (Task 8); night variants gone (Task 9)
  status/live-line.module.css        MOD  muted on the light hero (Task 8)
  board/
    board-view.tsx, board.module.css MOD  §3.5 order
    shift-card.tsx       NEW
    people.tsx, people.module.css    NEW  "Who we're calling"
    needs-you.tsx        NEW  (wraps ApprovalCard, escalation, flags, proposals)
    why-panel.tsx, receipt-card.tsx  MOD  plain words
    timeline.tsx         MOD  the event rail: railItems(), time on the right, quote cards
    signed-out.tsx       NEW  SignedOutBoard: faint frame behind one card (Board and replay)
    technical-details.tsx            NEW  tool chips, ids, latency, raw events; open state remembered for the session
    use-flip.ts          NEW  winner-row reorder for the moment of covering
    lane-card.tsx(.module.css), needs-scheduler.tsx, escalation.tsx  DELETE (content moved)
    stream.ts, use-campaign-stream.ts  MOD  source, signed_out
  approval/use-approval.ts, approval-card.tsx  MOD  401, no booking id in words
  replay/run-source.ts   MOD  summary fetch for source, signed_out
web/test/ …               tests per task
web/e2e/
  passkey.spec.ts        NEW
  plain-language.spec.ts NEW
  motion-state.spec.ts   NEW
  palette.spec.ts        NEW  no white text on --spark, no night surface
  (existing specs updated where their pinned words change)
```

---

### Task 1: Plain words: the vocabulary and the plain-language rules

The one place every screen gets its words (spec §3.1, §3.2, research §2B). Pure modules: no JSX, no CSS, safe for the landing entry chunk.

**Files:**
- Create: `web/src/words/vocabulary.ts`
- Create: `web/src/words/plain-language.ts`
- Modify: `web/src/ui/state-words.ts` (LANE_STATE, SAID_YES, CAMPAIGN_STATUS words)
- Modify: `web/src/board/words.ts` (WRAP_UP words)
- Modify: `web/src/ui/mono-timer.tsx` (label "Time open" → "Open for")
- Test: `web/test/vocabulary.test.ts`, `web/test/plain-language.test.ts`
- Modify tests that pin the old words: `web/test/ui.test.tsx`, `web/test/board-view.test.tsx`, `web/test/lane-card.test.tsx`, `web/test/roster.test.tsx`, `web/test/panels.test.tsx`, `web/test/landing.test.tsx`, `web/e2e/board.spec.ts`

**Interfaces:**
- Consumes: `Lane`, `LaneState`, `FollowupView` from `@shared/board-reducer`; `FollowupKind` from `@shared/events`; `Booking`, `bookingFacts` from `web/src/board/booking-facts.ts`; `cleanUntrusted` from `web/src/ui/untrusted-text.tsx`; `StateLook`, `laneStateLook` from `web/src/ui/state-words.ts`.
- Produces (all in `web/src/words/vocabulary.ts` unless noted):
  - `initialOf(name: string): string`: first letter, number or emoji grapheme of the cleaned name, upper-cased; `"?"` when none.
  - `humanDuration(ms: number): string`: `"18 seconds"`, `"1 minute"`, `"2 minutes 5 seconds"`, `"1 hour 3 minutes"`; never "ms".
  - `plainReason(reason: string): string`: `"42 h"` → `"42 hours"`, `"2026-11-30"` → `"Nov 30"`, `"08:00"` → `"8:00 a.m."`.
  - `notCalledLine(firstName: string, reason: string): string`: `"Tuan: would reach 42 hours"`.
  - `personLook(lane: Lane, booking: Booking): StateLook`: the status word beside a person (adds "Covered" and "Thanked, not needed").
  - `type PersonState = "waiting" | "ringing" | "talking" | "yes" | "covered" | "settled"` and `personState(lane: Lane | undefined, booking: Booking): PersonState`: the `data-state` value every animated person element carries.
  - `followupLine(followups: readonly FollowupView[]): string | null`: `"Next: Covered lets Sofia know and calls Lan back."`.
  - In `web/src/words/plain-language.ts`: `PLAIN_RULES: readonly { rule: string; pattern: RegExp }[]` and `plainLanguageViolations(text: string): { rule: string; match: string }[]`.

- [ ] **Step 1: Write the failing vocabulary tests**

```ts
// web/test/vocabulary.test.ts
import { foldEvents, type Lane } from "@shared/board-reducer";
import { describe, expect, it } from "vitest";
import { demoRun } from "../src/runs/demo-run";
import { followupLine, humanDuration, initialOf, notCalledLine, personLook, personState, plainReason } from "../src/words/vocabulary";

const filled = foldEvents(demoRun.events);
const booking = { status: filled.status, receipt: filled.receipt };
const open = { status: "DIALING" as const, receipt: null };
const lane = (name: string) => filled.lanes.find((l) => l.firstName === name)!;

describe("initialOf (Review Focus 1)", () => {
  it.each([
    ["Minh", "M"], ["  grace ", "G"], ["Ánh", "Á"], ["李娜", "李"], ["👩🏽‍⚕️ Rosa", "👩🏽‍⚕️"],
    ["\u202Eevil", "E"], ["", "?"], ["   ", "?"], ["\u200B\u200B", "?"], ["(Lan)", "L"], ["x".repeat(200), "X"],
  ])("%j → %j", (name, want) => expect(initialOf(name)).toBe(want));
});

describe("humanDuration", () => {
  it.each([
    [0, "0 seconds"], [999, "0 seconds"], [1_000, "1 second"], [18_000, "18 seconds"], [60_000, "1 minute"],
    [125_000, "2 minutes 5 seconds"], [3_780_000, "1 hour 3 minutes"], [-5_000, "0 seconds"],
  ])("%d ms → %j", (ms, want) => expect(humanDuration(ms)).toBe(want));
});

describe("plainReason and notCalledLine", () => {
  it("spells hours, dates and 24-hour times", () => {
    expect(plainReason("would reach 42 h")).toBe("would reach 42 hours");
    expect(plainReason("CPR expired 2026-11-30")).toBe("CPR expired Nov 30");
    expect(plainReason("quiet hours until 08:00")).toBe("quiet hours until 8:00\u00A0a.m.");
    expect(plainReason("already booked 08:00–12:00")).toBe("already booked 8:00\u00A0a.m.–12:00\u00A0p.m.");
    expect(plainReason("can't be around dog")).toBe("can't be around dog");
  });
  it("puts the name first, then the reason", () => {
    expect(notCalledLine("Tuan", "would reach 42 h")).toBe("Tuan: would reach 42 hours");
  });
});

describe("personLook and personState", () => {
  it("says what happened to each person in the demo run, Covered only with the receipt", () => {
    expect(personLook(lane("Minh"), booking).word).toBe("Covered");
    expect(personLook(lane("Grace"), booking).word).toBe("Left a message");
    expect(personLook(lane("Rosa"), booking).word).toBe("Couldn't make it");
    expect(personLook(lane("Minh"), open).word).toBe("Said yes");
  });
  it("thanks someone who picked up and was stopped because the shift was covered", () => {
    const answered: Lane = { ...lane("Grace"), state: "cancelled", answeredAt: "2026-12-10T10:02:10.000Z" };
    expect(personLook(answered, booking).word).toBe("Thanked, not needed");
    expect(personLook({ ...answered, answeredAt: null }, booking).word).toBe("Not needed anymore");
  });
  it("maps lanes to the data-state the motion follows", () => {
    expect(personState(undefined, booking)).toBe("waiting");
    expect(personState({ ...lane("Minh"), state: "ringing" }, open)).toBe("ringing");
    expect(personState({ ...lane("Minh"), state: "talking" }, open)).toBe("talking");
    expect(personState(lane("Minh"), open)).toBe("yes");
    expect(personState(lane("Minh"), booking)).toBe("covered");
    expect(personState(lane("Rosa"), booking)).toBe("settled");
  });
});

describe("followupLine", () => {
  it("names the planned follow-ups by name, never by pronoun, and never says they happened", () => {
    expect(followupLine(filled.followups)).toBe("Next: Covered lets Sofia know and calls Lan back.");
    expect(followupLine([])).toBeNull();
  });
});
```

- [ ] **Step 2: Write the failing plain-language tests**

```ts
// web/test/plain-language.test.ts
import { foldEvents } from "@shared/board-reducer";
import { describe, expect, it } from "vitest";
import { demoRun } from "../src/runs/demo-run";
import { CAMPAIGN_STATUS, LANE_STATE, REASON_WORD, SAID_YES } from "../src/ui/state-words";
import { plainLanguageViolations } from "../src/words/plain-language";

const rules = (text: string) => plainLanguageViolations(text).map((v) => v.rule);

describe("plainLanguageViolations", () => {
  it.each([
    ["accept_shift ran", "tool name"], ["Lane 2 is ringing", "the word lane"], ["took 812 ms", "milliseconds"],
    ["took 812ms", "milliseconds"], ["booking bk_1", "record id"], ["att_9f2 ended", "record id"], ["c_12 created", "record id"],
    ["cmp_demo_run", "record id"], [`CA${"a1".repeat(16)}`, "call id"], ["Wave 2: calling", "wave"], ['{"type":"x"}', "raw data"],
  ])("%j breaks %j", (text, rule) => expect(rules(text)).toContain(rule));

  it.each(["Minh said yes.", "Covered in 18 seconds", "Calling Minh, Grace and Rosa at once.", "5:02 a.m.", "Mrs. Alvarez's 8:00–12:00 shift", "Plan B is fine", "emails"])(
    "%j is plain", (text) => expect(rules(text)).toEqual([]),
  );

  it("every status and state word is plain", () => {
    const words = [...Object.values(LANE_STATE), ...Object.values(CAMPAIGN_STATUS), SAID_YES].map((l) => l.word).concat(Object.values(REASON_WORD));
    for (const w of words) expect(rules(w), w).toEqual([]);
  });

  // Task 2 flips this to it(...).
  it.fails("every sentence the demo run's feed says is plain", () => {
    for (const t of foldEvents(demoRun.events).timeline) expect(rules(t.text), t.text).toEqual([]);
  });
});
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `npx vitest run --project web web/test/vocabulary.test.ts web/test/plain-language.test.ts`
Expected: FAIL with "Failed to resolve import "../src/words/vocabulary"" (and the same for `plain-language`).

- [ ] **Step 4: Write `plain-language.ts`**

```ts
// web/src/words/plain-language.ts
// Spec §3.8: words an agency owner should never meet in a default view. The unit test and the e2e scan
// (web/e2e/plain-language.spec.ts) share this one list. Allowed only inside [data-technical] or [data-engineers].

export interface PlainRule { rule: string; pattern: RegExp }

export const PLAIN_RULES: readonly PlainRule[] = [
  // Every engine tool is snake_case (accept_shift, report_callout, set_followup_preference, …); so is every rule type.
  { rule: "tool name", pattern: /\b[a-z]+(?:_[a-z]+)+\b/ },
  { rule: "the word lane", pattern: /\blanes?\b/i },
  { rule: "milliseconds", pattern: /\d\s*ms\b/i },
  { rule: "record id", pattern: /\b(?:cmp|att|bk|po|pr|cg|cl|sh|st|c)_[A-Za-z0-9-]+/ },
  { rule: "call id", pattern: /\bCA[0-9a-f]{32}\b/ },
  { rule: "wave", pattern: /\bwave\s*\d/i },
  { rule: "raw data", pattern: /[{[]\s*"[A-Za-z_]+"\s*:/ },
];

export function plainLanguageViolations(text: string): { rule: string; match: string }[] {
  const out: { rule: string; match: string }[] = [];
  for (const { rule, pattern } of PLAIN_RULES) {
    const m = pattern.exec(text);
    if (m) out.push({ rule, match: m[0] });
  }
  return out;
}
```

- [ ] **Step 5: Write `vocabulary.ts`**

```ts
// web/src/words/vocabulary.ts
import type { FollowupView, Lane } from "@shared/board-reducer";
import type { FollowupKind } from "@shared/events";
import { bookingFacts, type Booking } from "../board/booking-facts";
import { laneStateLook, type StateLook } from "../ui/state-words";
import { cleanUntrusted } from "../ui/untrusted-text";

// Spec §3.2. Pure: no JSX, no CSS, no clock. The landing imports this, so it stays small.

const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });

/** The letter on an initial avatar (ruling B11): first letter, digit or emoji of the cleaned name, upper-cased; "?" when none. */
export function initialOf(name: string): string {
  for (const { segment } of graphemes.segment(cleanUntrusted(name, 40))) {
    if (/[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(segment)) return segment.toLocaleUpperCase("en-US");
  }
  return "?";
}

const unit = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Human time for durations (spec §3.1): whole seconds, never milliseconds. */
export function humanDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return m > 0 ? `${unit(h, "hour")} ${unit(m, "minute")}` : unit(h, "hour");
  if (m > 0) return s > 0 ? `${unit(m, "minute")} ${unit(s, "second")}` : unit(m, "minute");
  return unit(s, "second");
}

const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function clock24(hh: string, mm: string): string {
  const h = Number(hh);
  return `${h % 12 === 0 ? 12 : h % 12}:${mm}\u00A0${h < 12 ? "a.m." : "p.m."}`;
}

/** Engine reasons are short notes ("would reach 42 h", "CPR expired 2026-11-30"); this spells them for people. */
export function plainReason(reason: string): string {
  return cleanUntrusted(reason, 120)
    .replace(/\b(\d+)\s?h\b/g, "$1 hours")
    .replace(/\b\d{4}-(\d{2})-(\d{2})\b/g, (_m, mo: string, d: string) => `${MONTH[Number(mo) - 1] ?? mo} ${Number(d)}`)
    .replace(/\b([01]\d|2[0-3]):([0-5]\d)\b/g, (_m, hh: string, mm: string) => clock24(hh, mm));
}

/** "Not called" and "Needs your OK" rows in "Why these people": the name first, the rule as a sentence. */
export function notCalledLine(firstName: string, reason: string): string {
  return `${cleanUntrusted(firstName, 40)}: ${plainReason(reason)}`;
}

const THANKED: StateLook = { word: "Thanked, not needed", glyph: "stopped", tone: "quiet" };

/** The word beside a person (spec §3.2). "Covered" only for the lane that holds the receipt. */
export function personLook(lane: Lane, booking: Booking): StateLook {
  if (lane.state === "cancelled" && lane.answeredAt !== null) return THANKED;
  return laneStateLook(lane.state, bookingFacts(lane, booking).laneBooked);
}

export type PersonState = "waiting" | "ringing" | "talking" | "yes" | "covered" | "settled";

/** The data-state every animated person element carries; motion is keyed to its changes (spec §3.8). */
export function personState(lane: Lane | undefined, booking: Booking): PersonState {
  if (!lane) return "waiting";
  switch (lane.state) {
    case "dialing": case "ringing": return "ringing";
    case "talking": case "machine": return "talking";
    case "won": return bookingFacts(lane, booking).laneBooked ? "covered" : "yes";
    case "held": case "partial": return "yes";
    case "released": case "declined": case "opted_out": case "lost_race": case "ineligible": case "no_answer": case "busy":
    case "voicemail": case "hung_up": case "cancelled": case "failed": case "no_response": case "talk_limit":
      return "settled";
    default: {
      const unreachable: never = lane.state;
      return unreachable;
    }
  }
}

const FOLLOWUP_VERB: Record<FollowupKind, (to: string) => string> = {
  family: (to) => `lets ${to} know`,
  callback: (to) => `calls ${to} back`,
  replacement: (to) => `calls ${to} back to confirm`,
  hold_released: (to) => `tells ${to} the hold ended`,
};

/** The stamp's second line (ruling B2): planned, so it says "Next", never "were told". */
export function followupLine(followups: readonly FollowupView[]): string | null {
  if (followups.length === 0) return null;
  const parts = followups.map((f) => FOLLOWUP_VERB[f.kind](cleanUntrusted(f.to, 40)));
  const joined = parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return `Next: Covered ${joined}.`;
}
```

(`laneStateLook("won", true)` returns `LANE_STATE.won`, whose word becomes "Covered" in Step 6, so `personLook` needs no special case for the winner. If the engine plan added `FollowupKind` members, the `Record` fails the build: add a verb for each in the same style.)

- [ ] **Step 6: Change the state words to spec §3.2**

In `web/src/ui/state-words.ts` replace the `LANE_STATE`, `SAID_YES` and `CAMPAIGN_STATUS` bodies (keys, glyph names and the `Record<…>` types stay; the comment above `SAID_YES` now reads "so "Covered" waits for it"):

```ts
export const LANE_STATE: Record<LaneState, StateLook> = {
  dialing: { word: "Ringing…", glyph: "ring", tone: "live" },
  ringing: { word: "Ringing…", glyph: "ring", tone: "live" },
  talking: { word: "Talking…", glyph: "talk", tone: "live" },
  machine: { word: "Leaving a message…", glyph: "voicemail", tone: "live" },
  won: { word: "Covered", glyph: "check", tone: "good" },
  held: { word: "Waiting for you to confirm", glyph: "hourglass", tone: "wait" },
  released: { word: "Hold ended", glyph: "stopped", tone: "quiet" },
  declined: { word: "Couldn't make it", glyph: "declined", tone: "quiet" },
  partial: { word: "Can do part of it", glyph: "hatch", tone: "wait" },
  opted_out: { word: "Asked not to be called", glyph: "strike", tone: "quiet" },
  lost_race: { word: "Someone else took it first", glyph: "stopped", tone: "quiet" },
  ineligible: { word: "Can't take it under your rules", glyph: "ban", tone: "quiet" },
  no_answer: { word: "No answer", glyph: "unreached", tone: "quiet" },
  busy: { word: "Line busy", glyph: "unreached", tone: "quiet" },
  voicemail: { word: "Left a message", glyph: "unreached", tone: "quiet" },
  hung_up: { word: "Hung up", glyph: "hangup", tone: "quiet" },
  cancelled: { word: "Not needed anymore", glyph: "stopped", tone: "quiet" },
  failed: { word: "Call didn't go through", glyph: "cross", tone: "bad" },
  no_response: { word: "No answer", glyph: "unreached", tone: "quiet" },
  talk_limit: { word: "Call ran long", glyph: "clock", tone: "quiet" },
};

export const SAID_YES: StateLook = { word: "Said yes", glyph: "talk", tone: "wait" };

export const CAMPAIGN_STATUS: Record<CampaignStatus, StateLook> = {
  CREATED: { word: "Starting", glyph: "dot", tone: "live" },
  RANKING: { word: "Choosing who to call", glyph: "clock", tone: "live" },
  DIALING: { word: "Calling", glyph: "ring", tone: "live" },
  PENDING_APPROVAL: { word: "Waiting for you to confirm", glyph: "hourglass", tone: "wait" },
  PARTIAL_PENDING: { word: "Part of it is offered", glyph: "hatch", tone: "wait" },
  FILLED: { word: "Covered", glyph: "check", tone: "good" },
  ESCALATED: { word: "Needs you", glyph: "person", tone: "bad" },
  HANDED_OFF: { word: "Handed to a person", glyph: "person", tone: "quiet" },
  CANCELLED: { word: "Called off", glyph: "strike", tone: "quiet" },
  UNFILLED: { word: "Not covered", glyph: "cross", tone: "bad" },
};
```

In `web/src/board/words.ts` replace the `WRAP_UP` body (`WRAP_UP_BOOKED` and `wrapUpLine` stay):

```ts
export const WRAP_UP: Record<LaneState, string> = {
  dialing: "still ringing", ringing: "still ringing", talking: "still talking", machine: "leaving a message",
  won: "said yes", held: "waiting for you to confirm", released: "hold ended", declined: "couldn't make it", partial: "can do part of it",
  opted_out: "asked not to be called again", lost_race: "someone else took it first", ineligible: "can't take it under your rules",
  no_answer: "no answer", busy: "line busy", voicemail: "left a message", hung_up: "hung up", cancelled: "not needed anymore",
  failed: "call didn't go through", no_response: "no answer", talk_limit: "call ran long",
};
```

In `web/src/ui/mono-timer.tsx` change the open label `"Time open"` to `"Open for"` (the frozen label `"Covered in"` stays).

- [ ] **Step 7: Run the new tests**

Run: `npx vitest run --project web web/test/vocabulary.test.ts web/test/plain-language.test.ts`
Expected: PASS (the `it.fails` case passes because the 2a feed still says "Wave 1: …").

- [ ] **Step 8: Update the tests that pinned the 2a words**

Run: `grep -rnE "(Dialing|On the call|Voicemail answered|Held for approval|Hold released|Declined|Offered part|Too late, thanked|No longer eligible|Left a voicemail|Call stopped|Call failed|No response|Time limit reached|Checking the rules|Waiting for approval|Partly offered|\"Escalated\"|Handed off|\"Cancelled\"|Time open)" web/test web/e2e`
For each hit that asserts a state word, replace the old word with the new word of the same key from Step 6 (or the WRAP_UP table). A lane's `"Booked"` state word becomes `"Covered"`; the receipt heading `"Booked: Minh for Mrs. Alvarez"` is not a state word and stays. Leave `web/test/street.test.ts` alone (Task 8 deletes it); if it fails here, mark its `describe` with `.skip` and the comment `// deleted in Task 8`.

- [ ] **Step 9: Run the web suite and the typecheck**

Run: `npx vitest run --project web && npm run typecheck`
Expected: PASS.

- [ ] **Step 10: Commit**

```bash
git add web/src/words web/src/ui/state-words.ts web/src/board/words.ts web/src/ui/mono-timer.tsx web/test web/e2e/board.spec.ts
git commit -m "feat(web): plain-language vocabulary and the words every screen shares

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: The sentence feed speaks §3.2 (reducer text only)

Ruling B1. Only the strings the reducer writes into `timeline` (and the `ESCALATION_TEXT` table) change; no state, no event, no field.

**Files:**
- Modify: `src/shared/board-reducer.ts` (the `line(...)` templates, `ESCALATION_TEXT`)
- Test: `test/shared/board-reducer.test.ts`
- Modify (pinned sentences): `test/coordination/campaign.test.ts`, `test/coordination/outcomes.test.ts`, `test/coordination/recovery.test.ts`, `test/sim/campaign-sim.test.ts`, `test/sim/sim-report.test.ts`, `web/test/hero.test.tsx`, `web/test/panels.test.tsx`, `web/test/plain-language.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces: the sentence table below. The Board feed, the landing's sentence list and the plain-language gate rely on it.

| Event | 2a sentence | 2b sentence |
|---|---|---|
| campaign.created | `Lan called out of Mrs. Alvarez's 8:00–12:00 shift.` | `Lan can't make it to Mrs. Alvarez's 8:00–12:00 shift.` |
| campaign.ranked | `Checked the rules: 16 can be called, 8 excluded by rules, 1 needs approval.` | `Checked who can go: 16 can, 8 can't under your rules, 1 needs your OK.` |
| wave_started, wave 1 | `Wave 1: calling Minh, Grace and Rosa.` | `Calling Minh, Grace and Rosa at once.` |
| wave_started, wave > 1 | `Wave 2: calling A, B and C.` | `Calling 3 more people: A, B and C.` |
| wave_started, none | `Wave N: nobody left to call.` | `Nobody left to call.` |
| attempt.skipped | `Skipped X: reason.` | `Didn't call X: reason.` |
| answered human / machine | `X answered.` / `X's voicemail picked up.` | `X picked up.` / unchanged |
| outcome accepted | `X said yes.` | unchanged |
| outcome pending_approval | `X said yes; waiting for approval.` | `X said yes. Waiting for you to confirm.` |
| outcome declined | `X declined: reason.` | `X couldn't make it: “reason”.` (no reason: `X couldn't make it.`) |
| outcome partial | `X offered part of the shift.` | `X can do part of the shift.` |
| outcome opted_out | `X asked not to be called about shifts.` | `X asked not to get shift calls.` |
| outcome lost_race | `X said yes after W was booked; thanked and released.` / `Told X the shift is no longer open (reason).` | `X said yes, but W took it first. Thanked X.` / `Told X the shift is taken (reason).` |
| outcome ineligible | `X can no longer take this shift: reason.` | `X can't take it under your rules: reason.` |
| ended no_answer / busy / failed | `No answer from X.` / `X's line was busy.` / `The call to X failed.` | `X didn't answer.` / unchanged / `The call to X didn't go through.` |
| ended no_response / voicemail | `No word from X's call; counted as no answer.` / `Reached X's voicemail.` | `No answer from X.` / `Left a message for X.` |
| ended hung_up / talk_limit | `X hung up before deciding.` / `Call with X hit the time limit.` | unchanged / `The call with X ran long and ended.` |
| pending_approval | `Holding the shift for X until T for approval.` | `Holding the shift for X until T. Waiting for you to confirm.` |
| hold_released | `Released the hold for X: reason.` | `Stopped holding the shift for X: reason.` |
| shift.filled auto | `Booked X for C.` | unchanged |
| shift.filled approval / timeout | `Approved and booked X for C.` / `No reply by the deadline; booked X for C as the rule says.` | `You confirmed X; booked for C.` / `No reply in time, so X was booked for C, as your rule says.` |
| partial_pending | `Only partial offers so far; the scheduler decides how to split the shift.` | `Only parts of the shift are offered. You decide how to split it.` |
| unfilled | `The shift started without cover.` | unchanged |
| cancelled scheduler / system / caller | `The scheduler stopped the campaign.` / `The campaign was stopped[: reason].` / `L cancelled the call-out; the shift stays theirs.` | `The scheduler stopped the calls.` / `Covered stopped the calls[: reason].` / `L took the call-out back; the shift stays L's.` |
| handed_off | `Handed off to T.` | `Handed to T.` |
| rule.proposed | `Proposed a rule for the scheduler to confirm: S` | `Suggested a rule for you to confirm: S` |
| followup.planned | `Will let Sofia know: “…”` / `Will call Lan back: “…”` | unchanged |

- [ ] **Step 1: Write the failing reducer test**

First read the decline reason the run holds: `node -e "const r=require('./web/src/runs/demo-run.json');console.log(r.events.filter(e=>e.type==='attempt.outcome').map(e=>e.outcome+': '+e.reason))"`. Quote it exactly in the test below (the plan assumes `I can't do mornings now`). Then add to `test/shared/board-reducer.test.ts`:

```ts
import { demoRun } from "../../web/src/runs/demo-run.js";

describe("timeline sentences speak plain words (Plan 2b ruling B1)", () => {
  it("tells the demo run as an owner would", () => {
    const texts = foldEvents(demoRun.events).timeline.map((t) => t.text);
    expect(texts[0]).toBe("Lan can't make it to Mrs. Alvarez's 8:00–12:00 shift.");
    expect(texts).toContain("Checked who can go: 16 can, 8 can't under your rules, 1 needs your OK.");
    expect(texts).toContain("Calling Minh, Grace and Rosa at once.");
    expect(texts).toContain("Rosa couldn't make it: “I can't do mornings now”.");
    expect(texts).toContain("Left a message for Grace.");
    expect(texts).toContain("Booked Minh for Mrs. Alvarez.");
    for (const t of texts) expect(t).not.toMatch(/\b(?:wave|lane|escalated)\b/i);
  });

  it("never puts a caregiver id in a sentence when a name is missing", () => {
    const [created, ranked, wave] = demoRun.events;
    const anon = { ...wave!, caregiverIds: ["cg_unknown"] } as typeof wave;
    const texts = foldEvents([created!, ranked!, anon!]).timeline.map((t) => t.text);
    expect(texts.at(-1)).toBe("Calling someone at once.");
  });
});
```

(Check that the run's third event is `campaign.wave_started`: `node -e "const r=require('./web/src/runs/demo-run.json');console.log(r.events.slice(0,3).map(e=>e.type))"`. If not, pick the events by `type` with `find`.)

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run --project server test/shared/board-reducer.test.ts -t "plain words"`
Expected: FAIL: expected "Lan called out of Mrs. Alvarez's 8:00–12:00 shift." to be "Lan can't make it to Mrs. Alvarez's 8:00–12:00 shift.".

- [ ] **Step 3: Rewrite the sentences**

In `src/shared/board-reducer.ts` change only these templates:

```ts
    case "campaign.created": {
      s = { ...s, status: "CREATED", mode: e.mode, rulesVersion: e.rulesVersion, tz: e.tz, shift: e.shift, callout: e.callout, openedAt: e.at, escalateAt: e.escalateAt };
      line(`${e.callout.firstName} can't make it to ${e.shift.clientName}'s ${clock(e.shift.startAt, e.tz)}–${clock(e.shift.endAt, e.tz)} shift.`);
      break;
    }
    case "campaign.ranked": {
      s = { ...s, status: setStatus(s, "RANKING"), candidates: e.candidates, excluded: e.excluded, needsApproval: e.needsApproval };
      const parts = [`${e.candidates.length} can`, `${e.excluded.length} can't under your rules`];
      if (e.needsApproval.length) parts.push(`${e.needsApproval.length} need${e.needsApproval.length === 1 ? "s" : ""} your OK`);
      line(`Checked who can go: ${parts.join(", ")}.`);
      break;
    }
    case "campaign.wave_started": {
      s = { ...s, status: setStatus(s, "DIALING"), wave: e.wave };
      // A missing name says "someone": a caregiver id in a sentence would break the plain-language gate.
      const names = e.caregiverIds.map((id) => s.candidates.find((c) => c.caregiverId === id)?.firstName ?? "someone");
      line(names.length === 0 ? "Nobody left to call."
        : e.wave === 1 ? `Calling ${joinNames(names)} at once.`
        : `Calling ${names.length} more ${names.length === 1 ? "person" : "people"}: ${joinNames(names)}.`);
      break;
    }
    case "attempt.skipped":
      s = { ...s, skipped: [...s.skipped, { caregiverId: e.caregiverId, firstName: e.firstName, reason: e.reason }] };
      line(`Didn't call ${e.firstName}: ${e.reason}.`);
      break;
```

In `attempt.answered`:

```ts
      line(e.by === "human" ? `${live.firstName} picked up.` : `${live.firstName}'s voicemail picked up.`);
```

In `attempt.outcome`:

```ts
      const text: Record<typeof e.outcome, string> = {
        accepted: `${who} said yes.`,
        pending_approval: `${who} said yes. Waiting for you to confirm.`,
        declined: e.reason ? `${who} couldn't make it: “${e.reason}”.` : `${who} couldn't make it.`,
        partial: `${who} can do part of the shift.`,
        opted_out: `${who} asked not to get shift calls.`,
        lost_race: e.reason ? `Told ${who} the shift is taken (${e.reason}).`
          : `${who} said yes, but ${winner ?? "someone else"} took it first. Thanked ${who}.`,
        ineligible: `${who} can't take it under your rules${why}.`,
      };
```

In `attempt.ended`:

```ts
      const ended: Partial<Record<LaneState, string>> = {
        no_answer: `${lane.firstName} didn't answer.`, busy: `${lane.firstName}'s line was busy.`, failed: `The call to ${lane.firstName} didn't go through.`,
        no_response: `No answer from ${lane.firstName}.`, voicemail: `Left a message for ${lane.firstName}.`,
        hung_up: `${lane.firstName} hung up before deciding.`, talk_limit: `The call with ${lane.firstName} ran long and ended.`,
      };
```

The rest:

```ts
      line(`Holding the shift for ${e.firstName} until ${clock(e.holdUntil, s.tz)}. Waiting for you to confirm.`); // campaign.pending_approval
      line(`Stopped holding the shift for ${e.firstName}: ${e.reason}.`);                                         // campaign.hold_released
      line(e.via === "auto" ? `Booked ${e.firstName} for ${client}.`                                             // shift.filled
        : e.via === "approval" ? `You confirmed ${e.firstName}; booked for ${client}.`
        : `No reply in time, so ${e.firstName} was booked for ${client}, as your rule says.`);
      line("Only parts of the shift are offered. You decide how to split it.");                                  // campaign.partial_pending
      line(`Handed to ${e.to}.`);                                                                                 // campaign.handed_off
      line(`Suggested a rule for you to confirm: ${e.sentence}`);                                                 // rule.proposed
```

In `campaign.cancelled`:

```ts
      const caller = s.callout?.firstName;
      line(e.by === "scheduler" ? "The scheduler stopped the calls."
        : e.by === "system" ? (e.reason ? `Covered stopped the calls: ${e.reason}.` : "Covered stopped the calls.")
        : caller ? `${caller} took the call-out back; the shift stays ${caller}'s.` : "The caller took the call-out back; the shift stays theirs.");
```

and replace `ESCALATION_TEXT`:

```ts
const ESCALATION_TEXT: Record<EscalationReason, string> = {
  timer: "Needs you: nobody said yes in time.",
  waves_exhausted: "Needs you: everyone who could go was called.",
  no_candidates: "Needs you: nobody can go under your rules.",
  safety: "Needs you: a call raised a safety concern.",
  request: "Needs you: someone asked for a person.",
  shift_already_started: "Needs you: the call-out came after the shift started, so nobody was called.",
  shift_started: "Needs you: the shift started before anyone said yes.",
  approval_pending: "Needs you: time ran out while a yes waits for you to confirm.",
  spend_ceiling: "Needs you: today's call budget is used up.",
};
```

(`spend_ceiling` is the engine's (engine Task 3, 30dfb37); the `Record` fails the build without it. The engine also added its entry to `ESCALATION_WORD` in `web/src/board/words.ts` ("Today's call budget is used up"): this task does not touch that table, and Task 10 reads it, so the key stays. `FOLLOWUP_TEXT` already covers all four `FollowupKind`s (`family`, `callback`, `replacement`, `hold_released`) and stays word for word. If the engine adds another member before this task runs, write it as `"Needs you: <what happened, one plain clause>."`.)

- [ ] **Step 4: Run the reducer test**

Run: `npx vitest run --project server test/shared/board-reducer.test.ts`
Expected: the two new tests PASS; older cases in the same file that pin 2a sentences FAIL.

- [ ] **Step 5: Update every pinned sentence**

Run: `npm test 2>&1 | grep -E "FAIL|Expected|Received" | head -80`
For each failing assertion, replace the 2a sentence with its 2b sentence from the table (same event, same names). Expected files: `test/shared/board-reducer.test.ts`, `test/coordination/campaign.test.ts`, `test/coordination/outcomes.test.ts`, `test/coordination/recovery.test.ts`, `test/sim/campaign-sim.test.ts`, `test/sim/sim-report.test.ts`, `web/test/hero.test.tsx`, `web/test/panels.test.tsx`. In `web/test/plain-language.test.ts` change `it.fails(` to `it(` and delete the comment above it. `web/e2e/no-js.spec.ts` pins `"Booked Minh for Mrs. Alvarez."`, which is unchanged.

- [ ] **Step 6: Run everything**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/shared/board-reducer.ts test web/test
git commit -m "feat(shared): the event feed speaks plain words (ruling B1)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---


### Task 3: Motion that follows state, and the §3.0 palette: tokens and the static guards

Spec §3.1 ("one motion = one sayable change"), §3.3 (ring, crossfade, spring), §3.8 (motion gate), §3.0 (the writesonic visual language: palette, contrast, type, shapes) and ruling 15. This task adds the tokens and the CSS-level guards; Task 12 adds the browser-level gates. Steps 1–7 are motion; Steps 8–13 are the palette (revision 2026-12-11).

**Files:**
- Modify: `web/src/motion.ts`, `web/src/styles/tokens.css`
- Modify: `web/test/guards.ts` (allow `animation-timing-function` inside keyframes; add `unstatedAnimations`, `orangeStateViolations`)
- Modify: `web/test/tokens.test.ts`
- Modify: `web/src/ui/states.tsx`, `web/src/ui/states.module.css` (breathe keyed to `data-state="loading"`; empty glyph no longer amber)
- Modify: `web/src/pages/status-page.tsx`, `web/src/pages/status-page.module.css` (breathe keyed to `data-state="pending"`)
- Modify: `web/src/board/roster-strip.tsx`, `web/src/board/roster-strip.module.css` (remove `gap-pulse`, ruling B5; reduced-motion fade keyed to `data-state`; no amber, ruling B16)
- Modify (ruling B16, `--dawn` retired): `web/src/ui/status-chip.module.css`, `web/src/board/board.module.css`, `web/src/board/lane-card.module.css`, `web/src/landing/sections.module.css`
- Modify (§3.0 type and shapes): `web/src/styles/base.css`, `web/src/ui/pill.module.css`, `web/src/ui/proof-line.module.css`, `web/src/pages/replay-page.tsx` (the run label is not an eyebrow)

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `DURATION.settle = 600` (up 160 ms, then the spring), `DURATION.spring = 442` (the spring's settle time), `DURATION.ring = 250` (one half-swing; alternate makes 2 Hz), `DURATION.breathe = 1600` (loading shimmer, replaces the raw `1.6s`).
  - `EASING.spring = "linear(0, 0.055, 0.178, 0.321, 0.469, 0.602, 0.714, 0.804, 0.871, 0.921, 0.957, 0.981, 0.995, 1.004, 1.009, 1.01, 1.01, 1.009, 1.008, 1.006, 1.005, 1.003, 1.002, 1.002, 1)"` (stiffness 380, damping 32, mass 1, sampled at 25 points over 442 ms).
  - CSS: `--dur-settle`, `--dur-spring`, `--dur-ring`, `--dur-breathe`, `--ease-spring`.
  - `unstatedAnimations(cssText: string): string[]` in `web/test/guards.ts`: selectors that start an animation without a `[data-…]` part.
  - Palette tokens (spec §3.0, exact values): `--sunrise #C2410C`, `--on-sunrise #FFFFFF`, `--sunrise-wash #FFF1E6`, `--sunrise-wash-deep #FFE8D6` (B19), `--spark #F26B1D`, `--on-spark #0F1B2D`, `--ember #3A1206`, `--on-ember #FFFFFF`, `--ember-accent #FF8A4C`, `--on-ember-muted #F0CDB9`, `--ember-line #5C2614` (decorative). `--radius-card` becomes `1rem` (16 px).
  - Deleted here: `--dawn`, `--dawn-ink`, `--on-dawn` (B16). Deleted later: every `--art-*` in Task 8; `--night`, `--night-raised`, `--on-night`, `--on-night-muted`, `--dawn-on-night`, `--covered-on-night`, `--alert-on-night`, `--night-line`, `--night-line-strong`, `--focus-on-night` and the `.night` class in Task 9 (their last users are the 2a sections and the navy footer, both rewritten there).
  - `orangeStateViolations(cssText: string): string[]` in `web/test/guards.ts`: selectors keyed to a state (`[data-tone]`, `[data-state]`, `[data-roster-state]`, `[data-lit]`) that paint with `--sunrise`, `--spark` or `--ember-accent`.
  - Global classes in `base.css`: `.eyebrow` (pill, 1 px `--sunrise` outline), `.accent` (a headline's second line, `--sunrise`), `.ember` (the dark band: `--ember`, white text, `--ember-accent` accents and focus), `.run-label` (a run's label sentence, muted); `.voice-machine` is Geist with tabular numerals, and Geist Mono only under `[data-technical]` / `[data-engineers]`.

- [ ] **Step 1: Write the failing token and guard tests**

In `web/test/tokens.test.ts`, inside `describe("motion tokens", …)` add:

```ts
  it("carries the spring both ways, and the spring is the physics it claims (stiffness 380, damping 32, mass 1)", () => {
    expect(css).toContain(`--ease-spring: ${EASING.spring};`);
    const stops = EASING.spring.slice("linear(".length, -1).split(",").map(Number);
    expect(stops).toHaveLength(25);
    const k = 380, c = 32, zw = c / 2, wd = Math.sqrt(k - zw * zw);
    stops.forEach((v, i) => {
      const t = (i / 24) * (DURATION.spring / 1000);
      const x = 1 - Math.exp(-zw * t) * (Math.cos(wd * t) + (zw / wd) * Math.sin(wd * t));
      expect(Math.abs(v - x), `stop ${i}`).toBeLessThan(0.01);
    });
    expect(Math.max(...stops)).toBeLessThan(1.02); // a calm overshoot, never a bounce
  });

  it("rings at 2 Hz and settles in about 0.6 s", () => {
    expect(1000 / (DURATION.ring * 2)).toBe(2);
    expect(DURATION.settle).toBeGreaterThanOrEqual(DURATION.quick + DURATION.spring - 5);
  });
```

and change the two `expect(css).toContain(\`--ease-…\`)` lines of the first motion test into a loop:

```ts
    for (const [name, value] of Object.entries(EASING)) expect(css, name).toContain(`--ease-${kebab(name)}: ${value};`);
```

In `describe("motion animates only transform and opacity", …)` add:

```ts
  it("lets a keyframe set its own timing function (the settle uses two curves)", () => {
    expect(motionViolations("@keyframes s { 0% { transform: scale(1); animation-timing-function: var(--ease-out-expo); } 100% { transform: scale(1); } }")).toEqual([]);
  });
});

describe("every animation starts from a named state (spec §3.8)", () => {
  const sheets = cssFiles(SRC);
  it("has no animated rule without a [data-…] part in its selector", () => {
    expect(sheets.flatMap((f) => unstatedAnimations(readFileSync(f, "utf8")).map((v) => `${relative(SRC, f)}: ${v}`))).toEqual([]);
  });
  it("catches planted violations and passes stated ones", () => {
    expect(unstatedAnimations(".a { animation: k 1s; }")).toEqual([".a"]);
    expect(unstatedAnimations("@media (prefers-reduced-motion: no-preference) { .a, .b[data-state=\"x\"] { animation-name: k; } }")).toEqual([".a"]);
    expect(unstatedAnimations(".a[data-state=\"ringing\"] { animation: k 1s; } .b { animation: none; } @keyframes k { to { opacity: 1; } }")).toEqual([]);
  });
});
```

(`cssFiles`, `SRC`, `readFileSync`, `relative` are the helpers the existing motion test already uses; import `unstatedAnimations` from `./guards` beside `motionViolations`.)

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run --project web web/test/tokens.test.ts`
Expected: FAIL: `EASING.spring` is undefined; `unstatedAnimations` is not exported.

- [ ] **Step 3: Add the tokens**

`web/src/motion.ts` becomes:

```ts
/** Motion tokens in milliseconds; tokens.css carries the same values as --dur-*. Every motion means a state. */
export const DURATION = {
  instant: 90,
  quick: 160,
  base: 240,
  slow: 420,
  story: 720,
  /** The window in which a live fill counts as "just happened" (useSnap): about 1.2 s, once. */
  snap: 1200,
  /** Under prefers-reduced-motion every transition becomes a crossfade of this length. */
  reduced: 120,
  /** Hold to confirm (spec §2.2): the timer decides, not the animation. */
  hold: 600,
  /** The spring's settle time (stiffness 380, damping 32, mass 1). */
  spring: 442,
  /** The yes that settles (spec §3.3): up over `quick`, then the spring back. */
  settle: 600,
  /** One half-swing of a ringing phone; alternate makes a full swing every 500 ms (2 Hz, spec §3.3). */
  ring: 250,
  /** A loading shimmer's half-breath. */
  breathe: 1600,
} as const;

export const EASING = {
  outExpo: "cubic-bezier(0.16, 1, 0.3, 1)",
  inOutSine: "cubic-bezier(0.37, 0, 0.63, 1)",
  /** The spring above, sampled at 25 points (max overshoot 1.0104). */
  spring: "linear(0, 0.055, 0.178, 0.321, 0.469, 0.602, 0.714, 0.804, 0.871, 0.921, 0.957, 0.981, 0.995, 1.004, 1.009, 1.01, 1.01, 1.009, 1.008, 1.006, 1.005, 1.003, 1.002, 1.002, 1)",
} as const;
```

In `web/src/styles/tokens.css`, after `--ease-in-out-sine: …;` add:

```css
  --dur-spring: 442ms;
  --dur-settle: 600ms;
  --dur-ring: 250ms;
  --dur-breathe: 1600ms;
  --ease-spring: linear(0, 0.055, 0.178, 0.321, 0.469, 0.602, 0.714, 0.804, 0.871, 0.921, 0.957, 0.981, 0.995, 1.004, 1.009, 1.01, 1.01, 1.009, 1.008, 1.006, 1.005, 1.003, 1.002, 1.002, 1);
```

- [ ] **Step 4: Extend the guards**

In `web/test/guards.ts`, inside `motionViolations`'s keyframe loop, replace the push line with:

```ts
      const prop = d[1]!.toLowerCase();
      if (!OK_PROP.has(prop) && prop !== "animation-timing-function") bad.push(`@keyframes ${m[1]}: ${d[1]}`);
```

and append:

```ts
function withoutKeyframes(css: string): string {
  let out = "", i = 0;
  for (const m of css.matchAll(/@keyframes\s+[\w-]+\s*\{/g)) {
    if (m.index! < i) continue;
    out += css.slice(i, m.index);
    let depth = 1, j = m.index! + m[0].length;
    for (; j < css.length && depth > 0; j++) { if (css[j] === "{") depth++; else if (css[j] === "}") depth--; }
    i = j;
  }
  return out + css.slice(i);
}

/** Rules that start an animation without naming the state that starts it (spec §3.8): each selector needs a [data-…] part. */
export function unstatedAnimations(cssText: string): string[] {
  const css = withoutKeyframes(stripComments(cssText)).replace(/@(?:media|supports|container|layer)[^{]*\{/g, "");
  const bad: string[] = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const anim = /(?:^|;)\s*animation(?:-name)?\s*:\s*([^;]+)/i.exec(m[2]!);
    if (!anim || /^\s*none\b/i.test(anim[1]!)) continue;
    for (const sel of splitTop(m[1]!.trim(), /,/)) if (!sel.includes("[data-")) bad.push(sel.trim());
  }
  return bad;
}
```

- [ ] **Step 5: Run the guard test to list today's offenders**

Run: `npx vitest run --project web web/test/tokens.test.ts -t "named state"`
Expected: FAIL listing `ui/states.module.css: .bar`, `pages/status-page.module.css: .pending`, `board/roster-strip.module.css: .block`, `… .word`, plus `landing/street.module.css` (deleted in Task 8; leave it failing only if Task 8 has not run: add `.filter((f) => !f.includes("street"))` with the comment `// street.* is deleted in Task 8` and remove the filter in Task 8).

- [ ] **Step 6: Key each animation to its state**

`web/src/ui/states.tsx`, in `Skeleton`, give each bar its state:

```tsx
      {Array.from({ length: lines }, (_, i) => <span key={i} className={s.bar} data-state="loading" aria-hidden="true" />)}
```

`web/src/ui/states.module.css`:

```css
@media (prefers-reduced-motion: no-preference) {
  .bar[data-state="loading"] {
    animation: breathe var(--dur-breathe) var(--ease-in-out-sine) infinite alternate;
  }
}
```

`web/src/pages/status-page.tsx`: every element with `className={s.pending}` also gets `data-state="pending"`. `web/src/pages/status-page.module.css`:

```css
@media (prefers-reduced-motion: no-preference) {
  .pending[data-state="pending"] {
    animation: breathe var(--dur-breathe) var(--ease-in-out-sine) infinite alternate;
  }
}
```

`web/src/board/roster-strip.module.css`: delete the `gap-pulse` rule, its `@keyframes gap-pulse` and the `::after` overlay rule it animated (ruling B5); change the reduced-motion rule to:

```css
@media (prefers-reduced-motion: reduce) {
  .block[data-state],
  .word[data-state] {
    animation: roster-fade-in var(--dur-reduced) linear;
  }
}
```

and in `web/src/board/roster-strip.tsx` add `data-state={state}` (the same value already written to `data-roster-state`) on the elements that carry `s.block` and `s.word`.

- [ ] **Step 7: Run the web suite**

Run: `npx vitest run --project web`
Expected: PASS. (`web/test/roster.test.tsx` may pin the removed overlay: delete only the assertion about the pulse overlay, keep the rest.)

- [ ] **Step 8: Check the type ships (no change expected)**

Run: `grep -n "font-weight: 600" web/src/styles/fonts.css && ls -l web/src/fonts/geist-latin-600-normal.woff2 && grep -n "FIRST_PAINT_FONTS" web/scripts/fonts.ts`
Expected: the `Geist` 600 face is declared (latin subset, `font-display: swap`), the file exists (13,372 bytes), and `FIRST_PAINT_FONTS` already preloads `geist-latin-600-normal` and `geist-latin-400-normal`. §3.0 headings need nothing more. Geist Mono and Instrument Serif stay shipped but leave the first paint (the proof line stops using mono in Step 12; the serif is only in quotes below the fold). If the grep finds no 600 face, stop and report it: `fonts.css` is generated (`npm run web:fonts`) and `web/test/fonts.test.ts` compares it with a fresh build, so it is never hand-edited.

- [ ] **Step 9: Write the failing palette tests**

In `web/test/tokens.test.ts` replace the constants from `const LIGHT_SURFACES` to `const TEXT_TOKENS` with:

```ts
const LIGHT_SURFACES = ["paper", "surface", "sunken", "sunrise-wash", "sunrise-wash-deep"];
const LIGHT_TEXT = ["ink", "muted", "covered", "alert"];
const LIGHT_EDGES = ["line-strong", "focus", "covered", "alert"];
/** --sunrise is text only on these (spec §3.0): 4.88 on paper, 5.18 on white, 4.68 on the peach band. */
const SUNRISE_GROUNDS = ["paper", "surface", "sunrise-wash"];
const EMBER_TEXT = ["on-ember", "ember-accent", "on-ember-muted"];
// The night palette lives until Task 9 rewrites its last users (the 2a sections and the navy footer).
const NIGHT_SURFACES = ["night", "night-raised"];
const NIGHT_TEXT = ["on-night", "on-night-muted", "dawn-on-night", "covered-on-night", "alert-on-night"];
const NIGHT_EDGES = ["night-line-strong", "focus-on-night", "dawn-on-night"];
const ON_FILLS: [string, string][] = [["on-ink", "ink"], ["on-covered", "covered"], ["on-alert", "alert"], ["on-sunrise", "sunrise"], ["on-spark", "spark"]];
const TEXT_TOKENS = new Set([...LIGHT_TEXT, "sunrise", ...EMBER_TEXT, ...NIGHT_TEXT, ...ON_FILLS.map(([t]) => t)]);
```

Change `const BRAND` (further down, above `REPEATS`) to `const BRAND = ["ink", "paper", "covered", "sunrise", "alert"];`. Replace the whole `describe("the Dawn shift palette (spec §2.4)", …)` with:

```ts
describe("the §3.0 palette (spec 2b §3.0, ruling 15)", () => {
  it("keeps the approved colours verbatim", () => {
    expect(Object.fromEntries(BRAND.map((n) => [n, hex(n)]))).toEqual({
      ink: "#0F1B2D", paper: "#FAF8F3", covered: "#0E6B50", sunrise: "#C2410C", alert: "#C42B3B",
    });
    expect(Object.fromEntries(["surface", "sunrise-wash", "spark", "ember", "ember-accent"].map((n) => [n, hex(n)]))).toEqual({
      surface: "#FFFFFF", "sunrise-wash": "#FFF1E6", spark: "#F26B1D", ember: "#3A1206", "ember-accent": "#FF8A4C",
    });
  });

  it.each([
    ["on-sunrise", "sunrise", "5.18"], ["sunrise", "paper", "4.88"], ["sunrise", "sunrise-wash", "4.68"],
    ["on-spark", "spark", "5.68"], ["on-ember", "ember", "16.5"], ["ember-accent", "ember", "7.09"],
  ])("--%s on --%s measures the %s:1 that spec §3.0 states", (fg, bg, stated) => {
    expect(contrast(hex(fg), hex(bg)).toFixed(stated.split(".")[1]!.length)).toBe(stated);
  });

  it("gives every text token at least 4.5:1 on every surface it can sit on", () => {
    const failing = [
      ...pairs(LIGHT_TEXT, LIGHT_SURFACES), ...pairs(["sunrise"], SUNRISE_GROUNDS), ...pairs(EMBER_TEXT, ["ember"]), ...pairs(NIGHT_TEXT, NIGHT_SURFACES),
    ].filter((p) => p.ratio < 4.5);
    expect(failing).toEqual([]);
  });

  it("gives body text at least 7:1 on the page, the band and the dark band", () => {
    for (const bg of ["paper", "sunrise-wash", "sunrise-wash-deep"]) expect(contrast(hex("ink"), hex(bg)), bg).toBeGreaterThanOrEqual(7);
    expect(contrast(hex("on-ember"), hex("ember"))).toBeGreaterThanOrEqual(7);
    expect(contrast(hex("on-night"), hex("night"))).toBeGreaterThanOrEqual(7);
  });

  it("gives control borders, the focus ring and state edges at least 3:1", () => {
    const failing = [...pairs(LIGHT_EDGES, LIGHT_SURFACES), ...pairs(["ember-accent"], ["ember"]), ...pairs(NIGHT_EDGES, NIGHT_SURFACES)].filter((p) => p.ratio < 3);
    expect(failing).toEqual([]);
  });

  it("gives text on filled controls at least 4.5:1", () => {
    const failing = ON_FILLS.map(([t, f]) => ({ pair: `--${t} on --${f}`, ratio: contrast(hex(t), hex(f)) })).filter((p) => p.ratio < 4.5);
    expect(failing).toEqual([]);
  });

  it("never lets --sunrise be text on --sunken or the deep wash, and never puts white on --spark (why those rules exist)", () => {
    expect(contrast(hex("sunrise"), hex("sunken"))).toBeLessThan(4.5);
    expect(contrast(hex("sunrise"), hex("sunrise-wash-deep"))).toBeLessThan(4.5);
    expect(contrast(hex("on-sunrise"), hex("spark"))).toBeLessThan(4.5);
    expect(contrast("#FFFFFF", "#FF6719")).toBeLessThan(3); // writesonic's own orange under a white label: ruling 15's reason
  });
});

describe("orange never means a state (spec §3.0, ruling B16)", () => {
  const sheets = walkAll(SRC, /\.css$/);
  it("paints no state-keyed rule with --sunrise, --spark or --ember-accent", () => {
    expect(sheets.flatMap((f) => orangeStateViolations(readFileSync(f, "utf8")).map((v) => `${relative(SRC, f)}: ${v}`))).toEqual([]);
  });
  it("catches planted violations and passes the allowed ones", () => {
    expect(orangeStateViolations('.a[data-tone="live"] { color: var(--sunrise); }')).toEqual(['.a[data-tone="live"]']);
    expect(orangeStateViolations('.b[data-state="ringing"] svg { border-color: var(--spark); }')).toEqual(['.b[data-state="ringing"] svg']);
    expect(orangeStateViolations('.c[data-covered="true"] { background: var(--sunrise); } .d[data-tone="good"] { color: var(--covered); }')).toEqual([]);
  });
});
```

(`walkAll` is a function declaration further down the file, so it is hoisted; `BRAND` is read only inside `it` callbacks, which run after the module has evaluated. Import `orangeStateViolations` from `./guards` beside `motionViolations`.) In `REPEATS` delete `"on-dawn": "ink"` and add `"on-spark": "ink"`. In the "token file hygiene" block keep `expect(declared.size).toBeGreaterThan(50)` (the file still has more than 50 custom properties after Tasks 8 and 9).

- [ ] **Step 10: Run them to verify they fail**

Run: `npx vitest run --project web web/test/tokens.test.ts`
Expected: FAIL: `token --sunrise is missing from tokens.css`; `orangeStateViolations` is not exported.

- [ ] **Step 11: Add the palette, retire `--dawn`, add the guard**

In `web/src/styles/tokens.css` replace the first two blocks (from `/* Brand "Dawn shift" (spec §2.4) */` to `--focus: #0F1B2D;`) and the "Text on filled controls" block with:

```css
  /* Brand (spec 2b §3.0, ruling 15: writesonic's direction; the accent is darkened so a white label passes AA) */
  --ink: #0F1B2D;
  --paper: #FAF8F3;
  --covered: #0E6B50;
  --sunrise: #C2410C; /* the one accent: primary buttons, headline second lines, step pills; text only on paper, white or the band */
  --alert: #C42B3B;

  /* Light surfaces and their text */
  --surface: #FFFFFF;
  --sunken: #F1EDE4;
  --sunrise-wash: #FFF1E6; /* alternate sections */
  --sunrise-wash-deep: #FFE8D6; /* the frame band once the shift is covered (ruling B19): never --sunrise text */
  --muted: #4F5B6B;
  --line: #E4DED2; /* decorative, about 1.3:1 on purpose */
  --line-strong: #7D8794; /* control borders, at least 3:1 */
  --focus: #0F1B2D;

  /* Decoration only: fills and strokes that carry no text, or --on-spark text. Never white on it (3.05:1). */
  --spark: #F26B1D;

  /* The one dark band: the proof number and the limits (spec §3.0) */
  --ember: #3A1206;
  --on-ember: #FFFFFF;
  --ember-accent: #FF8A4C; /* accent text and the focus ring on --ember */
  --on-ember-muted: #F0CDB9;
  --ember-line: #5C2614; /* decorative */
```

and

```css
  /* Text on filled controls */
  --on-ink: #FAF8F3;
  --on-covered: #FAF8F3;
  --on-alert: #FFFFFF;
  --on-sunrise: #FFFFFF;
  --on-spark: #0F1B2D;
```

(`--on-dawn` and `--dawn-ink` are gone with `--dawn`.) Change `--radius-card: 1.25rem;` to `--radius-card: 1rem;` (16 px cards, §3.0). The night block and the `--art-*` block stay for now (deleted in Tasks 9 and 8).

Retire `--dawn` as a state colour (ruling B16), file by file:
- `web/src/ui/status-chip.module.css`: `.chip[data-tone="live"] { color: var(--ink); border-color: var(--ink); }`.
- `web/src/board/roster-strip.module.css`: in the `[data-roster-state="open"], [data-roster-state="dialing"]` rule and the `[data-roster-state="partial"]` rule, `border: 2px dashed var(--ink); color: var(--ink);`; in the hatch rule `repeating-linear-gradient(135deg, var(--line-strong) 0 2px, transparent 2px 7px)`; `.word[data-tone="open"] { color: var(--ink); }`.
- `web/src/ui/states.module.css`: `.empty > svg { color: var(--muted); }`.
- `web/src/board/board.module.css`: `.connection[data-state="reconnecting"] { color: var(--ink); font-weight: 600; }`.
- `web/src/board/lane-card.module.css`: `.lane[data-tone="live"] .state, .lane[data-tone="wait"] .state { color: var(--ink); }` (the file is deleted in Task 10).
- `web/src/landing/sections.module.css`: `.cut { … color: var(--muted); }` and `.proposal { … border-left: 3px solid var(--line-strong); }` (the file is rewritten in Task 9).

Then `grep -rnE "var\(--(dawn|dawn-ink|on-dawn)\)" web/src` must print nothing (`--dawn-on-night` is a night token and stays until Task 9).

Append to `web/test/guards.ts`:

```ts
const STATE_KEY = /\[data-(?:tone|state|roster-state|lit)\b/;
const ORANGE = /var\(--(?:sunrise|spark|ember-accent)\)/;

/** Spec §3.0: green and red mean states, orange never does. A rule keyed to a state must not paint with an orange token. */
export function orangeStateViolations(cssText: string): string[] {
  const css = withoutKeyframes(stripComments(cssText)).replace(/@(?:media|supports|container|layer)[^{]*\{/g, "");
  const bad: string[] = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!ORANGE.test(m[2]!)) continue;
    for (const sel of splitTop(m[1]!.trim(), /,/)) if (STATE_KEY.test(sel)) bad.push(sel.trim());
  }
  return bad;
}
```

- [ ] **Step 12: Type and shapes (spec §3.0)**

`web/src/styles/base.css`:
- `h1 { … letter-spacing: -0.04em; }` and `h2 { … letter-spacing: -0.04em; }` (were -0.045em and -0.035em); `h3` keeps -0.02em.
- Replace the `.voice-machine`, `.eyebrow` and `.night .eyebrow` rules with:

```css
/* The machine's numbers: Geist with tabular figures. Geist Mono only inside the disclosures (spec §3.0). */
.voice-machine {
  font-variant-numeric: tabular-nums;
  font-variant-ligatures: none;
}
[data-technical] .voice-machine,
[data-engineers] .voice-machine {
  font-family: var(--font-mono);
}
/* Pill eyebrow with a 1 px accent outline (spec §3.0). */
.eyebrow {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-1) var(--space-3);
  border: 1px solid var(--sunrise);
  border-radius: var(--radius-pill);
  font-size: var(--step-small);
  line-height: 1.4;
  font-weight: 600;
  color: var(--sunrise);
}
.night .eyebrow {
  color: var(--on-night-muted);
  border-color: var(--on-night-muted);
}
/* A headline's second line (spec §3.0). */
.accent {
  color: var(--sunrise);
}
/* A run's label sentence ("Simulated run: …"): a sentence, not an eyebrow. */
.run-label {
  font-size: var(--step-small);
  color: var(--muted);
}
/* The one dark band (spec §3.0): the proof number and the limits only. */
.ember {
  background: var(--ember);
  color: var(--on-ember);
}
.ember :focus-visible {
  outline-color: var(--ember-accent);
}
.ember .eyebrow {
  color: var(--ember-accent);
  border-color: var(--ember-accent);
}
.ember .accent {
  color: var(--ember-accent);
}
```

(The `.night` and `.night :focus-visible` rules stay until Task 9.) `.voice-human` is unchanged: it is the one serif, for quoted words a person said.

`web/src/pages/replay-page.tsx`: `<p className="eyebrow">{run.label}</p>` becomes `<p className="run-label">{run.label}</p>`.

`web/src/ui/proof-line.module.css`: delete `font-family: var(--font-mono);` from `.proof`.

`web/src/ui/pill.module.css`: the primary is filled `--sunrise`, the secondary an ink outline, both full width on phones. Replace the `.pill`, `.round`, `.secondary` and `.secondary .round` rules (the `:global(.night)` rules stay until Task 9) with:

```css
.pill {
  display: inline-flex;
  align-items: center;
  /* rem-sized, but never more than a share of a narrow screen: a bigger root font size must wrap the words, not widen the page. */
  gap: min(var(--space-3), 3vw);
  min-height: 2.75rem;
  padding: var(--space-1) var(--space-1) var(--space-1) min(var(--space-5), 6vw);
  border: 1px solid var(--sunrise);
  border-radius: var(--radius-pill);
  background: var(--sunrise);
  color: var(--on-sunrise);
  font: inherit;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
}
.round {
  display: grid;
  place-items: center;
  width: min(2.25rem, 10vw);
  height: min(2.25rem, 10vw);
  flex: none;
  border-radius: var(--radius-pill);
  background: var(--surface);
  color: var(--sunrise);
}
.secondary {
  background: transparent;
  color: var(--ink);
  border-color: var(--ink);
}
.secondary .round {
  background: var(--ink);
  color: var(--on-ink);
}
/* Phones (spec §3.0): both buttons go full width. */
@media (max-width: 39.99rem) {
  .pill {
    display: flex;
    inline-size: 100%;
    justify-content: space-between;
  }
  .disabled {
    justify-content: center;
  }
}
```

- [ ] **Step 13: Run the web suite**

Run: `npx vitest run --project web && npm run typecheck`
Expected: PASS. (If a 2a test pinned the hero eyebrow's mono look or a pill colour by class, it is replaced in Task 8 or 9; only `web/test/tokens.test.ts` is expected to change here.)

- [ ] **Step 14: Commit**

```bash
git add web/src/motion.ts web/src/styles/tokens.css web/src/styles/base.css web/test/guards.ts web/test/tokens.test.ts web/src/ui/states.tsx web/src/ui/states.module.css web/src/ui/status-chip.module.css web/src/ui/pill.module.css web/src/ui/proof-line.module.css web/src/pages/status-page.tsx web/src/pages/status-page.module.css web/src/pages/replay-page.tsx web/src/board/roster-strip.tsx web/src/board/roster-strip.module.css web/src/board/board.module.css web/src/board/lane-card.module.css web/src/landing/sections.module.css web/test/roster.test.tsx
git commit -m "feat(web): spring, ring and settle tokens; every animation keyed to a state; the §3.0 palette

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Staff tables, tokens, the store and the invite CLI

Spec §3.6, §4 (four tables), §5 `SESSION_SECRET`. No HTTP yet.

**Files:**
- Modify: `db/schema.sql` (four tables)
- Create: `src/staff/tokens.ts`, `src/staff/store.ts`
- Modify: `src/config.ts` (`SESSION_SECRET`, `sessionSecret`, warning) and `.env.example`
- Create: `scripts/staff-invite.ts`; Modify: `package.json` (script `staff:invite`)
- Test: `test/staff/store.test.ts`, `test/staff/cli.test.ts`, `test/config.test.ts`

**Interfaces:**
- Consumes: `openDb`, `inTransaction`, `Db` from `src/domain/db.ts`; `seedSandbox` from `db/seed.ts`; `loadConfig` from `src/config.ts`.
- Produces:
  - `src/staff/tokens.ts`: `newToken(): string` (43-char base64url, 32 random bytes), `hashToken(secret: string, token: string): string` (HMAC-SHA256, base64url), `newStaffId(): string` (`st_<uuid>`), `newUserHandle(): string` (16 random bytes, base64url), `TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/`.
  - `src/staff/store.ts`: `type StaffRole = "owner" | "scheduler"`; `interface Staff { id; sandboxId; name; role: StaffRole; webauthnUserId; createdAt; disabledAt: string | null }`; `interface Passkey { id; staffId; sandboxId; publicKey: Uint8Array; counter: number; transports: string[]; deviceType: "singleDevice" | "multiDevice"; backedUp: boolean; createdAt; lastUsedAt: string | null }`; `interface Invite { tokenHash; sandboxId; name; role; staffId: string | null; createdBy: string | null; createdAt; expiresAt; usedAt: string | null }`; `interface SessionRow { idHash; staffId; sandboxId; createdAt; lastSeenAt; expiresAt; endedAt: string | null }`; `type InviteLookup = { kind: "open"; invite: Invite } | { kind: "expired" } | { kind: "used" } | { kind: "unknown" }`; constants `INVITE_TTL_MS`, `SESSION_IDLE_MS`, `SESSION_ABSOLUTE_MS`; `class StaffStore` with the methods in Step 3.
  - `Config` gains `SESSION_SECRET?: string` and computed `sessionSecret: string`; `DEV_SESSION_SECRET` exported.
  - CLI: `npm run staff:invite -- --sandbox demo --name Dana [--role owner|scheduler] [--recover <staffId>]` prints the invite URL and its expiry.

- [ ] **Step 1: Write the failing store tests**

```ts
// test/staff/store.test.ts
import { describe, expect, it } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { openDb } from "../../src/domain/db.js";
import { INVITE_TTL_MS, SESSION_ABSOLUTE_MS, StaffStore } from "../../src/staff/store.js";
import { hashToken, newToken, TOKEN_SHAPE } from "../../src/staff/tokens.js";

const T0 = new Date("2026-12-10T10:00:00Z");
const at = (ms: number) => new Date(T0.getTime() + ms);
function setup() {
  const db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: T0 });
  return { db, store: new StaffStore(db, "s".repeat(32)) };
}
const key = { id: "cred-1", publicKey: new Uint8Array([1, 2, 3]), counter: 0, transports: ["internal"], deviceType: "multiDevice" as const, backedUp: true };

describe("tokens", () => {
  it("are 43 url-safe characters and never stored raw", () => {
    const t = newToken();
    expect(t).toMatch(TOKEN_SHAPE);
    expect(hashToken("a".repeat(32), t)).not.toBe(t);
    expect(hashToken("a".repeat(32), t)).not.toBe(hashToken("b".repeat(32), t));
  });
});

describe("invites", () => {
  it("are open for 24 h, then expired", () => {
    const { store } = setup();
    const { token } = store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", now: T0 });
    expect(store.lookupInvite(token, at(INVITE_TTL_MS - 1)).kind).toBe("open");
    expect(store.lookupInvite(token, at(INVITE_TTL_MS)).kind).toBe("expired");
    expect(store.lookupInvite(newToken(), T0).kind).toBe("unknown");
  });

  it("enroll once: a second enrolment with the same invite gets nothing (Review Focus 2)", () => {
    const { store } = setup();
    const { token } = store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", now: T0 });
    const open = store.lookupInvite(token, T0);
    if (open.kind !== "open") throw new Error("invite should be open");
    const first = store.enroll({ invite: open.invite, userHandle: "uh-1", passkey: key, now: T0 });
    const second = store.enroll({ invite: open.invite, userHandle: "uh-2", passkey: { ...key, id: "cred-2" }, now: T0 });
    expect(first?.name).toBe("Dana");
    expect(second).toBeNull();
    expect(store.passkeyById("cred-2")).toBeNull();
    expect(store.lookupInvite(token, T0).kind).toBe("used");
  });

  it("a recovery invite adds a passkey to the same person, keeping the old one", () => {
    const { store } = setup();
    const a = store.lookupInvite(store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", now: T0 }).token, T0);
    if (a.kind !== "open") throw new Error();
    const dana = store.enroll({ invite: a.invite, userHandle: "uh-1", passkey: key, now: T0 })!;
    const r = store.lookupInvite(store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", staffId: dana.id, now: T0 }).token, T0);
    if (r.kind !== "open") throw new Error();
    const again = store.enroll({ invite: r.invite, userHandle: "ignored", passkey: { ...key, id: "cred-2" }, now: T0 })!;
    expect(again.id).toBe(dana.id);
    expect(store.passkeysFor("demo", dana.id).map((p) => p.id).sort()).toEqual(["cred-1", "cred-2"]);
  });

  it("refuses a name outside 1–60 characters at the database", () => {
    const { store } = setup();
    expect(() => store.createInvite({ sandboxId: "demo", name: "", role: "owner", now: T0 })).toThrow();
    expect(() => store.createInvite({ sandboxId: "demo", name: "x".repeat(61), role: "owner", now: T0 })).toThrow();
  });
});

describe("sessions", () => {
  it("store only a hash, find the session by its token, and end it", () => {
    const { db, store } = setup();
    const a = store.lookupInvite(store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", now: T0 }).token, T0);
    if (a.kind !== "open") throw new Error();
    const dana = store.enroll({ invite: a.invite, userHandle: "uh-1", passkey: key, now: T0 })!;
    const token = store.createSession(dana, T0);
    expect(JSON.stringify(db.prepare("SELECT * FROM staff_sessions").all())).not.toContain(token);
    const row = store.sessionByToken(token)!;
    expect(row.staffId).toBe(dana.id);
    expect(Date.parse(row.expiresAt) - T0.getTime()).toBe(SESSION_ABSOLUTE_MS);
    store.endSession(token, at(1000));
    expect(store.sessionByToken(token)!.endedAt).not.toBeNull();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run --project server test/staff/store.test.ts`
Expected: FAIL with "Cannot find module '../../src/staff/store.js'".

- [ ] **Step 3: Add the tables, tokens and store**

Append to `db/schema.sql`:

```sql
-- Plan 2b staff sign-in (spec §3.6, §4). Every row is keyed by its sandbox. Tokens are stored only as HMACs.
CREATE TABLE IF NOT EXISTS staff (
  id TEXT PRIMARY KEY,
  sandbox_id TEXT NOT NULL REFERENCES sandboxes(id),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  role TEXT NOT NULL CHECK (role IN ('owner','scheduler')),
  webauthn_user_id TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  disabled_at TEXT
);
CREATE INDEX IF NOT EXISTS staff_by_sandbox ON staff(sandbox_id);

CREATE TABLE IF NOT EXISTS passkeys (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL REFERENCES staff(id),
  sandbox_id TEXT NOT NULL REFERENCES sandboxes(id),
  public_key BLOB NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0,
  transports TEXT NOT NULL DEFAULT '[]',
  device_type TEXT NOT NULL CHECK (device_type IN ('singleDevice','multiDevice')),
  backed_up INTEGER NOT NULL CHECK (backed_up IN (0,1)),
  created_at TEXT NOT NULL,
  last_used_at TEXT
);
CREATE INDEX IF NOT EXISTS passkeys_by_staff ON passkeys(sandbox_id, staff_id);

CREATE TABLE IF NOT EXISTS staff_sessions (
  id_hash TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL REFERENCES staff(id),
  sandbox_id TEXT NOT NULL REFERENCES sandboxes(id),
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  ended_at TEXT
);

CREATE TABLE IF NOT EXISTS staff_invites (
  token_hash TEXT PRIMARY KEY,
  sandbox_id TEXT NOT NULL REFERENCES sandboxes(id),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  role TEXT NOT NULL CHECK (role IN ('owner','scheduler')),
  staff_id TEXT REFERENCES staff(id),
  created_by TEXT REFERENCES staff(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);
```

`src/staff/tokens.ts`:

```ts
import { createHmac, randomBytes, randomUUID } from "node:crypto";

/** Invite and session tokens: 32 random bytes, 43 url-safe characters. */
export const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;
export const newToken = (): string => randomBytes(32).toString("base64url");
/** What the database keeps instead of a token: a leaked table cannot be replayed as cookies or invite links. */
export const hashToken = (secret: string, token: string): string => createHmac("sha256", secret).update(token, "utf8").digest("base64url");
export const newStaffId = (): string => `st_${randomUUID()}`;
/** The WebAuthn user handle: random, never the name or an id that means something (W3C WebAuthn §14.6.1). */
export const newUserHandle = (): string => randomBytes(16).toString("base64url");
```

`src/staff/store.ts`:

```ts
import { inTransaction, type Db } from "../domain/db.js";
import { hashToken, newStaffId, newToken } from "./tokens.js";

export type StaffRole = "owner" | "scheduler";
export interface Staff { id: string; sandboxId: string; name: string; role: StaffRole; webauthnUserId: string; createdAt: string; disabledAt: string | null }
export interface Passkey {
  id: string; staffId: string; sandboxId: string; publicKey: Uint8Array; counter: number; transports: string[];
  deviceType: "singleDevice" | "multiDevice"; backedUp: boolean; createdAt: string; lastUsedAt: string | null;
}
export type NewPasskey = Pick<Passkey, "id" | "publicKey" | "counter" | "transports" | "deviceType" | "backedUp">;
export interface Invite { tokenHash: string; sandboxId: string; name: string; role: StaffRole; staffId: string | null; createdBy: string | null; createdAt: string; expiresAt: string; usedAt: string | null }
export interface SessionRow { idHash: string; staffId: string; sandboxId: string; createdAt: string; lastSeenAt: string; expiresAt: string; endedAt: string | null }
export type InviteLookup = { kind: "open"; invite: Invite } | { kind: "expired" } | { kind: "used" } | { kind: "unknown" };

export const INVITE_TTL_MS = 24 * 60 * 60 * 1000;
export const SESSION_IDLE_MS = 12 * 60 * 60 * 1000;
export const SESSION_ABSOLUTE_MS = 7 * 24 * 60 * 60 * 1000;

type Row = Record<string, unknown>;
const str = (v: unknown) => String(v);
const opt = (v: unknown) => (v === null || v === undefined ? null : String(v));
const toStaff = (r: Row): Staff => ({
  id: str(r.id), sandboxId: str(r.sandbox_id), name: str(r.name), role: str(r.role) as StaffRole,
  webauthnUserId: str(r.webauthn_user_id), createdAt: str(r.created_at), disabledAt: opt(r.disabled_at),
});
const toPasskey = (r: Row): Passkey => ({
  id: str(r.id), staffId: str(r.staff_id), sandboxId: str(r.sandbox_id), publicKey: new Uint8Array(r.public_key as Uint8Array),
  counter: Number(r.counter), transports: JSON.parse(str(r.transports)) as string[], deviceType: str(r.device_type) as Passkey["deviceType"],
  backedUp: Number(r.backed_up) === 1, createdAt: str(r.created_at), lastUsedAt: opt(r.last_used_at),
});
const toInvite = (r: Row): Invite => ({
  tokenHash: str(r.token_hash), sandboxId: str(r.sandbox_id), name: str(r.name), role: str(r.role) as StaffRole, staffId: opt(r.staff_id),
  createdBy: opt(r.created_by), createdAt: str(r.created_at), expiresAt: str(r.expires_at), usedAt: opt(r.used_at),
});
const toSession = (r: Row): SessionRow => ({
  idHash: str(r.id_hash), staffId: str(r.staff_id), sandboxId: str(r.sandbox_id), createdAt: str(r.created_at),
  lastSeenAt: str(r.last_seen_at), expiresAt: str(r.expires_at), endedAt: opt(r.ended_at),
});

/**
 * The only SQL for staff sign-in. Reads that take an id also take the sandbox; reads by token hash or credential id
 * do not, because the secret itself is the capability and the row carries its sandbox.
 */
export class StaffStore {
  constructor(private readonly db: Db, private readonly secret: string) {}

  hash(token: string): string { return hashToken(this.secret, token); }

  createInvite(o: { sandboxId: string; name: string; role: StaffRole; staffId?: string | null; createdBy?: string | null; now: Date; token?: string }): { token: string; expiresAt: string } {
    const token = o.token ?? newToken();
    const expiresAt = new Date(o.now.getTime() + INVITE_TTL_MS).toISOString();
    this.db.prepare(`INSERT INTO staff_invites (token_hash, sandbox_id, name, role, staff_id, created_by, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(this.hash(token), o.sandboxId, o.name, o.role, o.staffId ?? null, o.createdBy ?? null, o.now.toISOString(), expiresAt);
    return { token, expiresAt };
  }

  lookupInvite(token: string, now: Date): InviteLookup {
    const r = this.db.prepare("SELECT * FROM staff_invites WHERE token_hash = ?").get(this.hash(token)) as Row | undefined;
    if (!r) return { kind: "unknown" };
    const invite = toInvite(r);
    if (invite.usedAt) return { kind: "used" };
    if (Date.parse(invite.expiresAt) <= now.getTime()) return { kind: "expired" };
    return { kind: "open", invite };
  }

  /**
   * Uses the invite and stores the passkey in one transaction. Null when the invite was used or expired in the
   * meantime: the UPDATE flips used_at for exactly one caller (Review Focus 2).
   */
  enroll(o: { invite: Invite; userHandle: string; passkey: NewPasskey; now: Date }): Staff | null {
    const now = o.now.toISOString();
    return inTransaction(this.db, () => {
      const used = this.db.prepare("UPDATE staff_invites SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?")
        .run(now, o.invite.tokenHash, now);
      if (Number(used.changes) !== 1) return null;
      let staff = o.invite.staffId ? this.staffById(o.invite.sandboxId, o.invite.staffId) : null;
      if (!staff) {
        staff = { id: newStaffId(), sandboxId: o.invite.sandboxId, name: o.invite.name, role: o.invite.role, webauthnUserId: o.userHandle, createdAt: now, disabledAt: null };
        this.db.prepare("INSERT INTO staff (id, sandbox_id, name, role, webauthn_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?)")
          .run(staff.id, staff.sandboxId, staff.name, staff.role, staff.webauthnUserId, now);
      }
      const p = o.passkey;
      this.db.prepare(`INSERT INTO passkeys (id, staff_id, sandbox_id, public_key, counter, transports, device_type, backed_up, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(p.id, staff.id, staff.sandboxId, p.publicKey, p.counter, JSON.stringify(p.transports), p.deviceType, p.backedUp ? 1 : 0, now);
      return staff;
    });
  }

  staffById(sandboxId: string, id: string): Staff | null {
    const r = this.db.prepare("SELECT * FROM staff WHERE sandbox_id = ? AND id = ?").get(sandboxId, id) as Row | undefined;
    return r ? toStaff(r) : null;
  }

  listStaff(sandboxId: string): (Staff & { passkeys: number })[] {
    const rows = this.db.prepare(`SELECT s.*, (SELECT count(*) FROM passkeys p WHERE p.staff_id = s.id AND p.sandbox_id = s.sandbox_id) AS n
      FROM staff s WHERE s.sandbox_id = ? AND s.disabled_at IS NULL ORDER BY s.created_at`).all(sandboxId) as Row[];
    return rows.map((r) => ({ ...toStaff(r), passkeys: Number(r.n) }));
  }

  passkeyById(id: string): Passkey | null {
    const r = this.db.prepare("SELECT * FROM passkeys WHERE id = ?").get(id) as Row | undefined;
    return r ? toPasskey(r) : null;
  }

  passkeysFor(sandboxId: string, staffId: string): Passkey[] {
    return (this.db.prepare("SELECT * FROM passkeys WHERE sandbox_id = ? AND staff_id = ? ORDER BY created_at").all(sandboxId, staffId) as Row[]).map(toPasskey);
  }

  touchPasskey(id: string, counter: number, now: Date): void {
    this.db.prepare("UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ?").run(counter, now.toISOString(), id);
  }

  createSession(staff: Staff, now: Date): string {
    const token = newToken();
    this.db.prepare(`INSERT INTO staff_sessions (id_hash, staff_id, sandbox_id, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(this.hash(token), staff.id, staff.sandboxId, now.toISOString(), now.toISOString(), new Date(now.getTime() + SESSION_ABSOLUTE_MS).toISOString());
    return token;
  }

  sessionByToken(token: string): SessionRow | null {
    const r = this.db.prepare("SELECT * FROM staff_sessions WHERE id_hash = ?").get(this.hash(token)) as Row | undefined;
    return r ? toSession(r) : null;
  }

  touchSession(idHash: string, now: Date): void {
    this.db.prepare("UPDATE staff_sessions SET last_seen_at = ? WHERE id_hash = ? AND ended_at IS NULL").run(now.toISOString(), idHash);
  }

  endSession(token: string, now: Date): void {
    this.db.prepare("UPDATE staff_sessions SET ended_at = ? WHERE id_hash = ? AND ended_at IS NULL").run(now.toISOString(), this.hash(token));
  }
}
```

(Check `inTransaction`'s signature in `src/domain/db.ts` line 84: `inTransaction<T>(db: Db, fn: () => T): T`. If `Db` is not `DatabaseSync`, keep the `Db` alias.)

- [ ] **Step 4: Run the store tests**

Run: `npx vitest run --project server test/staff/store.test.ts`
Expected: PASS.

- [ ] **Step 5: Write the failing config and CLI tests**

Add to `test/config.test.ts`:

```ts
describe("SESSION_SECRET", () => {
  it("uses the dev secret locally and warns, never in production", () => {
    const dev = loadConfig({});
    expect(dev.sessionSecret).toBe(DEV_SESSION_SECRET);
    expect(configWarnings(dev).join(" ")).toMatch(/SESSION_SECRET/);
    expect(() => loadConfig({ NODE_ENV: "production", PUBLIC_BASE_URL: "https://covered.example" })).toThrow(/SESSION_SECRET/);
    expect(() => loadConfig({ SESSION_SECRET: "short" })).toThrow();
    expect(loadConfig({ SESSION_SECRET: "k".repeat(32) }).sessionSecret).toBe("k".repeat(32));
  });
});
```

(import `DEV_SESSION_SECRET` with `configWarnings` and `loadConfig` from `../src/config.js`.)

```ts
// test/staff/cli.test.ts
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { openDb } from "../../src/domain/db.js";
import { StaffStore } from "../../src/staff/store.js";
import { DEV_SESSION_SECRET } from "../../src/config.js";

const run = (dbPath: string, args: string[]) =>
  execFileSync("npx", ["tsx", "scripts/staff-invite.ts", ...args], { env: { ...process.env, DB_PATH: dbPath, SESSION_SECRET: "", PUBLIC_BASE_URL: "http://localhost:8080" }, encoding: "utf8", shell: process.platform === "win32" });

describe("npm run staff:invite", () => {
  it("prints a 24 h link the server can open", () => {
    const dbPath = join(mkdtempSync(join(tmpdir(), "covered-cli-")), "c.db");
    seedSandbox(openDb(dbPath), { sandboxId: "demo", now: new Date() });
    const out = run(dbPath, ["--sandbox", "demo", "--name", "Dana"]);
    const token = /\/invite\/([A-Za-z0-9_-]{43})/.exec(out)?.[1];
    expect(token).toBeDefined();
    expect(out).toMatch(/expires/i);
    expect(new StaffStore(openDb(dbPath), DEV_SESSION_SECRET).lookupInvite(token!, new Date()).kind).toBe("open");
  }, 30_000);

  it("refuses an unknown sandbox and a bad role, with a sentence that says what to do", () => {
    const dbPath = join(mkdtempSync(join(tmpdir(), "covered-cli-")), "c.db");
    openDb(dbPath);
    expect(() => run(dbPath, ["--sandbox", "nope", "--name", "Dana"])).toThrow(/No sandbox named "nope"/);
    expect(() => run(dbPath, ["--sandbox", "demo", "--name", "Dana", "--role", "admin"])).toThrow(/--role must be owner or scheduler/);
  }, 30_000);
});
```

- [ ] **Step 6: Run them to verify they fail**

Run: `npx vitest run --project server test/config.test.ts test/staff/cli.test.ts`
Expected: FAIL (`DEV_SESSION_SECRET` is not exported; `scripts/staff-invite.ts` does not exist).

- [ ] **Step 7: Add the config and the CLI**

In `src/config.ts` (if the engine plan already added `SESSION_SECRET` to `Env`, keep its line and add only what is missing):

```ts
/** Local development only: a fixed secret so the CLI and the server agree without setup. Production refuses it. */
export const DEV_SESSION_SECRET = "covered-dev-session-secret-not-for-production";
```

In `Env`: `SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 characters").optional(),`

`export type Config = z.infer<typeof Env> & { wsUrl: string; baseUrl: string; sessionSecret: string };`

In `loadConfig`, before the return:

```ts
  if (!parsed.SESSION_SECRET && parsed.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET is required in production: set a random value of at least 32 characters (for example `openssl rand -base64 48`).");
  }
  const sessionSecret = parsed.SESSION_SECRET ?? DEV_SESSION_SECRET;
  return { ...parsed, baseUrl, wsUrl, sessionSecret };
```

In `configWarnings`:

```ts
  if (!config.SESSION_SECRET) {
    out.push("SESSION_SECRET is not set: staff sign-in uses a fixed development secret. Set SESSION_SECRET before anyone real signs in.");
  }
```

`.env.example`, under `# Server`: add the line `SESSION_SECRET=` with the comment line above it `# Staff sign-in: a random value of at least 32 characters (required in production)`.

`scripts/staff-invite.ts`:

```ts
// npm run staff:invite -- --sandbox demo --name Dana [--role owner|scheduler] [--recover <staffId>]
// Prints a one-time sign-up link (24 h). The first owner of an agency gets their link here; later links come from an owner in the app.
import { parseArgs } from "node:util";
import "dotenv/config";
import { loadConfig } from "../src/config.js";
import { openDb } from "../src/domain/db.js";
import { StaffStore, type StaffRole } from "../src/staff/store.js";

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

const { values } = parseArgs({
  options: { sandbox: { type: "string" }, name: { type: "string" }, role: { type: "string", default: "owner" }, recover: { type: "string" } },
});
if (values.role !== "owner" && values.role !== "scheduler") fail("--role must be owner or scheduler");
const config = loadConfig();
const db = openDb(config.DB_PATH);
const sandboxId = values.sandbox ?? fail("Say which agency: --sandbox demo");
if (!db.prepare("SELECT id FROM sandboxes WHERE id = ?").get(sandboxId)) fail(`No sandbox named "${sandboxId}". Run npm run seed first, or check the name.`);
const store = new StaffStore(db, config.sessionSecret);
let name = values.name;
if (values.recover) {
  const staff = store.staffById(sandboxId, values.recover) ?? fail(`Nobody with id ${values.recover} in "${sandboxId}".`);
  name = staff.name;
}
if (!name || name.trim().length === 0 || name.trim().length > 60) fail("Give a name of 1 to 60 characters: --name Dana");
const { token, expiresAt } = store.createInvite({ sandboxId, name: name.trim(), role: values.role as StaffRole, staffId: values.recover ?? null, now: new Date() });
process.stdout.write(`Invite for ${name.trim()} (${values.role}${values.recover ? ", new passkey" : ""}):\n${config.baseUrl}/invite/${token}\nExpires ${expiresAt}. It works once.\n`);
```

`package.json` scripts: add `"staff:invite": "tsx scripts/staff-invite.ts",`.

- [ ] **Step 8: Run the server suite**

Run: `npx vitest run --project server && npm run typecheck`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add db/schema.sql src/staff src/config.ts .env.example scripts/staff-invite.ts package.json test/staff test/config.test.ts
git commit -m "feat(staff): staff, passkey, session and invite tables; invite CLI

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Passkey sessions and the `/api/auth/*` routes

**Files:**
- Modify: `package.json`, `package-lock.json` (`@simplewebauthn/server@14.2.0` exact, in `dependencies`)
- Create: `src/shared/auth-api.ts`
- Create: `src/web/passkey-auth.ts`, `src/web/auth-routes.ts`
- Modify: `src/server.ts` (dep `passkeys`), `src/main.ts`, `scripts/e2e-server.ts`
- Create: `scripts/e2e-invites.ts` (no imports, so Playwright specs can import it without loading the engine)
- Modify: `test/web/rig.ts` (option `depsFor(db)`, so a test can build deps over the rig's own database)
- Test: `test/web/passkey-auth.test.ts`, `test/web/auth-routes.test.ts`

**Interfaces:**
- Consumes: `StaffStore`, `Staff`, `SESSION_IDLE_MS`, `SESSION_ABSOLUTE_MS` (Task 4); `TOKEN_SHAPE`, `newUserHandle`, `newToken` (Task 4); `StaffAuth`, `StaffSession` from `src/web/staff-auth.ts` (engine); `isSameOrigin` from `src/web/approve.ts`.
- Produces:
  - `src/shared/auth-api.ts`: `type AuthErrorCode = "invite_unknown" | "invite_expired" | "invite_used" | "ceremony_expired" | "passkey_rejected" | "passkey_unknown" | "sign_in_required" | "owner_only" | "forbidden" | "bad_request"`; `interface AuthError { error: AuthErrorCode; message: string }`; `interface SignedIn { name: string; role: "owner" | "scheduler"; sandboxId: string }`; `interface AuthSessionResponse { session: SignedIn | null }`; `interface InviteInfo { name: string; role: "owner" | "scheduler"; expiresAt: string; recovery: boolean; invitedBy: string | null }` (`invitedBy`: the inviting owner's name, `null` for a CLI invite; spec §3.6 "who invited you"); `interface CeremonyStart { ceremonyId: string; options: unknown }`; `interface CreatedInvite { url: string; expiresAt: string }`; `interface StaffListResponse { staff: { id: string; name: string; role: "owner" | "scheduler"; passkeys: number; createdAt: string }[] }`.
  - `src/web/passkey-auth.ts`: `SESSION_COOKIE = "__Host-covered_staff"`; `readCookie(req: FastifyRequest, name: string): string | null`; `class PasskeyStaffAuth implements StaffAuth { constructor(store: StaffStore, now?: () => Date); sessionFor(req): StaffSession | null; start(staff: Staff, reply: FastifyReply): void; end(req, reply): void }`.
  - `src/web/auth-routes.ts`: `interface RelyingParty { id: string; name: string; origin: string }`; `interface PasskeyDeps { store: StaffStore; auth: PasskeyStaffAuth; rp: RelyingParty; now?: () => Date }`; `registerAuthRoutes(app, deps: PasskeyDeps & { publicOrigin?: string }): void`.
  - `buildServer` deps gain `passkeys?: PasskeyDeps` (routes registered only when given).
  - Routes (all JSON, `cache-control: no-store`): `GET /api/auth/session`, `GET /api/auth/invite/:token`, `POST /api/auth/register/options`, `POST /api/auth/register/verify`, `POST /api/auth/sign-in/options`, `POST /api/auth/sign-in/verify`, `POST /api/auth/sign-out`, `POST /api/auth/invites` (owner), `GET /api/auth/staff` (owner).
  - `scripts/e2e-invites.ts`: `E2E_INVITES = { open: string; expired: string; used: string }`.

- [ ] **Step 1: Install the library, pinned**

Run: `npm install --save-exact @simplewebauthn/server@14.2.0`
Then: `node -e "console.log(require('./package.json').dependencies['@simplewebauthn/server'])"`
Expected: `14.2.0` (no caret). Run `npm view @simplewebauthn/server@14.2.0 engines` and confirm `node: >=22.0.0`.

- [ ] **Step 2: Write the failing session tests**

```ts
// test/web/passkey-auth.test.ts
import type { FastifyRequest } from "fastify";
import { describe, expect, it } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { openDb } from "../../src/domain/db.js";
import { SESSION_ABSOLUTE_MS, SESSION_IDLE_MS, StaffStore, type Staff } from "../../src/staff/store.js";
import { PasskeyStaffAuth, readCookie, SESSION_COOKIE } from "../../src/web/passkey-auth.js";

const T0 = new Date("2026-12-10T10:00:00Z");
function setup() {
  const db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: T0 });
  const store = new StaffStore(db, "s".repeat(32));
  const inv = store.lookupInvite(store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", now: T0 }).token, T0);
  if (inv.kind !== "open") throw new Error();
  const dana = store.enroll({ invite: inv.invite, userHandle: "uh", passkey: { id: "c1", publicKey: new Uint8Array([1]), counter: 0, transports: [], deviceType: "multiDevice", backedUp: true }, now: T0 }) as Staff;
  let now = T0;
  const auth = new PasskeyStaffAuth(store, () => now);
  const token = store.createSession(dana, T0);
  const req = (cookie?: string) => ({ headers: cookie === undefined ? {} : { cookie } }) as unknown as FastifyRequest;
  return { store, auth, token, req, setNow: (d: Date) => { now = d; } };
}

describe("readCookie", () => {
  it("finds one cookie among many and ignores look-alikes", () => {
    const r = { headers: { cookie: `x=1; ${SESSION_COOKIE}x=bad; ${SESSION_COOKIE}=good; y=2` } } as unknown as FastifyRequest;
    expect(readCookie(r, SESSION_COOKIE)).toBe("good");
    expect(readCookie({ headers: {} } as unknown as FastifyRequest, SESSION_COOKIE)).toBeNull();
  });
});

describe("PasskeyStaffAuth.sessionFor", () => {
  it("knows the signed-in person from the cookie", () => {
    const { auth, token, req } = setup();
    expect(auth.sessionFor(req(`${SESSION_COOKIE}=${token}`))).toMatchObject({ sandboxId: "demo", name: "Dana", role: "owner" });
    expect(auth.sessionFor(req())).toBeNull();
    expect(auth.sessionFor(req(`${SESSION_COOKIE}=not-a-token`))).toBeNull();
  });

  it("expires after exactly 12 h idle, and a visit inside the window extends it (Review Focus 5)", () => {
    const { auth, token, req, setNow } = setup();
    const c = req(`${SESSION_COOKIE}=${token}`);
    setNow(new Date(T0.getTime() + SESSION_IDLE_MS - 1));
    expect(auth.sessionFor(c)).not.toBeNull();                  // touches last_seen
    setNow(new Date(T0.getTime() + 2 * SESSION_IDLE_MS - 2));
    expect(auth.sessionFor(c)).not.toBeNull();
    setNow(new Date(T0.getTime() + 3 * SESSION_IDLE_MS));
    expect(auth.sessionFor(c)).toBeNull();
  });

  it("ends at 7 days even when used every hour", () => {
    const { auth, token, req, setNow } = setup();
    const c = req(`${SESSION_COOKIE}=${token}`);
    for (let h = 1; h * 3_600_000 < SESSION_ABSOLUTE_MS; h++) { setNow(new Date(T0.getTime() + h * 3_600_000)); auth.sessionFor(c); }
    setNow(new Date(T0.getTime() + SESSION_ABSOLUTE_MS));
    expect(auth.sessionFor(c)).toBeNull();
  });

  it("forgets a session that was ended", () => {
    const { auth, store, token, req } = setup();
    store.endSession(token, T0);
    expect(auth.sessionFor(req(`${SESSION_COOKIE}=${token}`))).toBeNull();
  });
});
```

- [ ] **Step 3: Write the failing route tests**

First give the rig a way to build deps over its own database. In `test/web/rig.ts`:

```ts
export async function rig(extra: Partial<Omit<ServerDeps, "config" | "repo" | "llm" | "log">> & { withEvents?: boolean; depsFor?: (db: Db) => Partial<ServerDeps> } = {}) {
  const db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: new Date("2026-12-10T10:00:00Z") });
  const repo = new Repo(db);
  const events = new EventStore(db);
  const { withEvents = true, depsFor, ...deps } = extra;
  const app = await buildServer({
    config: loadConfig({}), repo, llm: new FakeLlm([]), log: createLogger("silent"),
    ...(withEvents ? { events } : {}), ...deps, ...(depsFor ? depsFor(db) : {}),
  });
  return { db, repo, events, app };
}
```

(import `type Db` from `../../src/domain/db.js`.)

The WebAuthn signatures themselves are proven by the browser e2e (Task 6, CDP virtual authenticator); here the two verify functions are replaced so each route's decisions can be driven.

```ts
// test/web/auth-routes.test.ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@simplewebauthn/server", async (orig) => ({
  ...(await orig<typeof import("@simplewebauthn/server")>()),
  verifyRegistrationResponse: vi.fn(),
  verifyAuthenticationResponse: vi.fn(),
}));
import { verifyAuthenticationResponse, verifyRegistrationResponse } from "@simplewebauthn/server";
import { StaffStore } from "../../src/staff/store.js";
import { PasskeyStaffAuth, SESSION_COOKIE } from "../../src/web/passkey-auth.js";
import { rig } from "./rig.js";

const RP = { id: "localhost", name: "Covered", origin: "http://localhost:4173" };
const JSON_POST = { "content-type": "application/json", origin: "http://localhost:4173", host: "localhost:4173" };
const fakeResponse = (id: string) => ({ id, rawId: id, type: "public-key", response: {}, clientExtensionResults: {} });
const registered = (id: string) => ({
  verified: true,
  registrationInfo: { credential: { id, publicKey: new Uint8Array([9]), counter: 0, transports: ["internal"] }, credentialDeviceType: "multiDevice", credentialBackedUp: true },
});

async function setup() {
  let store!: StaffStore;
  let auth!: PasskeyStaffAuth;
  const r = await rig({
    depsFor: (db) => {
      store = new StaffStore(db, "s".repeat(32));
      auth = new PasskeyStaffAuth(store);
      return { staffAuth: auth, passkeys: { store, auth, rp: RP } };
    },
  });
  return { ...r, store, auth };
}
const cookieOf = (res: { headers: Record<string, unknown> }) => String(res.headers["set-cookie"] ?? "").split(";")[0]!;

beforeEach(() => vi.mocked(verifyRegistrationResponse).mockReset());

describe("invite lookup", () => {
  it("answers open, expired, used and unknown with their own codes", async () => {
    const { app, store } = await setup();
    const open = store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", now: new Date() }).token;
    const old = store.createInvite({ sandboxId: "demo", name: "Old", role: "owner", now: new Date(Date.now() - 25 * 3_600_000) }).token;
    expect((await app.inject({ url: `/api/auth/invite/${open}` })).json()).toMatchObject({ name: "Dana", role: "owner", recovery: false, invitedBy: null });
    expect((await app.inject({ url: `/api/auth/invite/${old}` })).statusCode).toBe(410);
    expect((await app.inject({ url: `/api/auth/invite/${old}` })).json().error).toBe("invite_expired");
    expect((await app.inject({ url: `/api/auth/invite/${"x".repeat(43)}` })).statusCode).toBe(404);
    expect((await app.inject({ url: "/api/auth/invite/short" })).statusCode).toBe(404);
  });
});

describe("enrolment", () => {
  it("creates the person, signs them in with a strict cookie, and uses the invite", async () => {
    const { app, store } = await setup();
    const token = store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", now: new Date() }).token;
    const start = await app.inject({ method: "POST", url: "/api/auth/register/options", headers: JSON_POST, payload: { token } });
    expect(start.statusCode).toBe(200);
    const { ceremonyId, options } = start.json();
    expect(options.rp).toEqual({ id: "localhost", name: "Covered" });
    expect(options.authenticatorSelection).toMatchObject({ residentKey: "required", userVerification: "required" });
    vi.mocked(verifyRegistrationResponse).mockResolvedValueOnce(registered("cred-1") as never);
    const done = await app.inject({ method: "POST", url: "/api/auth/register/verify", headers: JSON_POST, payload: { ceremonyId, response: fakeResponse("cred-1") } });
    expect(done.statusCode).toBe(200);
    expect(done.json()).toEqual({ session: { name: "Dana", role: "owner", sandboxId: "demo" } });
    expect(String(done.headers["set-cookie"])).toMatch(new RegExp(`^${SESSION_COOKIE}=[A-Za-z0-9_-]{43}; Path=/; Max-Age=604800; HttpOnly; Secure; SameSite=Strict$`));
    expect(vi.mocked(verifyRegistrationResponse).mock.calls[0]![0]).toMatchObject({ expectedChallenge: options.challenge, expectedOrigin: RP.origin, expectedRPID: RP.id, requireUserVerification: true });
    const session = await app.inject({ url: "/api/auth/session", headers: { cookie: cookieOf(done) } });
    expect(session.json().session.name).toBe("Dana");
    expect(session.headers["cache-control"]).toBe("no-store");
  });

  it("two tabs racing one invite: one passkey, one 410 invite_used (Review Focus 2)", async () => {
    const { app, store } = await setup();
    const token = store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", now: new Date() }).token;
    const a = (await app.inject({ method: "POST", url: "/api/auth/register/options", headers: JSON_POST, payload: { token } })).json();
    const b = (await app.inject({ method: "POST", url: "/api/auth/register/options", headers: JSON_POST, payload: { token } })).json();
    vi.mocked(verifyRegistrationResponse).mockResolvedValueOnce(registered("cred-a") as never).mockResolvedValueOnce(registered("cred-b") as never);
    const [ra, rb] = await Promise.all([
      app.inject({ method: "POST", url: "/api/auth/register/verify", headers: JSON_POST, payload: { ceremonyId: a.ceremonyId, response: fakeResponse("cred-a") } }),
      app.inject({ method: "POST", url: "/api/auth/register/verify", headers: JSON_POST, payload: { ceremonyId: b.ceremonyId, response: fakeResponse("cred-b") } }),
    ]);
    expect([ra.statusCode, rb.statusCode].sort()).toEqual([200, 410]);
    expect([ra, rb].find((r) => r.statusCode === 410)!.json().error).toBe("invite_used");
    expect([store.passkeyById("cred-a"), store.passkeyById("cred-b")].filter(Boolean)).toHaveLength(1);
  });

  it("a ceremony id works once, and a failed verification signs nobody in", async () => {
    const { app, store } = await setup();
    const token = store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", now: new Date() }).token;
    const { ceremonyId } = (await app.inject({ method: "POST", url: "/api/auth/register/options", headers: JSON_POST, payload: { token } })).json();
    vi.mocked(verifyRegistrationResponse).mockResolvedValueOnce({ verified: false } as never);
    const bad = await app.inject({ method: "POST", url: "/api/auth/register/verify", headers: JSON_POST, payload: { ceremonyId, response: fakeResponse("x") } });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error).toBe("passkey_rejected");
    expect(bad.headers["set-cookie"]).toBeUndefined();
    const again = await app.inject({ method: "POST", url: "/api/auth/register/verify", headers: JSON_POST, payload: { ceremonyId, response: fakeResponse("x") } });
    expect(again.json().error).toBe("ceremony_expired");
    expect(store.lookupInvite(token, new Date()).kind).toBe("open"); // a failed attempt does not burn the invite
  });

  it("a thrown verification (malformed response) is a 400, never a 500", async () => {
    const { app, store } = await setup();
    const token = store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", now: new Date() }).token;
    const { ceremonyId } = (await app.inject({ method: "POST", url: "/api/auth/register/options", headers: JSON_POST, payload: { token } })).json();
    vi.mocked(verifyRegistrationResponse).mockRejectedValueOnce(new Error("Unexpected attestation"));
    const res = await app.inject({ method: "POST", url: "/api/auth/register/verify", headers: JSON_POST, payload: { ceremonyId, response: fakeResponse("x") } });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).not.toMatch(/attestation/i);
  });
});

describe("sign-in and sign-out", () => {
  async function enrolled() {
    const s = await setup();
    const token = s.store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", now: new Date() }).token;
    const { ceremonyId } = (await s.app.inject({ method: "POST", url: "/api/auth/register/options", headers: JSON_POST, payload: { token } })).json();
    vi.mocked(verifyRegistrationResponse).mockResolvedValueOnce(registered("cred-1") as never);
    await s.app.inject({ method: "POST", url: "/api/auth/register/verify", headers: JSON_POST, payload: { ceremonyId, response: fakeResponse("cred-1") } });
    return s;
  }

  it("signs in with a known passkey and stores the new counter", async () => {
    const { app, store } = await enrolled();
    const { ceremonyId, options } = (await app.inject({ method: "POST", url: "/api/auth/sign-in/options", headers: JSON_POST, payload: {} })).json();
    expect(options.userVerification).toBe("required");
    expect(options.allowCredentials ?? []).toEqual([]); // discoverable: the browser offers the passkey, nobody types a name
    vi.mocked(verifyAuthenticationResponse).mockResolvedValueOnce({ verified: true, authenticationInfo: { newCounter: 7 } } as never);
    const res = await app.inject({ method: "POST", url: "/api/auth/sign-in/verify", headers: JSON_POST, payload: { ceremonyId, response: fakeResponse("cred-1") } });
    expect(res.statusCode).toBe(200);
    expect(store.passkeyById("cred-1")!.counter).toBe(7);
    const out = await app.inject({ method: "POST", url: "/api/auth/sign-out", headers: { ...JSON_POST, cookie: cookieOf(res) }, payload: {} });
    expect(String(out.headers["set-cookie"])).toMatch(/Max-Age=0/);
    expect((await app.inject({ url: "/api/auth/session", headers: { cookie: cookieOf(res) } })).json().session).toBeNull();
  });

  it("an unknown passkey is passkey_unknown (the screen offers an invite), not a crash", async () => {
    const { app } = await enrolled();
    const { ceremonyId } = (await app.inject({ method: "POST", url: "/api/auth/sign-in/options", headers: JSON_POST, payload: {} })).json();
    const res = await app.inject({ method: "POST", url: "/api/auth/sign-in/verify", headers: JSON_POST, payload: { ceremonyId, response: fakeResponse("nobody") } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("passkey_unknown");
  });

  it("refuses every POST from another site, and anything but JSON", async () => {
    const { app } = await setup();
    const cross = await app.inject({ method: "POST", url: "/api/auth/sign-in/options", headers: { ...JSON_POST, origin: "https://evil.example", "sec-fetch-site": "cross-site" }, payload: {} });
    expect(cross.statusCode).toBe(403);
    const form = await app.inject({ method: "POST", url: "/api/auth/sign-in/options", headers: { ...JSON_POST, "content-type": "application/x-www-form-urlencoded" }, payload: "a=1" });
    expect(form.statusCode).toBe(415);
  });
});

describe("owner tools", () => {
  it("only an owner can invite; the link is on this site and the name is checked", async () => {
    const { app, store } = await setup();
    const owner = store.lookupInvite(store.createInvite({ sandboxId: "demo", name: "Dana", role: "owner", now: new Date() }).token, new Date());
    const sched = store.lookupInvite(store.createInvite({ sandboxId: "demo", name: "Sam", role: "scheduler", now: new Date() }).token, new Date());
    if (owner.kind !== "open" || sched.kind !== "open") throw new Error();
    const key = (id: string) => ({ id, publicKey: new Uint8Array([1]), counter: 0, transports: [], deviceType: "multiDevice" as const, backedUp: true });
    const dana = store.enroll({ invite: owner.invite, userHandle: "u1", passkey: key("k1"), now: new Date() })!;
    const sam = store.enroll({ invite: sched.invite, userHandle: "u2", passkey: key("k2"), now: new Date() })!;
    const as = (staff: typeof dana) => ({ ...JSON_POST, cookie: `${SESSION_COOKIE}=${store.createSession(staff, new Date())}` });
    const ok = await app.inject({ method: "POST", url: "/api/auth/invites", headers: as(dana), payload: { name: "Lee", role: "scheduler" } });
    expect(ok.statusCode).toBe(200);
    // The invite page names who invited (spec §3.6): Dana made this one.
    expect((await app.inject({ url: new URL(ok.json().url).pathname.replace("/invite/", "/api/auth/invite/") })).json().invitedBy).toBe("Dana");
    expect(ok.json().url).toMatch(/^http:\/\/localhost:4173\/invite\/[A-Za-z0-9_-]{43}$/);
    expect((await app.inject({ method: "POST", url: "/api/auth/invites", headers: as(sam), payload: { name: "Lee", role: "scheduler" } })).statusCode).toBe(403);
    expect((await app.inject({ method: "POST", url: "/api/auth/invites", headers: JSON_POST, payload: { name: "Lee", role: "scheduler" } })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: "/api/auth/invites", headers: as(dana), payload: { name: "", role: "scheduler" } })).statusCode).toBe(400);
    const list = await app.inject({ url: "/api/auth/staff", headers: as(dana) });
    expect(list.json().staff.map((s: { name: string }) => s.name)).toEqual(["Dana", "Sam"]);
    const recover = await app.inject({ method: "POST", url: "/api/auth/invites", headers: as(dana), payload: { staffId: sam.id } });
    expect(recover.statusCode).toBe(200);
  });
});
```

- [ ] **Step 4: Run both to verify they fail**

Run: `npx vitest run --project server test/web/passkey-auth.test.ts test/web/auth-routes.test.ts`
Expected: FAIL with "Cannot find module '../../src/web/passkey-auth.js'".

- [ ] **Step 5: Write the shared shapes and the session reader**

```ts
// src/shared/auth-api.ts
// Staff sign-in shapes, shared by /api/auth/* (src/web/auth-routes.ts) and the web screens.

export type StaffRoleName = "owner" | "scheduler";
export type AuthErrorCode =
  | "invite_unknown" | "invite_expired" | "invite_used" | "ceremony_expired" | "passkey_rejected" | "passkey_unknown"
  | "sign_in_required" | "owner_only" | "forbidden" | "bad_request";
export interface AuthError { error: AuthErrorCode; message: string }
export interface SignedIn { name: string; role: StaffRoleName; sandboxId: string }
export interface AuthSessionResponse { session: SignedIn | null }
/** `invitedBy`: the inviting owner's name (spec §3.6 "who invited you"); null for an invite made by the CLI. */
export interface InviteInfo { name: string; role: StaffRoleName; expiresAt: string; recovery: boolean; invitedBy: string | null }
/** `options` is @simplewebauthn's options JSON; the web types it from @simplewebauthn/browser. */
export interface CeremonyStart { ceremonyId: string; options: unknown }
export interface CreatedInvite { url: string; expiresAt: string }
export interface StaffListResponse { staff: { id: string; name: string; role: StaffRoleName; passkeys: number; createdAt: string }[] }
```

```ts
// src/web/passkey-auth.ts
import type { FastifyReply, FastifyRequest } from "fastify";
import { SESSION_ABSOLUTE_MS, SESSION_IDLE_MS, type Staff, type StaffStore } from "../staff/store.js";
import { TOKEN_SHAPE } from "../staff/tokens.js";
import type { StaffAuth, StaffSession } from "./staff-auth.js";

/** __Host-: Secure, Path=/ and no Domain, so no subdomain can set or read it (spec §3.6). */
export const SESSION_COOKIE = "__Host-covered_staff";
const TOUCH_EVERY_MS = 60_000;

export function readCookie(req: FastifyRequest, name: string): string | null {
  const header = req.headers.cookie;
  if (typeof header !== "string") return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

const cookie = (value: string, maxAgeS: number) => `${SESSION_COOKIE}=${value}; Path=/; Max-Age=${maxAgeS}; HttpOnly; Secure; SameSite=Strict`;

/** Server-side sessions behind one HttpOnly cookie: 12 h idle, 7 days absolute (spec §3.6). Synchronous, as StaffAuth requires. */
export class PasskeyStaffAuth implements StaffAuth {
  constructor(private readonly store: StaffStore, private readonly now: () => Date = () => new Date()) {}

  sessionFor(req: FastifyRequest): StaffSession | null {
    const token = readCookie(req, SESSION_COOKIE);
    if (!token || !TOKEN_SHAPE.test(token)) return null;
    const row = this.store.sessionByToken(token);
    if (!row || row.endedAt) return null;
    const now = this.now().getTime();
    if (now >= Date.parse(row.expiresAt) || now - Date.parse(row.lastSeenAt) >= SESSION_IDLE_MS) return null;
    const staff = this.store.staffById(row.sandboxId, row.staffId);
    if (!staff || staff.disabledAt) return null;
    if (now - Date.parse(row.lastSeenAt) >= TOUCH_EVERY_MS) this.store.touchSession(row.idHash, new Date(now));
    return { staffId: staff.id, sandboxId: staff.sandboxId, name: staff.name, role: staff.role };
  }

  start(staff: Staff, reply: FastifyReply): void {
    reply.header("set-cookie", cookie(this.store.createSession(staff, this.now()), SESSION_ABSOLUTE_MS / 1000));
  }

  end(req: FastifyRequest, reply: FastifyReply): void {
    const token = readCookie(req, SESSION_COOKIE);
    if (token && TOKEN_SHAPE.test(token)) this.store.endSession(token, this.now());
    reply.header("set-cookie", cookie("", 0));
  }
}
```

- [ ] **Step 6: Write the routes**

```ts
// src/web/auth-routes.ts
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AuthError, AuthErrorCode, AuthSessionResponse, CeremonyStart, CreatedInvite, InviteInfo, SignedIn, StaffListResponse } from "../shared/auth-api.js";
import type { Staff, StaffStore } from "../staff/store.js";
import { newToken, newUserHandle, TOKEN_SHAPE } from "../staff/tokens.js";
import { isSameOrigin } from "./approve.js";
import type { PasskeyStaffAuth } from "./passkey-auth.js";
import type { StaffSession } from "./staff-auth.js";

export interface RelyingParty { id: string; name: string; origin: string }
export interface PasskeyDeps { store: StaffStore; auth: PasskeyStaffAuth; rp: RelyingParty; now?: () => Date }

const CEREMONY_TTL_MS = 5 * 60_000;
const CEREMONY_CAP = 1_000;
type Ceremony =
  | { kind: "register"; challenge: string; inviteToken: string; userHandle: string; expiresAt: number }
  | { kind: "sign-in"; challenge: string; expiresAt: number };

/** Challenges live in memory for five minutes and are used once; the oldest go first past the cap. */
class Ceremonies {
  private readonly open = new Map<string, Ceremony>();
  put(c: Ceremony): string {
    if (this.open.size >= CEREMONY_CAP) this.open.delete(this.open.keys().next().value!);
    const id = newToken();
    this.open.set(id, c);
    return id;
  }
  take<K extends Ceremony["kind"]>(id: string, kind: K, now: number): Extract<Ceremony, { kind: K }> | null {
    const c = this.open.get(id);
    this.open.delete(id);
    return c && c.kind === kind && c.expiresAt > now ? (c as Extract<Ceremony, { kind: K }>) : null;
  }
}

const MESSAGE: Record<AuthErrorCode, string> = {
  invite_unknown: "This invite link isn't one Covered made.",
  invite_expired: "This invite link has expired.",
  invite_used: "This invite link has already been used.",
  ceremony_expired: "That took too long. Start again.",
  passkey_rejected: "Your passkey couldn't be checked. Try again.",
  passkey_unknown: "Covered doesn't know this passkey.",
  sign_in_required: "Sign in first.",
  owner_only: "Only an owner can do this.",
  forbidden: "Sign-in must come from this site.",
  bad_request: "Covered couldn't read this request.",
};
const fail = (reply: FastifyReply, status: number, error: AuthErrorCode) => reply.code(status).send({ error, message: MESSAGE[error] } satisfies AuthError);
const JSON_TYPE = /^application\/json\s*(?:;|$)/i;
const signedIn = (s: Staff | StaffSession): SignedIn => ({ name: s.name, role: s.role, sandboxId: s.sandboxId });
const credential = z.object({ id: z.string().min(1).max(1024), rawId: z.string().max(1024), type: z.literal("public-key") }).loose();
const VERIFY = z.object({ ceremonyId: z.string().regex(TOKEN_SHAPE), response: credential }).strict();
const TOKEN_BODY = z.object({ token: z.string().regex(TOKEN_SHAPE) }).strict();
const NEW_INVITE = z.union([
  z.object({ name: z.string().trim().min(1).max(60), role: z.enum(["owner", "scheduler"]) }).strict(),
  z.object({ staffId: z.string().min(1).max(80) }).strict(),
]);

export function registerAuthRoutes(app: FastifyInstance, deps: PasskeyDeps & { publicOrigin?: string }): void {
  const { store, auth, rp } = deps;
  const now = deps.now ?? (() => new Date());
  const ceremonies = new Ceremonies();

  // Every route under /api/auth: never cached; every POST is same-origin JSON (the 2a approve guard, reused).
  app.register(async (scope) => {
    scope.addHook("onRequest", async (req, reply) => {
      reply.header("cache-control", "no-store");
      if (req.method !== "POST") return;
      if (!isSameOrigin(req, deps.publicOrigin)) return fail(reply, 403, "forbidden");
      if (!JSON_TYPE.test(req.headers["content-type"] ?? "")) return reply.code(415).send({ error: "bad_request", message: "Send JSON." } satisfies AuthError);
    });
    scope.setErrorHandler((error, req, reply) => {
      const code = (error as { code?: unknown }).code;
      if (typeof code === "string" && code.startsWith("FST_ERR_CTP_")) return fail(reply, code === "FST_ERR_CTP_BODY_TOO_LARGE" ? 413 : 400, "bad_request");
      req.log.error({ err: error }, "auth route failed");
      return reply.code(500).send({ error: "bad_request", message: "Covered hit an error. Try again." } satisfies AuthError);
    });

    scope.get("/api/auth/session", async (req): Promise<AuthSessionResponse> => {
      const s = auth.sessionFor(req);
      return { session: s ? signedIn(s) : null };
    });

    scope.get("/api/auth/invite/:token", async (req, reply) => {
      const { token } = req.params as { token: string };
      if (!TOKEN_SHAPE.test(token)) return fail(reply, 404, "invite_unknown");
      const found = store.lookupInvite(token, now());
      switch (found.kind) {
        case "open": {
          const by = found.invite.createdBy ? store.staffById(found.invite.sandboxId, found.invite.createdBy) : null;
          return { name: found.invite.name, role: found.invite.role, expiresAt: found.invite.expiresAt, recovery: found.invite.staffId !== null, invitedBy: by?.name ?? null } satisfies InviteInfo;
        }
        case "expired": return fail(reply, 410, "invite_expired");
        case "used": return fail(reply, 410, "invite_used");
        case "unknown": return fail(reply, 404, "invite_unknown");
      }
    });

    scope.post("/api/auth/register/options", { bodyLimit: 1024 }, async (req, reply) => {
      const body = TOKEN_BODY.safeParse(req.body);
      if (!body.success) return fail(reply, 400, "bad_request");
      const found = store.lookupInvite(body.data.token, now());
      if (found.kind !== "open") return fail(reply, found.kind === "unknown" ? 404 : 410, `invite_${found.kind}`);
      const existing = found.invite.staffId ? store.staffById(found.invite.sandboxId, found.invite.staffId) : null;
      const userHandle = existing?.webauthnUserId ?? newUserHandle();
      const options = await generateRegistrationOptions({
        rpName: rp.name, rpID: rp.id, userName: found.invite.name, userDisplayName: found.invite.name,
        userID: new Uint8Array(Buffer.from(userHandle, "base64url")), attestationType: "none",
        excludeCredentials: existing ? store.passkeysFor(existing.sandboxId, existing.id).map((p) => ({ id: p.id, transports: p.transports as never })) : [],
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
      });
      const ceremonyId = ceremonies.put({ kind: "register", challenge: options.challenge, inviteToken: body.data.token, userHandle, expiresAt: now().getTime() + CEREMONY_TTL_MS });
      return { ceremonyId, options } satisfies CeremonyStart;
    });

    scope.post("/api/auth/register/verify", { bodyLimit: 16 * 1024 }, async (req, reply) => {
      const body = VERIFY.safeParse(req.body);
      if (!body.success) return fail(reply, 400, "bad_request");
      const c = ceremonies.take(body.data.ceremonyId, "register", now().getTime());
      if (!c) return fail(reply, 400, "ceremony_expired");
      const found = store.lookupInvite(c.inviteToken, now());
      if (found.kind !== "open") return fail(reply, found.kind === "unknown" ? 404 : 410, `invite_${found.kind}`);
      let info;
      try {
        const v = await verifyRegistrationResponse({
          response: body.data.response as unknown as RegistrationResponseJSON, expectedChallenge: c.challenge,
          expectedOrigin: rp.origin, expectedRPID: rp.id, requireUserVerification: true,
        });
        if (!v.verified || !v.registrationInfo) return fail(reply, 400, "passkey_rejected");
        info = v.registrationInfo;
      } catch (err) {
        req.log.warn({ err }, "registration did not verify");
        return fail(reply, 400, "passkey_rejected");
      }
      const staff = store.enroll({
        invite: found.invite, userHandle: c.userHandle, now: now(),
        passkey: {
          id: info.credential.id, publicKey: info.credential.publicKey, counter: info.credential.counter,
          transports: info.credential.transports ?? [], deviceType: info.credentialDeviceType, backedUp: info.credentialBackedUp,
        },
      });
      if (!staff) return fail(reply, 410, "invite_used");
      auth.start(staff, reply);
      return { session: signedIn(staff) } satisfies AuthSessionResponse;
    });

    scope.post("/api/auth/sign-in/options", { bodyLimit: 256 }, async () => {
      const options = await generateAuthenticationOptions({ rpID: rp.id, userVerification: "required" });
      const ceremonyId = ceremonies.put({ kind: "sign-in", challenge: options.challenge, expiresAt: now().getTime() + CEREMONY_TTL_MS });
      return { ceremonyId, options } satisfies CeremonyStart;
    });

    scope.post("/api/auth/sign-in/verify", { bodyLimit: 16 * 1024 }, async (req, reply) => {
      const body = VERIFY.safeParse(req.body);
      if (!body.success) return fail(reply, 400, "bad_request");
      const c = ceremonies.take(body.data.ceremonyId, "sign-in", now().getTime());
      if (!c) return fail(reply, 400, "ceremony_expired");
      const key = store.passkeyById(body.data.response.id);
      const staff = key ? store.staffById(key.sandboxId, key.staffId) : null;
      if (!key || !staff || staff.disabledAt) return fail(reply, 400, "passkey_unknown");
      try {
        const v = await verifyAuthenticationResponse({
          response: body.data.response as unknown as AuthenticationResponseJSON, expectedChallenge: c.challenge,
          expectedOrigin: rp.origin, expectedRPID: rp.id, requireUserVerification: true,
          credential: { id: key.id, publicKey: key.publicKey as never, counter: key.counter, transports: key.transports as never },
        });
        if (!v.verified) return fail(reply, 400, "passkey_rejected");
        store.touchPasskey(key.id, v.authenticationInfo.newCounter, now());
      } catch (err) {
        req.log.warn({ err }, "sign-in did not verify");
        return fail(reply, 400, "passkey_rejected");
      }
      auth.start(staff, reply);
      return { session: signedIn(staff) } satisfies AuthSessionResponse;
    });

    scope.post("/api/auth/sign-out", { bodyLimit: 256 }, async (req, reply) => {
      auth.end(req, reply);
      return { session: null } satisfies AuthSessionResponse;
    });

    const owner = (req: FastifyRequest, reply: FastifyReply): StaffSession | null => {
      const s = auth.sessionFor(req);
      if (!s) { void fail(reply, 401, "sign_in_required"); return null; }
      if (s.role !== "owner") { void fail(reply, 403, "owner_only"); return null; }
      return s;
    };

    scope.post("/api/auth/invites", { bodyLimit: 1024 }, async (req, reply) => {
      const s = owner(req, reply);
      if (!s) return reply;
      const body = NEW_INVITE.safeParse(req.body);
      if (!body.success) return fail(reply, 400, "bad_request");
      let name: string, role: Staff["role"], staffId: string | null = null;
      if ("staffId" in body.data) {
        const who = store.staffById(s.sandboxId, body.data.staffId);
        if (!who) return fail(reply, 400, "bad_request");
        ({ name, role } = who);
        staffId = who.id;
      } else ({ name, role } = body.data);
      const { token, expiresAt } = store.createInvite({ sandboxId: s.sandboxId, name, role, staffId, createdBy: s.staffId, now: now() });
      return { url: `${rp.origin}/invite/${token}`, expiresAt } satisfies CreatedInvite;
    });

    scope.get("/api/auth/staff", async (req, reply) => {
      const s = owner(req, reply);
      if (!s) return reply;
      return { staff: store.listStaff(s.sandboxId).map((x) => ({ id: x.id, name: x.name, role: x.role, passkeys: x.passkeys, createdAt: x.createdAt })) } satisfies StaffListResponse;
    });
  });
}
```

(`z.object(...).loose()` is zod 4's passthrough; if the project's zod build lacks it, use `z.looseObject({...})`. The `as never` casts bridge `string[]` to the library's `AuthenticatorTransportFuture[]` and `Uint8Array` to its `Uint8Array_`; keep them on those two fields only.)

- [ ] **Step 7: Wire the server, main and the e2e server**

`src/server.ts`: import `registerAuthRoutes, type PasskeyDeps` from `./web/auth-routes.js`; add to `WebDeps`:

```ts
  /** Staff sign-in (Plan 2b web). The same PasskeyStaffAuth must also be passed as `staffAuth`, so the gates see its sessions. */
  passkeys?: PasskeyDeps;
```

and after the `if (deps.events) { … }` block:

```ts
  if (deps.passkeys) {
    const publicOrigin = config.baseUrl === DEFAULT_BASE_URL ? undefined : new URL(config.baseUrl).origin;
    registerAuthRoutes(app, { ...deps.passkeys, publicOrigin });
  }
```

`src/main.ts`, after the `events` line (keep whatever the engine plan already passes):

```ts
const staffStore = new StaffStore(db, config.sessionSecret);
const staffAuth = new PasskeyStaffAuth(staffStore);
const base = new URL(config.baseUrl);
const passkeys = { store: staffStore, auth: staffAuth, rp: { id: base.hostname, name: "Covered", origin: base.origin } };
```

and pass `staffAuth, passkeys` into the existing `buildServer({ … })` call. (Imports: `StaffStore` from `./staff/store.js`, `PasskeyStaffAuth` from `./web/passkey-auth.js`.)

> **Controller note (2026-12-11, cross-plan check):** the engine plan (Task 16) turns `src/main.ts` into a thin call to `buildLive(config, options)` in `src/app/live.ts`. `LiveOptions` takes `db?: Db` and `serverDeps?: Partial<ServerDeps>`. So in `main.ts`:
> 1. open the db first (`openDb(config.DB_PATH)`);
> 2. build `StaffStore`, `PasskeyStaffAuth` and `passkeys` on that db;
> 3. call `buildLive(config, { db, serverDeps: { staffAuth, passkeys } })`.
>
> Do not edit `live.ts` unless `ServerDeps` lacks the `passkeys` field. If it does, add the field to `buildServer`'s deps type: `ServerDeps` is derived from it.

`scripts/e2e-invites.ts`:

```ts
/** Fixed invite tokens the passkey e2e opens (43 url-safe characters each). */
export const E2E_INVITES = {
  open: "e2e-open-invite".padEnd(43, "0"),
  expired: "e2e-expired-invite".padEnd(43, "0"),
  used: "e2e-used-invite".padEnd(43, "0"),
} as const;
```

`scripts/e2e-server.ts`, before `buildServer`:

```ts
const config = loadConfig({ DEMO_SANDBOX_ID: E2E_SANDBOX_ID, VALIDATE_TWILIO_SIGNATURE: "false" });
const staffStore = new StaffStore(db, config.sessionSecret);
const staffAuth = new PasskeyStaffAuth(staffStore);
const now = new Date();
staffStore.createInvite({ sandboxId: E2E_SANDBOX_ID, name: "Dana", role: "owner", now, token: E2E_INVITES.open });
staffStore.createInvite({ sandboxId: E2E_SANDBOX_ID, name: "Old link", role: "scheduler", now: new Date(now.getTime() - 25 * 3_600_000), token: E2E_INVITES.expired });
const used = staffStore.createInvite({ sandboxId: E2E_SANDBOX_ID, name: "Used link", role: "scheduler", now, token: E2E_INVITES.used });
db.prepare("UPDATE staff_invites SET used_at = ? WHERE token_hash = ?").run(now.toISOString(), staffStore.hash(used.token));
// WebAuthn refuses an IP as relying party (ruling B12): passkey tests open http://localhost:<port>.
const passkeys = { store: staffStore, auth: staffAuth, rp: { id: "localhost", name: "Covered", origin: `http://localhost:${port}` } };
```

(import `E2E_INVITES` from `./e2e-invites.js`, `StaffStore` from `../src/staff/store.js`, `PasskeyStaffAuth` from `../src/web/passkey-auth.js`) and pass `config, staffAuth, passkeys` to `buildServer` (replacing the inline `loadConfig(...)`; move the `port` constant above this block if it is declared later).

- [ ] **Step 8: Run the tests**

Run: `npx vitest run --project server test/web/passkey-auth.test.ts test/web/auth-routes.test.ts && npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add package.json package-lock.json src/shared/auth-api.ts src/web/passkey-auth.ts src/web/auth-routes.ts src/server.ts src/main.ts scripts/e2e-server.ts scripts/e2e-invites.ts test/web/rig.ts test/web/passkey-auth.test.ts test/web/auth-routes.test.ts
git commit -m "feat(auth): passkey sessions and /api/auth routes (@simplewebauthn/server 14.2.0)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---


### Task 6: Sign-in and invite screens, the header chip, the footer facts

Spec §3.6 screens; every state designed (Review Focus 3). The screens are lazy routes; `@simplewebauthn/browser` lands only in their chunk.

**Files:**
- Modify: `package.json`, `package-lock.json` (`@simplewebauthn/browser@14.2.0` exact, `devDependencies`, like every bundled web library)
- Modify: `src/shared/routes.ts` (pages `signIn`, `invite`; `INVITE_TOKEN`; `safeNext`), `test/shared/routes.test.ts`, `test/web/static.test.ts`
- Create: `web/src/staff/ceremony.ts`, `web/src/staff/use-staff-session.ts`, `web/src/staff/staff-chip.tsx`, `web/src/staff/staff.module.css`
- Create: `web/src/ui/avatar.tsx`, `web/src/ui/avatar.module.css`
- Create: `web/src/pages/sign-in-page.tsx`, `web/src/pages/invite-page.tsx`, `web/src/pages/owner-panel.tsx`
- Modify: `web/src/app.tsx` (two lazy routes), `web/src/ui/page-frame.tsx`, `web/src/ui/site-header.tsx`, `web/src/ui/site-header.module.css` (account slot), `web/src/ui/site-footer.tsx` (facts, sign-in link), `web/src/pages/board-page.tsx`, `web/src/pages/replay-page.tsx`, `web/src/pages/status-page.tsx` (pass the chip)
- Modify: `web/src/landing/sections.tsx` section 06 line "No trackers, no cookies." (ruling B7)
- Modify: `web/scripts/prerender.ts` (`BOARD_ONLY_COPY` gains the sign-in words)
- Test: `web/test/ceremony.test.ts`, `web/test/sign-in-page.test.tsx`, `web/test/invite-page.test.tsx`, `web/test/staff-chip.test.tsx`, `web/e2e/passkey.spec.ts`; Modify: `web/e2e/pages.ts`

**Interfaces:**
- Consumes: `AuthSessionResponse`, `SignedIn`, `InviteInfo`, `CeremonyStart`, `CreatedInvite`, `StaffListResponse`, `AuthError` from `@shared/auth-api` (Task 5); routes `/api/auth/*` (Task 5); `initialOf` (Task 1); `Tone` from `web/src/ui/state-words.ts`; `E2E_INVITES` from `scripts/e2e-invites.ts`.
- Produces:
  - `src/shared/routes.ts`: `PageRoute` gains `{ name: "signIn" }` and `{ name: "invite"; token: string }`; `INVITE_TOKEN = /^[A-Za-z0-9_-]{43}$/`; `paths.signIn(next?: string): string`, `paths.invite(token: string): string`; `safeNext(raw: string | null): string | null` (a same-site page path or null).
  - `web/src/staff/ceremony.ts`: `type CeremonyOutcome = { kind: "signed_in"; session: SignedIn } | { kind: "unsupported" } | { kind: "cancelled" } | { kind: "already_registered" } | { kind: "refused"; error: AuthErrorCode; message: string } | { kind: "network" }`; `interface CeremonyDeps`; `enroll(token: string, deps?: CeremonyDeps): Promise<CeremonyOutcome>`; `signIn(deps?: CeremonyDeps): Promise<CeremonyOutcome>`; `passkeysSupported(deps?): boolean`.
  - `web/src/staff/use-staff-session.ts`: `type StaffSessionState = { kind: "checking" } | { kind: "off" } | { kind: "signed_out" } | { kind: "signed_in"; session: SignedIn } | { kind: "unreachable" }`; `useStaffSession(fetchImpl?): { state: StaffSessionState; set: (s: StaffSessionState) => void; reload: () => void }`.
  - `web/src/staff/staff-chip.tsx`: `StaffChip()`.
  - `web/src/ui/avatar.tsx`: `Avatar({ name, tone = "quiet", size = "md" }: { name: string; tone?: Tone; size?: "sm" | "md" | "lg" })`: initial in a circle, `aria-hidden` (the name is always written beside it).
  - `PageFrame` and `SiteHeader` gain `account?: ReactNode`.
  - `web/src/pages/invite-page.tsx`: `inviteTicks(role: "owner" | "scheduler"): [string, string, string]` (spec §3.6's three ticks); `InvitePage` reads `InviteInfo.invitedBy` (Task 5).

- [ ] **Step 1: Install the browser library, pinned**

Run: `npm install --save-dev --save-exact @simplewebauthn/browser@14.2.0`
Expected: `package.json` devDependencies shows `"@simplewebauthn/browser": "14.2.0"`.

- [ ] **Step 2: Write the failing route tests**

Add to `test/shared/routes.test.ts`:

```ts
import { INVITE_TOKEN, safeNext } from "../../src/shared/routes.js";

describe("staff pages", () => {
  const token = "a".repeat(43);
  it("matches sign-in and a well-formed invite, nothing else", () => {
    expect(matchPage("/sign-in")).toEqual({ name: "signIn" });
    expect(matchPage(`/invite/${token}`)).toEqual({ name: "invite", token });
    expect(matchPage("/invite/short")).toBeNull();
    expect(matchPage(`/invite/${token}/x`)).toBeNull();
    expect(matchPage(paths.invite(token))).toEqual({ name: "invite", token });
    expect(INVITE_TOKEN.test(token)).toBe(true);
  });
  it("returns to a page only on this site (no open redirect)", () => {
    expect(paths.signIn("/board/cmp_1")).toBe("/sign-in?next=%2Fboard%2Fcmp_1");
    expect(safeNext("/board/cmp_1")).toBe("/board/cmp_1");
    for (const bad of [null, "", "//evil.example", "https://evil.example/board/x", "/\\evil.example", "/no-such-page", "javascript:alert(1)", "/sign-in"]) expect(safeNext(bad), String(bad)).toBeNull();
  });
});
```

In `test/web/static.test.ts`, where the table is built from `PAGE_DEFS`, give each parameterised def a sample that its own param accepts:

```ts
  const sample = (d: (typeof PAGE_DEFS)[number], id: string) => (d.param?.key === "token" ? "t".repeat(43) : id);
  const table = PAGE_DEFS.flatMap((d) => (d.param ? ids.map((id) => d.path(sample(d, id))) : [d.path("")]));
```

- [ ] **Step 3: Run them to verify they fail**

Run: `npx vitest run --project server test/shared/routes.test.ts test/web/static.test.ts`
Expected: FAIL (`INVITE_TOKEN` and `safeNext` are not exported; `d.param` does not exist).

- [ ] **Step 4: Add the pages to the shared routes**

`src/shared/routes.ts` becomes:

```ts
// Page routes, shared by the server's SPA fallback (src/web/static.ts) and the web router, so they cannot disagree.

export type PageRoute =
  | { name: "landing" }
  | { name: "board"; campaignId: string }
  | { name: "replay"; campaignId: string }
  | { name: "status" }
  | { name: "signIn" }
  | { name: "invite"; token: string };

/** Engine campaign ids are `cmp_<uuid>`; the recorded landing run is `cmp_demo_run`. Nothing else may reach a page. */
export const CAMPAIGN_ID = /^[A-Za-z0-9_-]{1,80}$/;
/** Invite tokens: 32 random bytes, base64url (src/staff/tokens.ts). */
export const INVITE_TOKEN = /^[A-Za-z0-9_-]{43}$/;

interface PageDef {
  readonly name: PageRoute["name"];
  /** Matches the normalized path; group 1 is the route's one parameter, when it has one. */
  readonly pattern: RegExp;
  readonly path: (param: string) => string;
  readonly param?: { readonly key: "campaignId" | "token"; readonly valid: RegExp };
}

export const PAGE_DEFS: readonly PageDef[] = [
  { name: "landing", pattern: /^\/$/, path: () => "/" },
  { name: "status", pattern: /^\/status$/, path: () => "/status" },
  { name: "signIn", pattern: /^\/sign-in$/, path: () => "/sign-in" },
  { name: "board", pattern: /^\/board\/([^/]+)$/, path: (id) => `/board/${id}`, param: { key: "campaignId", valid: CAMPAIGN_ID } },
  { name: "replay", pattern: /^\/campaigns\/([^/]+)\/replay$/, path: (id) => `/campaigns/${id}/replay`, param: { key: "campaignId", valid: CAMPAIGN_ID } },
  { name: "invite", pattern: /^\/invite\/([^/]+)$/, path: (t) => `/invite/${t}`, param: { key: "token", valid: INVITE_TOKEN } },
];

export function matchPage(pathname: string): PageRoute | null {
  const p = pathname === "" ? "/" : pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  for (const def of PAGE_DEFS) {
    const m = def.pattern.exec(p);
    if (!m) continue;
    if (!def.param) return { name: def.name } as PageRoute;
    if (def.param.valid.test(m[1]!)) return { name: def.name, [def.param.key]: m[1]! } as PageRoute;
  }
  return null;
}

const pathOf = (name: PageRoute["name"]) => PAGE_DEFS.find((d) => d.name === name)!.path;

/** Where sign-in may send someone back to: a page of this site that is not sign-in itself; anything else is null. */
export function safeNext(raw: string | null): string | null {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return null;
  const route = matchPage(raw.split(/[?#]/)[0]!);
  return route && route.name !== "signIn" ? raw : null;
}

export const paths = {
  landing: (): string => pathOf("landing")(""),
  board: (campaignId: string): string => pathOf("board")(campaignId),
  replay: (campaignId: string): string => pathOf("replay")(campaignId),
  status: (): string => pathOf("status")(""),
  signIn: (next?: string): string => (next ? `${pathOf("signIn")("")}?next=${encodeURIComponent(next)}` : pathOf("signIn")("")),
  invite: (token: string): string => pathOf("invite")(token),
};
```

Run: `npx vitest run --project server test/shared/routes.test.ts test/web/static.test.ts`
Expected: PASS. Then `npm run typecheck`: the web `RoutePage` switch now fails its `never` check (2a P9), which Step 9 fixes.

- [ ] **Step 5: Write the failing ceremony tests**

```ts
// web/test/ceremony.test.ts
import { describe, expect, it, vi } from "vitest";
import { enroll, signIn, type CeremonyDeps } from "../src/staff/ceremony";

const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const err = (name: string, code?: string) => Object.assign(new Error(name), { name, code });
function deps(o: Partial<CeremonyDeps> & { responses?: Response[] } = {}): CeremonyDeps {
  const queue = [...(o.responses ?? [ok({ ceremonyId: "c".repeat(43), options: { challenge: "x" } }), ok({ session: { name: "Dana", role: "owner", sandboxId: "demo" } })])];
  return {
    fetch: o.fetch ?? (vi.fn(async () => queue.shift()!) as unknown as typeof fetch),
    supports: o.supports ?? (() => true),
    startRegistration: o.startRegistration ?? (vi.fn(async () => ({ id: "k" })) as never),
    startAuthentication: o.startAuthentication ?? (vi.fn(async () => ({ id: "k" })) as never),
  };
}

describe("passkey ceremonies (Review Focus 3)", () => {
  it("signs in", async () => {
    expect(await signIn(deps())).toEqual({ kind: "signed_in", session: { name: "Dana", role: "owner", sandboxId: "demo" } });
  });
  it("says unsupported before asking the server anything", async () => {
    const d = deps({ supports: () => false });
    expect(await signIn(d)).toEqual({ kind: "unsupported" });
    expect(d.fetch).not.toHaveBeenCalled();
  });
  it("a cancelled or timed-out prompt is 'cancelled', never an error", async () => {
    expect(await signIn(deps({ startAuthentication: vi.fn(async () => { throw err("NotAllowedError", "ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY"); }) as never }))).toEqual({ kind: "cancelled" });
    expect(await signIn(deps({ startAuthentication: vi.fn(async () => { throw err("AbortError", "ERROR_CEREMONY_ABORTED"); }) as never }))).toEqual({ kind: "cancelled" });
  });
  it("knows a passkey already on this device", async () => {
    const d = deps({ startRegistration: vi.fn(async () => { throw err("InvalidStateError", "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED"); }) as never });
    expect(await enroll("t".repeat(43), d)).toEqual({ kind: "already_registered" });
  });
  it("passes the server's refusal through with its code", async () => {
    const d = deps({ responses: [ok({ error: "invite_used", message: "This invite link has already been used." }, 410)] });
    expect(await enroll("t".repeat(43), d)).toEqual({ kind: "refused", error: "invite_used", message: "This invite link has already been used." });
  });
  it("a network drop at either step is 'network'", async () => {
    expect(await signIn(deps({ fetch: vi.fn(async () => { throw new TypeError("Failed to fetch"); }) as never }))).toEqual({ kind: "network" });
    const halfway = deps({ responses: [ok({ ceremonyId: "c".repeat(43), options: {} })] });
    (halfway.fetch as ReturnType<typeof vi.fn>).mockImplementationOnce(async () => ok({ ceremonyId: "c".repeat(43), options: {} })).mockImplementationOnce(async () => { throw new TypeError("offline"); });
    expect(await signIn(halfway)).toEqual({ kind: "network" });
  });
  it("an answer that is not the documented shape is 'network', never a crash", async () => {
    expect(await signIn(deps({ responses: [new Response("<html>", { status: 502 })] }))).toEqual({ kind: "network" });
  });
});
```

- [ ] **Step 6: Write `ceremony.ts` and `use-staff-session.ts`**

```ts
// web/src/staff/ceremony.ts
import type { AuthErrorCode, SignedIn } from "@shared/auth-api";
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from "@simplewebauthn/browser";

export type CeremonyOutcome =
  | { kind: "signed_in"; session: SignedIn }
  | { kind: "unsupported" }
  | { kind: "cancelled" }
  | { kind: "already_registered" }
  | { kind: "refused"; error: AuthErrorCode; message: string }
  | { kind: "network" };

export interface CeremonyDeps {
  fetch: typeof fetch;
  supports: () => boolean;
  startRegistration: typeof startRegistration;
  startAuthentication: typeof startAuthentication;
}
const browserDeps = (): CeremonyDeps => ({ fetch: (...a) => fetch(...a), supports: browserSupportsWebAuthn, startRegistration, startAuthentication });
export const passkeysSupported = (d: Pick<CeremonyDeps, "supports"> = browserDeps()): boolean => d.supports();

type Step<T> = { ok: true; value: T } | { ok: false; outcome: CeremonyOutcome };
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null;

async function post<T>(d: CeremonyDeps, url: string, body: unknown, read: (x: Record<string, unknown>) => T | null): Promise<Step<T>> {
  let res: Response;
  try {
    res = await d.fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });
  } catch {
    return { ok: false, outcome: { kind: "network" } };
  }
  const json: unknown = await res.json().catch(() => null);
  if (!isObj(json)) return { ok: false, outcome: { kind: "network" } };
  if (!res.ok) {
    return typeof json.error === "string" && typeof json.message === "string"
      ? { ok: false, outcome: { kind: "refused", error: json.error as AuthErrorCode, message: json.message } }
      : { ok: false, outcome: { kind: "network" } };
  }
  const value = read(json);
  return value === null ? { ok: false, outcome: { kind: "network" } } : { ok: true, value };
}

const readStart = (x: Record<string, unknown>) => (typeof x.ceremonyId === "string" && isObj(x.options) ? { ceremonyId: x.ceremonyId, options: x.options } : null);
const readSession = (x: Record<string, unknown>): SignedIn | null => {
  const s = x.session;
  return isObj(s) && typeof s.name === "string" && (s.role === "owner" || s.role === "scheduler") && typeof s.sandboxId === "string"
    ? { name: s.name, role: s.role, sandboxId: s.sandboxId } : null;
};

/** What the browser's own prompt said, in the screen's states. A closed prompt and a timeout are the same to a person. */
function fromBrowser(err: unknown): CeremonyOutcome {
  const name = err instanceof Error ? err.name : "";
  const code = isObj(err) && typeof err.code === "string" ? err.code : "";
  if (code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED") return { kind: "already_registered" };
  if (name === "NotAllowedError" || name === "AbortError" || code === "ERROR_CEREMONY_ABORTED") return { kind: "cancelled" };
  if (err instanceof Error && /not supported/i.test(err.message)) return { kind: "unsupported" };
  return { kind: "refused", error: "passkey_rejected", message: "This device couldn't use a passkey. Try again, or use another device." };
}

type Options<F extends (a: { optionsJSON: never }) => unknown> = Parameters<F>[0]["optionsJSON"];

export async function enroll(token: string, d: CeremonyDeps = browserDeps()): Promise<CeremonyOutcome> {
  if (!d.supports()) return { kind: "unsupported" };
  const start = await post(d, "/api/auth/register/options", { token }, readStart);
  if (!start.ok) return start.outcome;
  let response: unknown;
  try {
    response = await d.startRegistration({ optionsJSON: start.value.options as Options<typeof startRegistration> });
  } catch (err) {
    return fromBrowser(err);
  }
  const done = await post(d, "/api/auth/register/verify", { ceremonyId: start.value.ceremonyId, response }, readSession);
  return done.ok ? { kind: "signed_in", session: done.value } : done.outcome;
}

export async function signIn(d: CeremonyDeps = browserDeps()): Promise<CeremonyOutcome> {
  if (!d.supports()) return { kind: "unsupported" };
  const start = await post(d, "/api/auth/sign-in/options", {}, readStart);
  if (!start.ok) return start.outcome;
  let response: unknown;
  try {
    response = await d.startAuthentication({ optionsJSON: start.value.options as Options<typeof startAuthentication> });
  } catch (err) {
    return fromBrowser(err);
  }
  const done = await post(d, "/api/auth/sign-in/verify", { ceremonyId: start.value.ceremonyId, response }, readSession);
  return done.ok ? { kind: "signed_in", session: done.value } : done.outcome;
}
```

```ts
// web/src/staff/use-staff-session.ts
import type { SignedIn } from "@shared/auth-api";
import { useCallback, useEffect, useState } from "react";

export type StaffSessionState =
  | { kind: "checking" } | { kind: "off" } | { kind: "signed_out" } | { kind: "signed_in"; session: SignedIn } | { kind: "unreachable" };

/** Who is signed in, from GET /api/auth/session. "off": this server runs no sign-in (404), so nothing is offered. */
export function useStaffSession(fetchImpl: typeof fetch = (...a) => fetch(...a)) {
  const [state, set] = useState<StaffSessionState>({ kind: "checking" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let gone = false;
    (async () => {
      try {
        const res = await fetchImpl("/api/auth/session", { credentials: "same-origin" });
        if (res.status === 404) return gone || set({ kind: "off" });
        const body = (await res.json().catch(() => null)) as { session?: SignedIn | null } | null;
        if (gone) return;
        if (!res.ok || !body || body.session === undefined) return set({ kind: "unreachable" });
        set(body.session ? { kind: "signed_in", session: body.session } : { kind: "signed_out" });
      } catch {
        if (!gone) set({ kind: "unreachable" });
      }
    })();
    return () => { gone = true; };
  }, [fetchImpl, attempt]);
  const reload = useCallback(() => { set({ kind: "checking" }); setAttempt((n) => n + 1); }, []);
  return { state, set, reload };
}
```

Run: `npx vitest run --project web web/test/ceremony.test.ts`
Expected: PASS.

- [ ] **Step 7: Write the failing screen tests**

```tsx
// web/test/sign-in-page.test.tsx
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SignInPage } from "../src/pages/sign-in-page";
import type { CeremonyOutcome } from "../src/staff/ceremony";

const session = (body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
const setup = (outcome: CeremonyOutcome, signedIn: unknown = null, supported = true) => {
  const start = vi.fn(async () => outcome);
  render(<SignInPage fetchImpl={session({ session: signedIn })} ceremony={{ signIn: start, supported: () => supported }} />);
  return start;
};

describe("/sign-in", () => {
  it("has one button and a sentence that says what a passkey is", async () => {
    setup({ kind: "cancelled" });
    expect(await screen.findByRole("button", { name: "Sign in with your passkey" })).toBeTruthy();
    expect(screen.getByText(/the same lock you use to open your phone or computer/i)).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    // Spec §3.6: the passkey is the only button on the page (no password field, no "email me a link").
    expect(within(screen.getByRole("main")).getAllByRole("button")).toHaveLength(1);
    expect(screen.queryByRole("textbox")).toBeNull();
  });
  it("cancelled: says nothing changed and offers the same button again", async () => {
    const start = setup({ kind: "cancelled" });
    await userEvent.click(await screen.findByRole("button", { name: "Sign in with your passkey" }));
    expect(await screen.findByText("Sign-in was cancelled. Nothing changed.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Sign in with your passkey" }));
    expect(start).toHaveBeenCalledTimes(2);
  });
  it("unsupported: says which browsers work, with no dead button", async () => {
    setup({ kind: "cancelled" }, null, false);
    expect(await screen.findByRole("heading", { level: 1, name: "This browser can't use passkeys" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Sign in with your passkey" })).toBeNull();
  });
  it("an unknown passkey points at an invite, not at a password", async () => {
    setup({ kind: "refused", error: "passkey_unknown", message: "Covered doesn't know this passkey." });
    await userEvent.click(await screen.findByRole("button", { name: "Sign in with your passkey" }));
    expect(await screen.findByText("Covered doesn't know this passkey; ask your agency owner for a new invite.")).toBeTruthy();
    expect(within(screen.getByRole("main")).getAllByRole("button")).toHaveLength(1); // still one action: try again
  });
  it("the network error card is one sentence, one action, and says whom to ask", async () => {
    setup({ kind: "network" });
    await userEvent.click(await screen.findByRole("button", { name: "Sign in with your passkey" }));
    const card = await screen.findByRole("alert");
    expect(card.textContent).toMatch(/ask your agency owner/);
    expect(within(card).getAllByRole("button")).toHaveLength(1);
  });
  it("network: an error box with a retry", async () => {
    setup({ kind: "network" });
    await userEvent.click(await screen.findByRole("button", { name: "Sign in with your passkey" }));
    expect(await screen.findByRole("button", { name: /try again/i })).toBeTruthy();
  });
  it("while the prompt is open the button says so and cannot be pressed twice", async () => {
    let finish!: (o: CeremonyOutcome) => void;
    const start = vi.fn(() => new Promise<CeremonyOutcome>((r) => { finish = r; }));
    render(<SignInPage fetchImpl={session({ session: null })} ceremony={{ signIn: start, supported: () => true }} />);
    await userEvent.click(await screen.findByRole("button", { name: "Sign in with your passkey" }));
    const waiting = screen.getByRole("button", { name: "Waiting for your passkey…" });
    expect(waiting.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(waiting);
    expect(start).toHaveBeenCalledTimes(1);
    finish({ kind: "cancelled" });
    await waitFor(() => expect(screen.getByText("Sign-in was cancelled. Nothing changed.")).toBeTruthy());
  });
  it("signed in: name, role and sign out; never a pronoun", async () => {
    setup({ kind: "cancelled" }, { name: "Dana", role: "scheduler", sandboxId: "demo" });
    expect(await screen.findByRole("heading", { level: 1, name: "You're signed in, Dana" })).toBeTruthy();
    expect(screen.getByText("Scheduler")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\b(he|she|his|her|him)\b/i);
  });
});
```

```tsx
// web/test/invite-page.test.tsx
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { InvitePage } from "../src/pages/invite-page";
import type { CeremonyOutcome } from "../src/staff/ceremony";

const TOKEN = "t".repeat(43);
const answer = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const show = (fetchImpl: typeof fetch, outcome: CeremonyOutcome = { kind: "signed_in", session: { name: "Dana", role: "owner", sandboxId: "demo" } }) =>
  render(<InvitePage token={TOKEN} fetchImpl={fetchImpl} ceremony={{ enroll: vi.fn(async () => outcome), supported: () => true }} />);

describe("/invite/:token (Review Focus 2)", () => {
  it("welcomes the person by name and makes the passkey", async () => {
    show(answer(200, { name: "Dana", role: "owner", expiresAt: "2026-12-11T10:00:00Z", recovery: false, invitedBy: null }));
    expect(await screen.findByRole("heading", { level: 1, name: "Welcome, Dana" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Create your passkey" }));
    expect(await screen.findByRole("heading", { level: 1, name: "You're signed in, Dana" })).toBeTruthy();
  });
  it.each([
    [410, "invite_expired", "This invite link has expired"],
    [410, "invite_used", "This invite link has already been used"],
    [404, "invite_unknown", "This invite link isn't one Covered made"],
  ])("%d %s has its own designed page", async (status, error, title) => {
    show(answer(status, { error, message: "x" }));
    expect(await screen.findByRole("heading", { level: 1, name: title })).toBeTruthy();
    // Spec §3.6: one sentence, one action, whom to ask.
    const card = screen.getByRole("heading", { level: 1 }).closest("[data-card]")!;
    expect(within(card).getByText("Ask your agency owner for a new invite.")).toBeTruthy();
    expect(card.querySelectorAll("a, button")).toHaveLength(1);
  });
  it("is a single card: who invited, three ticks, one button, the small print (spec §3.6)", async () => {
    show(answer(200, { name: "Sam", role: "scheduler", expiresAt: "2026-12-11T10:00:00Z", recovery: false, invitedBy: "Dana" }));
    const h1 = await screen.findByRole("heading", { level: 1, name: "Welcome, Sam" });
    const card = h1.closest("[data-card]")!;
    expect(within(card).getByText(/Dana/).closest("p")!.textContent).toBe("Dana invited you to Covered");
    const ticks = within(card).getByRole("list", { name: "Before you start" });
    expect(within(ticks).getAllByRole("listitem")).toHaveLength(3);
    expect(ticks.querySelectorAll("svg[data-glyph='check']")).toHaveLength(3);
    expect(ticks.textContent).toMatch(/Nothing is sent to your phone/);
    expect(ticks.textContent).toMatch(/confirm bookings\.$/); // a scheduler is not told they can invite
    expect(within(card).getAllByRole("button")).toHaveLength(1);
    expect(within(card).getByText(/^Works once, expires \d{1,2}:\d\d\s[ap]\.m\.$/)).toBeTruthy();
  });
  it("a CLI invite with no inviter names the agency instead", async () => {
    show(answer(200, { name: "Dana", role: "owner", expiresAt: "2026-12-11T10:00:00Z", recovery: false, invitedBy: null }));
    expect(await screen.findByText("Your agency invited you to Covered")).toBeTruthy();
    expect(screen.getByText(/invite your staff\.$/)).toBeTruthy();
  });
  it("a second tab that loses the race shows 'already used', not an error", async () => {
    show(answer(200, { name: "Dana", role: "owner", expiresAt: "2026-12-11T10:00:00Z", recovery: false, invitedBy: null }), { kind: "refused", error: "invite_used", message: "This invite link has already been used." });
    await userEvent.click(await screen.findByRole("button", { name: "Create your passkey" }));
    expect(await screen.findByRole("heading", { level: 1, name: "This invite link has already been used" })).toBeTruthy();
  });
  it("a passkey already on this device says sign in instead", async () => {
    show(answer(200, { name: "Dana", role: "owner", expiresAt: "2026-12-11T10:00:00Z", recovery: true, invitedBy: "Dana" }), { kind: "already_registered" });
    await userEvent.click(await screen.findByRole("button", { name: "Create your passkey" }));
    expect(await screen.findByRole("link", { name: "Sign in with your passkey" })).toBeTruthy();
  });
});
```

```tsx
// web/test/staff-chip.test.tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StaffChip } from "../src/staff/staff-chip";

const answer = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("StaffChip", () => {
  it("reserves its place while checking (no layout shift), then shows the person", async () => {
    const { container } = render(<StaffChip fetchImpl={answer(200, { session: { name: "Dana", role: "owner", sandboxId: "demo" } })} />);
    expect(container.querySelector("[data-state='checking']")).toBeTruthy();
    expect(await screen.findByRole("link", { name: "Signed in as Dana" })).toBeTruthy();
  });
  it("offers sign-in when signed out, and nothing at all when the server has no sign-in", async () => {
    render(<StaffChip fetchImpl={answer(200, { session: null })} />);
    expect(await screen.findByRole("link", { name: "Staff sign-in" })).toBeTruthy();
    const off = render(<StaffChip fetchImpl={answer(404, {})} />);
    await vi.waitFor(() => expect(off.container.querySelector("[data-state='off']")).toBeTruthy());
    expect(off.container.querySelector("a")).toBeNull();
  });
});
```

- [ ] **Step 8: Run them to verify they fail**

Run: `npx vitest run --project web web/test/sign-in-page.test.tsx web/test/invite-page.test.tsx web/test/staff-chip.test.tsx`
Expected: FAIL with "Failed to resolve import "../src/pages/sign-in-page"".

- [ ] **Step 9: Write the avatar, chip, screens and routing**

```tsx
// web/src/ui/avatar.tsx
import { initialOf } from "../words/vocabulary";
import type { Tone } from "./state-words";
import s from "./avatar.module.css";

/** An initial in a circle (ruling B11). Hidden from assistive technology: the name is always written beside it. */
export function Avatar({ name, tone = "quiet", size = "md" }: { name: string; tone?: Tone; size?: "sm" | "md" | "lg" }) {
  return <span className={s.avatar} data-tone={tone} data-size={size} aria-hidden="true">{initialOf(name)}</span>;
}
```

```css
/* web/src/ui/avatar.module.css: tone repeats the state word beside it; it never carries meaning alone. */
.avatar {
  display: inline-grid;
  place-items: center;
  flex: none;
  inline-size: 2.5rem;
  block-size: 2.5rem;
  border-radius: 50%;
  font-weight: 600;
  font-size: var(--step-body);
  line-height: 1;
  background: var(--sunken);
  color: var(--ink);
  border: 1px solid var(--line-strong);
}
.avatar[data-size="sm"] { inline-size: 1.75rem; block-size: 1.75rem; font-size: var(--step-small); }
.avatar[data-size="lg"] { inline-size: 3.25rem; block-size: 3.25rem; font-size: var(--step-lead); }
/* Ruling B16: no amber. Live is a solid ink edge, waiting a dashed one; green and red are the only state colours. */
.avatar[data-tone="live"] { background: var(--surface); border: 2px solid var(--ink); }
.avatar[data-tone="good"] { background: var(--covered); color: var(--on-covered); border-color: var(--covered); }
.avatar[data-tone="bad"] { background: var(--alert); color: var(--on-alert); border-color: var(--alert); }
.avatar[data-tone="wait"] { background: var(--surface); border: 2px dashed var(--ink); }
```

```tsx
// web/src/staff/staff-chip.tsx
import { paths } from "@shared/routes";
import { Link, usePathname } from "../router";
import { Avatar } from "../ui/avatar";
import { cleanUntrusted, UntrustedText } from "../ui/untrusted-text";
import s from "./staff.module.css";
import { useStaffSession } from "./use-staff-session";

/** The header's signed-in chip (spec §3.6). Its box is always the same size, so the header never moves when it fills in. */
export function StaffChip({ fetchImpl }: { fetchImpl?: typeof fetch }) {
  const { state } = useStaffSession(fetchImpl);
  const here = usePathname();
  return (
    <span className={s.chip} data-state={state.kind}>
      {state.kind === "signed_in" ? (
        <Link href={paths.signIn()} aria-label={`Signed in as ${cleanUntrusted(state.session.name, 40)}`} className={s.chipLink}>
          <Avatar name={state.session.name} size="sm" tone="good" />
          <span className={s.chipName}><UntrustedText text={state.session.name} max={20} /></span>
        </Link>
      ) : state.kind === "signed_out" || state.kind === "unreachable" ? (
        <Link href={paths.signIn(here)} className={s.chipLink}>Staff sign-in</Link>
      ) : null}
    </span>
  );
}
```

`web/src/staff/staff.module.css` (chip and the two pages; colours from tokens only):

```css
.chip {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  min-inline-size: 7.5rem;
  min-block-size: 2.75rem;
  font-size: var(--step-small);
}
.chipLink {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  min-block-size: 2.75rem;
  text-decoration: none;
}
.chipLink:hover { text-decoration: underline; }
@media (max-width: 30rem) {
  .chip { min-inline-size: 2.75rem; }
  .chipName { position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
}
.page {
  display: grid;
  gap: var(--space-5);
  max-inline-size: 34rem;
  margin-inline: auto;
  padding-block: var(--space-9);
}
.page h1 { font-size: var(--step-h1); line-height: 1.05; text-wrap: balance; }
.what { font-size: var(--step-lead); color: var(--muted); text-wrap: pretty; }
.note { color: var(--muted); }
/* Spec §3.6: the invite and every error is a single card; the ticks are product voice, the check is the one good glyph. */
.card { display: grid; gap: var(--space-4); padding: var(--space-6); border: 1px solid var(--line); border-radius: var(--radius-card); background: var(--surface); }
.ticks { display: grid; gap: var(--space-3); padding: 0; list-style: none; }
.ticks li { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: var(--space-2); align-items: start; }
.ticks svg { color: var(--covered); margin-block-start: 0.2em; }
.small { font-size: var(--step-small); color: var(--muted); }
.who { display: flex; align-items: center; gap: var(--space-3); font-size: var(--step-lead); }
.panel { border-top: 1px solid var(--line); padding-top: var(--space-6); display: grid; gap: var(--space-4); }
.field { display: grid; gap: var(--space-2); }
.field input { min-block-size: 2.75rem; padding-inline: var(--space-3); border: 1px solid var(--line-strong); border-radius: var(--radius-chip); background: var(--surface); font: inherit; }
.roles { display: flex; gap: var(--space-4); border: 0; padding: 0; }
.link { font-size: var(--step-small); word-break: break-all; /* Geist, not mono: mono is only inside the disclosures (spec §3.0) */ background: var(--sunken); padding: var(--space-3); border-radius: var(--radius-chip); }
.people { list-style: none; display: grid; gap: var(--space-3); padding: 0; }
.people li { display: flex; align-items: center; gap: var(--space-3); flex-wrap: wrap; }
```

```tsx
// web/src/pages/sign-in-page.tsx
import { paths, safeNext } from "@shared/routes";
import { useState } from "react";
import { useDocumentTitle } from "../lib/use-document-title";
import { navigate, Link } from "../router";
import { passkeysSupported, signIn, type CeremonyOutcome } from "../staff/ceremony";
import s from "../staff/staff.module.css";
import { useStaffSession } from "../staff/use-staff-session";
import { Avatar } from "../ui/avatar";
import { PageFrame } from "../ui/page-frame";
import { PillButton } from "../ui/pill";
import { ErrorBox, Skeleton } from "../ui/states";
import { UntrustedText } from "../ui/untrusted-text";
import { OwnerPanel } from "./owner-panel";

export const PASSKEY_SENTENCE = "A passkey is the same lock you use to open your phone or computer: your face, your fingerprint or your screen lock. There is no password to remember and nothing is sent to you.";
const ROLE_WORD = { owner: "Owner", scheduler: "Scheduler" } as const;
type Phase = "ready" | "waiting" | CeremonyOutcome["kind"];

export function SignInPage({ fetchImpl, ceremony = { signIn, supported: passkeysSupported } }: {
  fetchImpl?: typeof fetch; ceremony?: { signIn: () => Promise<CeremonyOutcome>; supported: () => boolean };
}) {
  useDocumentTitle("Sign in");
  const { state, set, reload } = useStaffSession(fetchImpl);
  const [phase, setPhase] = useState<Phase>("ready");
  const [refusal, setRefusal] = useState<Extract<CeremonyOutcome, { kind: "refused" }> | null>(null);
  const next = typeof window === "undefined" ? null : safeNext(new URLSearchParams(window.location.search).get("next"));

  const start = async () => {
    if (phase === "waiting") return;
    setPhase("waiting");
    const out = await ceremony.signIn();
    setRefusal(out.kind === "refused" ? out : null);
    if (out.kind === "signed_in") {
      set({ kind: "signed_in", session: out.session });
      if (next) navigate(next);
    }
    setPhase(out.kind);
  };
  const signOut = async () => {
    await (fetchImpl ?? fetch)("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}", credentials: "same-origin" }).catch(() => null);
    setPhase("ready");
    reload();
  };

  let body;
  if (state.kind === "checking") {
    body = <><h1>Sign in</h1><Skeleton label="Checking your sign-in" lines={3} /></>;
  } else if (state.kind === "unreachable" || phase === "network") {
    body = <><h1>Sign in</h1><ErrorBox title="Couldn't reach Covered" hint="Try again, and if it keeps failing, ask your agency owner." code="auth_unreachable" onRetry={() => { setPhase("ready"); reload(); }} /></>;
  } else if (state.kind === "signed_in") {
    body = (
      <>
        <h1>You're signed in, <UntrustedText text={state.session.name} max={40} /></h1>
        <p className={s.who}><Avatar name={state.session.name} tone="good" /><span><UntrustedText text={state.session.name} max={40} /><br /><span className={s.note}>{ROLE_WORD[state.session.role]}</span></span></p>
        {next ? <Link href={next}>Go back to where you were</Link> : <Link href={paths.landing()}>Go to the home page</Link>}
        <PillButton type="button" variant="secondary" glyph="arrow" onClick={signOut}>Sign out</PillButton>
        {state.session.role === "owner" ? <OwnerPanel fetchImpl={fetchImpl} /> : null}
      </>
    );
  } else if (state.kind === "off") {
    body = <><h1>Sign-in is off on this server</h1><p className={s.what}>This copy of Covered runs without staff accounts. Nothing here needs a sign-in.</p></>;
  } else if (!ceremony.supported() || phase === "unsupported") {
    body = (
      <>
        <h1>This browser can't use passkeys</h1>
        <p className={s.what}>Open this page in a current Chrome, Safari, Edge or Firefox, or on your phone. {PASSKEY_SENTENCE}</p>
      </>
    );
  } else {
    const waiting = phase === "waiting";
    body = (
      <>
        <h1>Sign in</h1>
        <p className={s.what}>{PASSKEY_SENTENCE}</p>
        <PillButton type="button" glyph="arrow" onClick={start} aria-disabled={waiting ? "true" : undefined}>
          {waiting ? "Waiting for your passkey…" : "Sign in with your passkey"}
        </PillButton>
        <p role="status" aria-live="polite" className={s.note}>
          {phase === "cancelled" ? "Sign-in was cancelled. Nothing changed."
            : phase === "refused" && refusal?.error === "passkey_unknown" ? "Covered doesn't know this passkey; ask your agency owner for a new invite."
            : phase === "refused" ? (refusal?.message ?? "")
            : ""}
        </p>
        <p className={s.note}>New here? Ask your agency owner for an invite.</p>
      </>
    );
  }
  return <PageFrame><div className={s.page}>{body}</div></PageFrame>;
}
```

```tsx
// web/src/pages/invite-page.tsx
import type { InviteInfo } from "@shared/auth-api";
import { paths } from "@shared/routes";
import { useEffect, useState } from "react";
import { clockTime } from "../lib/format";
import { useDocumentTitle } from "../lib/use-document-title";
import { Link } from "../router";
import { enroll, passkeysSupported, type CeremonyOutcome } from "../staff/ceremony";
import s from "../staff/staff.module.css";
import { PageFrame } from "../ui/page-frame";
import { PillButton } from "../ui/pill";
import { ErrorBox, Skeleton } from "../ui/states";
import { Glyph } from "../ui/glyph";
import { UntrustedText } from "../ui/untrusted-text";

type Load = { kind: "loading" } | { kind: "open"; invite: InviteInfo } | { kind: "dead"; title: string } | { kind: "network" };
const DEAD: Record<string, string> = {
  invite_expired: "This invite link has expired",
  invite_used: "This invite link has already been used",
  invite_unknown: "This invite link isn't one Covered made",
};

export function InvitePage({ token, fetchImpl = (...a) => fetch(...a), ceremony = { enroll, supported: passkeysSupported } }: {
  token: string; fetchImpl?: typeof fetch; ceremony?: { enroll: (t: string) => Promise<CeremonyOutcome>; supported: () => boolean };
}) {
  useDocumentTitle("Your invite");
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [outcome, setOutcome] = useState<CeremonyOutcome | "waiting" | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let gone = false;
    fetchImpl(`/api/auth/invite/${encodeURIComponent(token)}`, { credentials: "same-origin" })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as (InviteInfo & { error?: string }) | null;
        if (gone) return;
        if (res.ok && body && typeof body.name === "string") return setLoad({ kind: "open", invite: body });
        if (body?.error && DEAD[body.error]) return setLoad({ kind: "dead", title: DEAD[body.error]! });
        setLoad({ kind: "network" });
      })
      .catch(() => { if (!gone) setLoad({ kind: "network" }); });
    return () => { gone = true; };
  }, [token, fetchImpl, attempt]);

  const create = async () => {
    if (outcome === "waiting") return;
    setOutcome("waiting");
    setOutcome(await ceremony.enroll(token));
  };

  let body;
  if (outcome && outcome !== "waiting" && outcome.kind === "refused" && DEAD[outcome.error]) {
    body = <Dead title={DEAD[outcome.error]!} />;
  } else if (outcome && outcome !== "waiting" && outcome.kind === "signed_in") {
    body = (
      <>
        <h1>You're signed in, <UntrustedText text={outcome.session.name} max={40} /></h1>
        <p className={s.what}>Your passkey is saved on this device. Next time, open Covered and choose “Sign in with your passkey”.</p>
        <Link href={paths.landing()}>Go to the home page</Link>
      </>
    );
  } else if (load.kind === "loading") {
    body = <><h1>Your invite</h1><Skeleton label="Checking this invite" lines={3} /></>;
  } else if (load.kind === "network" || (outcome !== null && outcome !== "waiting" && outcome.kind === "network")) {
    body = <><h1>Your invite</h1><ErrorBox title="Couldn't reach Covered" hint="The link still works: try again, and if it keeps failing, ask your agency owner." code="invite_unreachable" onRetry={() => { setOutcome(null); setLoad({ kind: "loading" }); setAttempt((n) => n + 1); }} /></>;
  } else if (load.kind === "dead") {
    body = <Dead title={load.title} />;
  } else if (!ceremony.supported() || (outcome !== null && outcome !== "waiting" && outcome.kind === "unsupported")) {
    body = <><h1>This browser can't use passkeys</h1><p className={s.what}>Open this same link in a current Chrome, Safari, Edge or Firefox, or on your phone. It works until {clockTime(load.invite.expiresAt, Intl.DateTimeFormat().resolvedOptions().timeZone)}.</p></>;
  } else {
    const waiting = outcome === "waiting";
    const said = outcome && outcome !== "waiting" ? outcome : null;
    // Spec §3.6: a single card. Who invited you, three short ticks, one button, "Works once, expires …" in small print.
    body = (
      <div className={s.card} data-card="">
        <p className={s.note}>{load.invite.invitedBy ? <><UntrustedText text={load.invite.invitedBy} max={40} />{" invited you to Covered"}</> : "Your agency invited you to Covered"}</p>
        <h1>{load.invite.recovery ? "A new passkey for " : "Welcome, "}<UntrustedText text={load.invite.name} max={40} /></h1>
        <ul className={s.ticks} aria-label="Before you start">
          {inviteTicks(load.invite.role).map((t) => <li key={t}><Glyph name="check" size={18} />{t}</li>)}
        </ul>
        <PillButton type="button" glyph="arrow" onClick={create} aria-disabled={waiting ? "true" : undefined}>
          {waiting ? "Waiting for your passkey…" : "Create your passkey"}
        </PillButton>
        <p role="status" aria-live="polite" className={s.note}>
          {said?.kind === "cancelled" ? "Cancelled. Nothing was saved; the link still works."
            : said?.kind === "refused" ? said.message
            : said?.kind === "already_registered" ? "This device already has a passkey for Covered." : ""}
        </p>
        {said?.kind === "already_registered" ? <Link href={paths.signIn()}>Sign in with your passkey</Link> : null}
        <p className={s.small}>{`Works once, expires ${clockTime(load.invite.expiresAt, Intl.DateTimeFormat().resolvedOptions().timeZone)}`}</p>
      </div>
    );
  }
  return <PageFrame><div className={s.page}>{body}</div></PageFrame>;
}

/** The three ticks (spec §3.6): what a passkey is, that nothing comes to your phone, what you will be able to do. */
export function inviteTicks(role: "owner" | "scheduler"): [string, string, string] {
  return [
    "A passkey is the lock you already use: your face, fingerprint or screen lock.",
    "Nothing is sent to your phone or email, and there is no password.",
    role === "owner" ? "You'll watch call-outs get covered, confirm bookings and invite your staff." : "You'll watch call-outs get covered and confirm bookings.",
  ];
}

/** Every error card (spec §3.6): one sentence, one action, whom to ask. */
function Dead({ title }: { title: string }) {
  return (
    <div className={s.card} data-card="">
      <h1>{title}</h1>
      <p className={s.what}>Ask your agency owner for a new invite.</p>
      <Link href={paths.signIn()}>I already have a passkey: sign in</Link>
    </div>
  );
}
```

```tsx
// web/src/pages/owner-panel.tsx
import type { CreatedInvite, StaffListResponse } from "@shared/auth-api";
import { useEffect, useId, useState, type FormEvent } from "react";
import s from "../staff/staff.module.css";
import { Avatar } from "../ui/avatar";
import { PillButton } from "../ui/pill";
import { UntrustedText } from "../ui/untrusted-text";

// Every name here was typed by a person: it reaches the screen only through UntrustedText.
type Made = { for: string; invite: CreatedInvite } | { error: string } | null;

/** Owners make invite links (ruling B8) and new sign-in links for someone who lost their device (spec §3.6 recovery). */
export function OwnerPanel({ fetchImpl = (...a) => fetch(...a) }: { fetchImpl?: typeof fetch }) {
  const nameId = useId();
  const [staff, setStaff] = useState<StaffListResponse["staff"] | null>(null);
  const [made, setMade] = useState<Made>(null);
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    fetchImpl("/api/auth/staff", { credentials: "same-origin" }).then((r) => r.json()).then((b: StaffListResponse) => setStaff(b.staff)).catch(() => setStaff([]));
  }, [fetchImpl, refresh]);

  const make = async (body: { name: string; role: string } | { staffId: string }, label: string) => {
    setCopied(null);
    try {
      const res = await fetchImpl("/api/auth/invites", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });
      const json = await res.json();
      setMade(res.ok ? { for: label, invite: json as CreatedInvite } : { error: (json as { message?: string }).message ?? "Covered couldn't make the link." });
      setRefresh((n) => n + 1);
    } catch {
      setMade({ error: "Couldn't reach Covered. Try again." });
    }
  };
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const name = String(f.get("name") ?? "").trim();
    if (name) void make({ name, role: String(f.get("role") ?? "scheduler") }, name);
  };
  const copy = async (url: string) => {
    try { await navigator.clipboard.writeText(url); setCopied("yes"); } catch { setCopied("no"); }
  };

  return (
    <section className={s.panel} aria-labelledby={`${nameId}-h`}>
      <h2 id={`${nameId}-h`}>Invite someone</h2>
      <form onSubmit={onSubmit} className={s.field}>
        <label htmlFor={nameId}>First name</label>
        <input id={nameId} name="name" required maxLength={60} autoComplete="off" />
        <fieldset className={s.roles}>
          <legend>They can</legend>
          <label><input type="radio" name="role" value="scheduler" defaultChecked /> Watch and confirm shifts</label>
          <label><input type="radio" name="role" value="owner" /> Also invite people</label>
        </fieldset>
        <PillButton type="submit" glyph="arrow">Make an invite link</PillButton>
      </form>
      <div role="status" aria-live="polite">
        {made && "invite" in made ? (
          <>
            <p>A link for <UntrustedText text={made.for} max={40} />. It works once, for 24 hours. Send it to <UntrustedText text={made.for} max={40} /> yourself.</p>
            <p className={s.link}>{made.invite.url}</p>
            <PillButton type="button" variant="secondary" glyph="arrow" onClick={() => copy(made.invite.url)}>Copy link</PillButton>
            {copied === "yes" ? <p className={s.note}>Copied.</p> : copied === "no" ? <p className={s.note}>Select the link above and copy it.</p> : null}
          </>
        ) : made ? <p>{made.error}</p> : null}
      </div>
      <h2>People who can sign in</h2>
      {staff === null ? <p className={s.note}>Loading…</p> : (
        <ul className={s.people}>
          {staff.map((p) => (
            <li key={p.id}>
              <Avatar name={p.name} size="sm" />
              <UntrustedText text={p.name} max={40} />
              <span className={s.note}>{p.role === "owner" ? "Owner" : "Scheduler"} · {p.passkeys === 1 ? "1 passkey" : `${p.passkeys} passkeys`}</span>
              <PillButton type="button" variant="secondary" glyph="arrow" onClick={() => make({ staffId: p.id }, p.name)}>New sign-in link for <UntrustedText text={p.name} max={40} /></PillButton>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
```

`web/src/ui/site-header.tsx`: add the prop `account?: ReactNode` and render it after `</nav>`: `{account ? <div className={s.account}>{account}</div> : null}`; add `.account { display: flex; }` to `site-header.module.css`. `web/src/ui/page-frame.tsx`: add `account?: ReactNode` to the props and pass `<SiteHeader tone={tone} account={account} />`.

`web/src/pages/board-page.tsx`, `replay-page.tsx`, `status-page.tsx`: every `<PageFrame …>` they render gains `account={<StaffChip />}` (import from `../staff/staff-chip`). The landing passes nothing (ruling B6).

`web/src/ui/site-footer.tsx`: in the "Proof" column add `<li><Link href={paths.signIn()}>Staff sign-in</Link></li>`; the facts line becomes `Built on Twilio ConversationRelay · No trackers · One cookie, only when staff sign in` (ruling B7). In `web/src/landing/sections.tsx` section 06, the line `No trackers, no cookies. Fonts are …` becomes `No trackers. One cookie, only when staff sign in. Fonts are served from this site under the SIL Open Font License.`

`web/src/app.tsx`: add

```tsx
const SignInPage = lazy(() => import("./pages/sign-in-page").then((m) => ({ default: m.SignInPage })));
const InvitePage = lazy(() => import("./pages/invite-page").then((m) => ({ default: m.InvitePage })));
```

and two cases before the `default` in `RoutePage` (the `never` check then passes again):

```tsx
    case "signIn":
      return (
        <RouteBoundary key="signIn">
          <Suspense fallback={<PageFallback title="Sign in" label="Loading sign-in" />}>
            <SignInPage />
          </Suspense>
        </RouteBoundary>
      );
    case "invite":
      return (
        <RouteBoundary key={`invite:${route.token}`}>
          <Suspense fallback={<PageFallback title="Your invite" label="Loading your invite" />}>
            <InvitePage token={route.token} />
          </Suspense>
        </RouteBoundary>
      );
```

`web/scripts/prerender.ts`: `BOARD_ONLY_COPY` gains `"Sign in with your passkey"` and `"Make an invite link"` (the sign-in chunk must stay out of the landing entry).

- [ ] **Step 10: Run the web tests**

Run: `npx vitest run --project web && npm run typecheck`
Expected: PASS. If `web/test/header-wrap.test.ts` reports the header wrapping at 320 px, it is the chip: confirm `.chipName` is visually hidden under 30rem (Step 9 CSS) rather than loosening the test.

- [ ] **Step 11: Write the passkey e2e (real WebAuthn in Chromium)**

```ts
// web/e2e/passkey.spec.ts
import { expect, test, type CDPSession, type Page } from "@playwright/test";
import { E2E_INVITES } from "../../scripts/e2e-invites";

// WebAuthn refuses an IP as relying party (ruling B12): these tests use http://localhost, mapped to the e2e server.
const port = Number(process.env.E2E_PORT ?? 4173);
test.use({ baseURL: `http://localhost:${port}`, launchOptions: { args: ["--host-resolver-rules=MAP localhost 127.0.0.1"] } });
test.describe.configure({ mode: "serial" });

async function authenticator(page: Page): Promise<{ cdp: CDPSession; id: string }> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  return { cdp, id: authenticatorId };
}

test("an invite makes a passkey, the chip shows the name, sign-out and sign-in work", async ({ page }) => {
  const { cdp, id } = await authenticator(page);
  await page.goto(`/invite/${E2E_INVITES.open}`);
  await expect(page.getByRole("heading", { level: 1, name: "Welcome, Dana" })).toBeVisible();
  await page.getByRole("button", { name: "Create your passkey" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "You're signed in, Dana" })).toBeVisible();
  const cookie = (await page.context().cookies()).find((c) => c.name === "__Host-covered_staff");
  expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "Strict", path: "/" });

  await page.goto("/status");
  await expect(page.getByRole("link", { name: "Signed in as Dana" })).toBeVisible();

  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in with your passkey" })).toBeVisible();

  await cdp.send("WebAuthn.setUserVerified", { authenticatorId: id, isUserVerified: false });
  await page.getByRole("button", { name: "Sign in with your passkey" }).click();
  await expect(page.getByText("Sign-in was cancelled. Nothing changed.")).toBeVisible();

  await cdp.send("WebAuthn.setUserVerified", { authenticatorId: id, isUserVerified: true });
  await page.getByRole("button", { name: "Sign in with your passkey" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "You're signed in, Dana" })).toBeVisible();
});

test("the used invite cannot make a second passkey", async ({ page }) => {
  await authenticator(page);
  await page.goto(`/invite/${E2E_INVITES.open}`);
  await expect(page.getByRole("heading", { level: 1, name: "This invite link has already been used" })).toBeVisible();
});

for (const [which, title] of [["expired", "This invite link has expired"], ["used", "This invite link has already been used"]] as const) {
  test(`a ${which} invite has its own page`, async ({ page }) => {
    await page.goto(`/invite/${E2E_INVITES[which]}`);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  });
}

test("a browser without passkeys is told so, with no dead button", async ({ page }) => {
  await page.addInitScript(() => { delete (window as { PublicKeyCredential?: unknown }).PublicKeyCredential; });
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { level: 1, name: "This browser can't use passkeys" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in with your passkey" })).toHaveCount(0);
});
```

In `web/e2e/pages.ts` add `{ name: "sign-in", path: "/sign-in" }` and `{ name: "invite-expired", path: \`/invite/${E2E_INVITES.expired}\`, heading: "This invite link has expired" }` (import `E2E_INVITES` from `../../scripts/e2e-invites`), so axe, zoom and the screenshot matrix read both screens.

- [ ] **Step 12: Run the build and the e2e**

Run: `npm run build && npm run web:size && npm run e2e -- passkey.spec.ts axe.spec.ts`
Expected: PASS; `web:size` stays under 105 / 125 / 160 kB (the browser library is in the sign-in chunk only).

- [ ] **Step 13: Commit**

```bash
git add package.json package-lock.json src/shared/routes.ts test/shared/routes.test.ts test/web/static.test.ts web/src/staff web/src/ui/avatar.tsx web/src/ui/avatar.module.css web/src/pages/sign-in-page.tsx web/src/pages/invite-page.tsx web/src/pages/owner-panel.tsx web/src/app.tsx web/src/ui/page-frame.tsx web/src/ui/site-header.tsx web/src/ui/site-header.module.css web/src/ui/site-footer.tsx web/src/pages/board-page.tsx web/src/pages/replay-page.tsx web/src/pages/status-page.tsx web/src/landing/sections.tsx web/scripts/prerender.ts web/test web/e2e/passkey.spec.ts web/e2e/pages.ts
git commit -m "feat(web): passkey sign-in and invite screens, header chip (@simplewebauthn/browser 14.2.0)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Real or simulated from the data; signed-out Board, replay and approval

Spec §3.7 and the web side of §2.7. Ruling B4 removes `BOARD_SOURCE`.

**Files:**
- Modify: `web/src/board/stream.ts` (`StreamView.source`, `StreamStatus` gains `"signed_out"`), `web/src/board/use-campaign-stream.ts` (401 → `signed_out`)
- Modify: `web/src/board/board-view.tsx` (drop `BOARD_SOURCE`, take `source` prop), `web/src/pages/board-page.tsx` (signed-out state, pass source)
- Modify: `web/src/replay/run-source.ts` (summary fetch for `source`, 401 → `signed_out`), `web/src/pages/replay-page.tsx`
- Modify: `web/src/approval/use-approval.ts`, `web/src/approval/approval-card.tsx` (401; no booking id in words)
- Create: `web/src/ui/source-label.tsx`, `web/src/board/signed-out.tsx` (the §3.5 gallery signed-out frame, used by the Board and the replay)
- Test: `web/test/stream.test.ts`, `web/test/board-page.test.tsx`, `web/test/replay-page.test.tsx`, `web/test/approval.test.tsx`; Modify: `web/e2e/hold.spec.ts` (`BOOKED` pattern)

**Interfaces:**
- Consumes: `StreamSnapshot.source`, `CampaignSummary.source` (engine, `"sim" | "live"`); `paths.signIn` (Task 6).
- Produces:
  - `type RunSource = "sim" | "live"`; `SOURCE_LABEL: Record<RunSource, string> = { sim: "Simulated run", live: "Real calls" }` and `SourceLabel({ source })` in `web/src/ui/source-label.tsx`.
  - `StreamView.source: RunSource | null` (null until the first snapshot).
  - `SignedOutBoard({ what, next }: { what: "Board" | "replay"; next: string })` in `web/src/board/signed-out.tsx`.
  - `StreamStatus = "connecting" | "live" | "reconnecting" | "missing" | "error" | "signed_out"`.
  - `LoadResult` gains `{ kind: "signed_out" }`; `ReplayRun.source` stays `"sim" | "live" | "log"` but a logged run's label is taken from the summary's source.
  - `BoardView` props gain `source: RunSource`.

- [ ] **Step 1: Write the failing tests**

In `web/test/stream.test.ts`:

```ts
describe("source comes from the snapshot (spec §3.7, ruling B4)", () => {
  const snap = (source: unknown) => JSON.stringify({ board: initialBoardState(), serverNow: "2026-12-10T10:00:00.000Z", canApprove: false, source });
  it("reads sim and live, and refuses a snapshot without a known source", () => {
    expect(parseStreamMessage("snapshot", snap("live"))).toMatchObject({ kind: "snapshot", snapshot: { source: "live" } });
    expect(parseStreamMessage("snapshot", snap("sim"))).toMatchObject({ snapshot: { source: "sim" } });
    expect(parseStreamMessage("snapshot", snap("real"))).toBeNull();
    expect(parseStreamMessage("snapshot", snap(undefined))).toBeNull();
  });
  it("puts it on the view", () => {
    const msg = parseStreamMessage("snapshot", snap("live"))!;
    expect(applyStreamMessage(INITIAL_VIEW, msg, Date.parse("2026-12-10T10:00:00.000Z")).source).toBe("live");
    expect(INITIAL_VIEW.source).toBeNull();
  });
});
```

In `web/test/board-page.test.tsx` (using the existing fake EventSource in `web/test/fake-event-source.ts`, whose `fetch` stub decides what `/api/campaigns/:id` answers when the stream closes):

```tsx
it("a stream refused for sign-in shows a sign-in page, not an error (Review Focus 5)", async () => {
  const deps = fakeStreamDeps({ closeWith: 401 }); // the helper answers the follow-up GET /api/campaigns/:id with this status
  render(<BoardPage campaignId="cmp_1" deps={deps} />);
  expect(await screen.findByRole("heading", { level: 1, name: "Sign in to see this Board" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Sign in with your passkey" }).getAttribute("href")).toBe("/sign-in?next=%2Fboard%2Fcmp_1");
});

it("signed out, the Board is a faint empty frame behind one card: one sentence, one action, whom to ask (spec §3.5 gallery, §3.6)", async () => {
  const { container } = render(<BoardPage campaignId="cmp_1" deps={fakeStreamDeps({ closeWith: 401 })} />);
  await screen.findByRole("heading", { level: 1, name: "Sign in to see this Board" });
  const ghost = container.querySelector("[data-ghost]")!;
  expect(ghost.getAttribute("aria-hidden")).toBe("true");
  expect(ghost.textContent).toBe(""); // shapes only: no names, no calls, nothing to read
  expect(ghost.querySelectorAll("[data-ghost-row]")).toHaveLength(3);
  const card = screen.getByRole("heading", { level: 1 }).closest("[data-card]")!;
  expect(card.querySelectorAll("a, button")).toHaveLength(1);
  expect(card.textContent).toContain("ask your agency owner for an invite");
  const css = readFileSync(new URL("../src/board/board.module.css", import.meta.url), "utf8");
  expect(css).toMatch(/\.ghost\s*\{[^}]*opacity:\s*0?\.\d+/);
});

it("labels the Board from the snapshot: Real calls", async () => {
  const deps = fakeStreamDeps({ snapshot: { ...filledSnapshot, source: "live" } });
  render(<BoardPage campaignId="cmp_1" deps={deps} />);
  expect(await screen.findByText("Real calls")).toBeTruthy();
  expect(screen.queryByText("Simulated run")).toBeNull();
});
```

(If `fake-event-source.ts` has no `closeWith` option, add one: when set, the fake source goes to `readyState = 2` and fires `error`, and the fake `fetch` answers `new Response("{}", { status: closeWith })`. `filledSnapshot` is the snapshot the file already builds from `demoRun`; give it `source: "sim"` where it is built.)

In `web/test/replay-page.test.tsx`:

```tsx
it("a logged run takes its label from the campaign summary", async () => {
  const fetchImpl = routeFetch({ "/api/campaigns/cmp_1/events": eventsBody, "/api/campaigns/cmp_1": { ...summary, source: "live" } });
  expect(await loadReplayRun("cmp_1", fetchImpl)).toMatchObject({ kind: "ready", run: { source: "live", label: "Real calls" } });
});
it("401 on the events is signed_out", async () => {
  const fetchImpl = vi.fn(async () => new Response("{}", { status: 401 })) as unknown as typeof fetch;
  expect(await loadReplayRun("cmp_1", fetchImpl)).toEqual({ kind: "signed_out" });
});
```

(`routeFetch` is a three-line helper in the test: `vi.fn(async (url: string) => new Response(JSON.stringify(map[url]), { status: map[url] ? 200 : 404 }))`; `eventsBody` and `summary` are built from `demoRun` the way the file already builds its fixtures.)

In `web/test/approval.test.tsx`:

```tsx
it("401: says sign in, says nothing was booked, and links back here (Review Focus 5)", async () => {
  const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: "sign_in_required", message: "x" }), { status: 401 })) as unknown as typeof fetch;
  renderHeld({ fetchImpl }); // the file's existing helper that renders ApprovalCard for a held board
  await holdToConfirm(); // existing helper: Enter on the hold control
  expect(await screen.findByText("Sign in to confirm. Nothing was booked.")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toMatch(/^\/sign-in\?next=/);
  expect(screen.getByRole("button", { name: /^Hold to confirm / })).toBeTruthy(); // the card stays
});

it("a booking is told in words, with no booking id", async () => {
  // existing 'won' test: change its expected status text to the new sentence
  expect(await screen.findByText(/^Booked Minh at \d{1,2}:\d\d:\d\d\s[ap]\.m\.$/)).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/bk_/);
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run --project web web/test/stream.test.ts web/test/board-page.test.tsx web/test/replay-page.test.tsx web/test/approval.test.tsx`
Expected: FAIL (no `source` on the view; no `signed_out`; 401 is "server error"; the status text still names `bk_…`).

- [ ] **Step 3: Implement**

`web/src/ui/source-label.tsx`:

```tsx
export type RunSource = "sim" | "live";
export const SOURCE_LABEL: Record<RunSource, string> = { sim: "Simulated run", live: "Real calls" };

/** Says what the data is (spec §3.7). Always visible beside the run it describes. */
export function SourceLabel({ source, className }: { source: RunSource; className?: string }) {
  return <span className={className} data-source={source}>{SOURCE_LABEL[source]}</span>;
}
```

`web/src/board/stream.ts`: `StreamStatus` gains `| "signed_out"`; `StreamView` gains `source: RunSource | null;`; `INITIAL_VIEW` gets `source: null`; in `parseStreamMessage` the snapshot condition gains `&& (value.source === "sim" || value.source === "live")`; `applyStreamMessage`'s snapshot branch sets `source: msg.snapshot.source`.

`web/src/board/use-campaign-stream.ts`: where the closed stream asks `/api/campaigns/:id`, map `401` to `signed_out` (before the existing `404 → missing`, everything else `error`):

```ts
        const status = res.status === 401 ? "signed_out" : res.status === 404 ? "missing" : "error";
```

`web/src/pages/board-page.tsx`: `connectionLabel` gains `case "signed_out":` in the `"Closed"` group (the `never` check requires it). Before the existing `missing` branch add:

```tsx
  if (stream.status === "signed_out") {
    return <PageFrame account={<StaffChip />}><SignedOutBoard what="Board" next={paths.board(campaignId)} /></PageFrame>;
  }
```

`web/src/board/signed-out.tsx` (spec §3.5 gallery: a signed-out Board shows the Board's shape, faint, behind one card; §3.6: one sentence, one action, whom to ask):

```tsx
import { paths } from "@shared/routes";
import { PillLink } from "../ui/pill";
import { EmptyState } from "../ui/states";
import s from "./board.module.css";

/** The Board's outline with nothing in it: no names, no calls, no numbers, so it leaks nothing and reads as "a Board is here". */
function Ghost() {
  return (
    <div className={s.ghost} data-ghost="" aria-hidden="true">
      <div className={s.ghostShift} />
      {[0, 1, 2].map((i) => <div key={i} className={s.ghostRow} data-ghost-row="" />)}
    </div>
  );
}

export function SignedOutBoard({ what, next }: { what: "Board" | "replay"; next: string }) {
  return (
    <div className={s.signedOut}>
      <Ghost />
      <div className={s.signedOutCard} data-card="">
        <EmptyState title={`Sign in to see this ${what}`} level={1}
          action={<PillLink href={paths.signIn(next)} glyph="arrow">Sign in with your passkey</PillLink>}>
          Only this agency's staff can open it; ask your agency owner for an invite.
        </EmptyState>
      </div>
    </div>
  );
}
```

(`EmptyState` is 2a's, in `web/src/ui/states.tsx`; `PillLink` is in `web/src/ui/pill.tsx`. The test file adds `import { readFileSync } from "node:fs";`.) In `web/src/board/board.module.css` add:

```css
/* Signed out (spec §3.5 gallery): the Board's shape, faint, behind one card. Surface and line only, no text. */
.signedOut { display: grid; max-width: var(--frame); margin-inline: auto; padding: var(--space-6) var(--space-4); }
.signedOut > * { grid-area: 1 / 1; }
.ghost { display: grid; gap: var(--space-4); opacity: 0.45; pointer-events: none; }
.ghostShift { block-size: 9rem; border: 1px solid var(--line); border-radius: var(--radius-card); background: var(--surface); }
.ghostRow { block-size: 4.5rem; border: 1px solid var(--line); border-radius: var(--radius-card); background: var(--sunken); }
.signedOutCard { align-self: center; justify-self: center; max-inline-size: 30rem; padding: var(--space-6); border: 1px solid var(--line-strong); border-radius: var(--radius-card); background: var(--surface); }
```

Pass `source={stream.source ?? "sim"}` to `BoardView` (the Board only renders after a snapshot, so the fallback is never shown; it exists for the type). In `web/src/board/board-view.tsx` delete `BoardSource`, `BOARD_SOURCE` and `SOURCE_TAG`, add the prop `source: RunSource`, and render `<SourceLabel source={source} className={s.sourceTag} />` where the tag was. Every `LaneCard` that took `source={source}` keeps it (now the prop).

`web/src/replay/run-source.ts`: fetch `/events` and `/api/campaigns/:id` in parallel; a `401` from either is `{ kind: "signed_out" }`; the summary's `source` (`"sim" | "live"`, anything else is `{ kind: "error", cause: "unusable" }`) becomes `run.source` and `run.label = SOURCE_LABEL[source]`. The bundled demo run keeps `source` and `label` from its file. `web/src/pages/replay-page.tsx` renders `<SignedOutBoard what="replay" next={paths.replay(campaignId)} />` for `signed_out` (the same faint frame and card, headed "Sign in to see this replay").

`web/src/approval/use-approval.ts`: add to `HTTP`:

```ts
  401: { message: "Sign in to confirm. Nothing was booked.", final: true, signIn: true },
```

(type the map as `Record<number, { message: string; final: boolean; signIn?: boolean }>`), carry `signIn` into the failed `State` (`failed(message, final, null, signIn)`), and expose it from the hook. `403`'s message becomes "Confirmations must come from this site. Nothing was booked." In `approval-card.tsx`, when the failed state has `signIn`, render `<Link href={paths.signIn(window.location.pathname)}>Sign in</Link>` after the message; the hold control stays rendered. The won status sentence becomes `Booked ${name} at ${clock}` (and, while notifying, `Booked ${name} at ${clock}. Calling ${name} to confirm…`), with the booking id moved to the Board's Technical details (Task 10).

`web/e2e/hold.spec.ts`: `BOOKED` becomes

```ts
const BOOKED = /^Booked \w+ at \d{1,2}:\d\d:\d\d\s[ap]\.m\.(?: Calling \w+ to confirm…)?$/;
```

- [ ] **Step 4: Run the tests**

Run: `npx vitest run --project web && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/ui/source-label.tsx web/src/board/signed-out.tsx web/src/board/board.module.css web/src/board/stream.ts web/src/board/use-campaign-stream.ts web/src/board/board-view.tsx web/src/pages/board-page.tsx web/src/replay/run-source.ts web/src/pages/replay-page.tsx web/src/approval web/test web/e2e/hold.spec.ts
git commit -m "feat(web): source labels from the data; signed-out Board, replay and approval

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---


### Task 8: The hero: the Board itself, playing the recorded run, in a product frame

Spec §3.3 and rulings 9 and 15 (revision 2026-12-11): the street and the night sky are removed. On the light canvas, under the hero's copy, a rounded product frame on a peach band shows **the Board itself** (the shift card and one row per person called) playing the recorded run, with Lan's call-in as a floating card over the frame's corner. When the shift is covered the band warms once, over 720 ms; that warming replaces the night-to-dawn sky. The frame is a pure function of the recorded run's board at the playhead, so it never shows anything the run did not do (2a W10, P14). This task changes the hero's layout and its frame; Task 9 changes the hero's words (lead, buttons, honest line).

The frame does not import the Board's components (Task 10): Board words stay out of the landing entry chunk (Global Constraints). It draws the same things from the same vocabulary (Task 1) with its own small stylesheet. The pure model and the component have different base names (`hero-frame.ts`, `product-frame.tsx`) so that `./hero-frame` never resolves to the wrong file.

**Files:**
- Create: `web/src/landing/hero-frame.ts` (pure), `web/src/landing/product-frame.tsx`, `web/src/landing/product-frame.module.css`
- Create: `web/src/ui/crossfade-word.tsx`, `web/src/ui/crossfade-word.module.css`
- Modify: `web/src/landing/hero.tsx` (whole file: light canvas, accent second line, the frame in the stage), `web/src/landing/hero.module.css` (whole file)
- Modify: `web/src/pages/landing-page.tsx` (`<PageFrame>` without `tone="night"`)
- Modify: `web/src/status/live-line.module.css` (`.line` colour `--muted`), `web/src/replay/scrubber.module.css` (`.marks` loses mono)
- Delete: `web/src/landing/street.ts`, `web/src/landing/street-scene.tsx`, `web/src/landing/street.module.css`, `web/test/street.test.ts`
- Modify: `web/src/styles/tokens.css` (delete the "Illustration only" comment and all 17 `--art-*` tokens), `web/test/tokens.test.ts` (remove the Task 3 `street` filter)
- Test: `web/test/hero-frame.test.ts`, `web/test/crossfade-word.test.tsx`; Modify: `web/test/hero.test.tsx`, `web/test/landing-ssr.test.tsx`, `web/test/prerender.test.tsx`, `web/test/zoom-css.test.ts`

**Interfaces:**
- Consumes: `personLook`, `personState`, `PersonState`, `humanDuration`, `followupLine`, `plainReason` (Task 1); `DURATION.ring`, `DURATION.settle`, `DURATION.story`, `EASING.spring`, `--sunrise-wash`, `--sunrise-wash-deep`, `.eyebrow`, `.accent`, `.run-label` (Task 3); `Avatar` (Task 6); `SourceLabel`, `RunSource` (Task 7); `CAMPAIGN_STATUS`, `REASON_WORD`, `StateLook`, `Tone` (`web/src/ui/state-words.ts`); `replayFrame`, `replayTimeline`, `isSnapping`, `usePlayback`, `Scrubber` (2a).
- Produces:
  - `interface FrameCast { caller: string; client: string; people: { attemptId: string; firstName: string; reason: string | null }[] }`; `frameCast(final: BoardState): FrameCast` (the first wave, at most three, by rank).
  - `interface FramePerson { key: string; name: string; reason: string | null; state: PersonState; word: string; glyph: GlyphName; tone: Tone }`.
  - `interface HeroFrame { warm: boolean; shift: { title: string; who: string | null; status: StateLook } | null; caller: { name: string; line: string; hears: string | null } | null; people: FramePerson[]; stamp: { title: string; next: string | null } | null }`; `heroFrame(b: BoardState, cast: FrameCast): HeroFrame`; `frameLabel(f: HeroFrame, clock: string): string`.
  - `NOT_CALLED: StateLook` ("Not called yet").
  - `ProductFrame({ frame, playing, warmMotion, source })` with `warmMotion: "slow" | "quick"`; its root is `div[data-frame][data-warm="on"|"off"][data-warm-motion][data-playing]`.
  - `CrossfadeWord({ word, glyph, tone, className })`: the 240 ms status-pill crossfade, reused by the Board (Task 10).
  - `interface PhaseTab { key: "callin" | "calling" | "covered"; label: "Call-in" | "Calling" | "Covered"; at: string; ms: number }`; `phaseTabs(events: readonly CampaignEvent[], startMs: number): PhaseTab[]`; `currentPhase(tabs: readonly PhaseTab[], positionMs: number): PhaseTab["key"] | null` (spec §3.5 gallery: the hero's phase tabs, times computed, doubling as the scrubber).

- [ ] **Step 1: Write the failing frame tests**

```ts
// web/test/hero-frame.test.ts
import { foldEvents } from "@shared/board-reducer";
import { describe, expect, it } from "vitest";
import { currentPhase, frameCast, frameLabel, heroFrame, phaseTabs } from "../src/landing/hero-frame";
import { replayTimeline } from "../src/replay/timeline";
import { demoRun } from "../src/runs/demo-run";

const NB = " "; // clockTime puts a no-break space before a.m. / p.m.
const events = demoRun.events;
const final = foldEvents(events);
const cast = frameCast(final);
const upTo = (i: number) => foldEvents(events.slice(0, i));
const fillIdx = events.findIndex((e) => e.type === "shift.filled");
// The prerendered first frame is the board at the run's first instant: boardAt folds the id-ordered prefix up to the
// first event later than t (engine C10, 30dfb37), so it is inclusive, and the demo run creates the campaign, ranks,
// and dials and rings all three at that same instant (ids 1–9 at 10:02:00.000Z).
const first = foldEvents(events.filter((e) => e.at === events[0]!.at));

describe("frameCast", () => {
  it("is the three people rung together first, by rank, with one plain reason each", () => {
    expect(cast.caller).toBe("Lan");
    expect(cast.people.map((p) => p.firstName)).toEqual(["Minh", "Grace", "Rosa"]);
    expect(cast.people.map((p) => p.reason)).toEqual(["worked with Mrs. Alvarez 6×", "5 min away", "12 min away"]);
  });
});

describe("heroFrame follows the run, never ahead of it", () => {
  it("first frame (the prerender): the shift card, Lan's card, three phones ringing, band not warm, no stamp", () => {
    const f = heroFrame(first, cast);
    expect(f.shift!.title).toBe(`Mrs. Alvarez · 8:00${NB}a.m.–12:00${NB}p.m.`);
    expect(f.shift!.who).toBe("Lan can't make it");
    expect(f.shift!.status.word).toBe("Calling");
    expect(f.caller).toEqual({ name: "Lan", line: `Called in sick · 5:02${NB}a.m.`, hears: null });
    expect(f.people.map((p) => [p.state, p.word])).toEqual([["ringing", "Ringing…"], ["ringing", "Ringing…"], ["ringing", "Ringing…"]]);
    expect(f.warm).toBe(false);
    expect(f.stamp).toBeNull();
  });
  it("before the first call: nobody called yet, and no word claims a call", () => {
    const f = heroFrame(upTo(1), cast);
    expect(f.people.map((p) => p.word)).toEqual(["Not called yet", "Not called yet", "Not called yet"]);
    expect(f.shift!.status.word).toBe("Starting");
  });
  it("Minh's yes is 'Said yes' until the receipt exists: no 'Covered' or 'booked' anywhere before it, and the band stays calm", () => {
    const before = heroFrame(upTo(fillIdx), cast);
    expect(before.people[0]!.word).toBe("Said yes");
    expect(before.warm).toBe(false);
    expect(JSON.stringify(before)).not.toMatch(/Covered|[Bb]ooked/);
  });
  it("last frame: Minh covered, the others in their real words, the band warm, the honest stamp (rulings B2, B3)", () => {
    const f = heroFrame(final, cast);
    expect(f.people.map((p) => [p.name, p.state, p.word])).toEqual([["Minh", "covered", "Covered"], ["Grace", "settled", "Left a message"], ["Rosa", "settled", "Couldn't make it"]]);
    expect(f.shift!.status.word).toBe("Covered");
    expect(f.warm).toBe(true);
    expect(f.stamp).toEqual({ title: "Covered in 18 seconds", next: "Next: Covered lets Sofia know and calls Lan back." });
    expect(f.caller!.hears).toBe("Minh is covering Mrs. Alvarez at 8 a.m. You're all set.");
  });
  it("each row changes at most once per event (spec §3.3: one change per real event)", () => {
    let prev = heroFrame(foldEvents([]), cast).people.map((p) => p.word);
    for (let i = 1; i <= events.length; i++) {
      const now = heroFrame(upTo(i), cast).people.map((p) => p.word);
      const many = ["attempt.dialing", "campaign.wave_started", "shift.filled"].includes(events[i - 1]!.type);
      expect(now.filter((w, k) => w !== prev[k]).length, `event ${i}`).toBeLessThanOrEqual(many ? 3 : 1);
      prev = now;
    }
  });
  it("speaks plain words and names, never pronouns", () => {
    const words = frameLabel(heroFrame(final, cast), `5:02:28${NB}a.m.`);
    expect(words).toBe(`At 5:02:28${NB}a.m.: Lan called in sick. Minh: Covered. Grace: Left a message. Rosa: Couldn't make it. Covered in 18 seconds.`);
    expect(frameLabel(heroFrame(first, cast), `5:02:00${NB}a.m.`)).toBe(`At 5:02:00${NB}a.m.: Lan called in sick. Minh: Ringing… Grace: Ringing… Rosa: Ringing…`);
    expect(words).not.toMatch(/\b(he|she|his|her|him|they)\b/i);
  });
  it("a run with nobody to call keeps Lan's card and invents nobody", () => {
    const none = { ...final, lanes: [] };
    expect(frameCast(none).people).toEqual([]);
    expect(heroFrame(none, frameCast(none)).people).toEqual([]);
    expect(heroFrame(none, frameCast(none)).caller!.name).toBe("Lan");
  });
});

describe("phaseTabs: the hero's tabs, every time read from the run (spec §3.5 gallery)", () => {
  const t = replayTimeline(events);
  it("Call-in at the call-in, Calling when the first person picks up, Covered at the booking", () => {
    const tabs = phaseTabs(events, t.startMs);
    expect(tabs.map((p) => p.label)).toEqual(["Call-in", "Calling", "Covered"]);
    // The run dials at the same instant as the call-in (ids 1–9 at 10:02:00.000Z); two tabs that show one frame would be
    // one tab twice, so "Calling" is the first answer (id 10, 10:02:07), and Covered is the booking (id 25, 10:02:18).
    expect(tabs.map((p) => p.at)).toEqual(["2026-12-10T10:02:00.000Z", "2026-12-10T10:02:07.000Z", "2026-12-10T10:02:18.000Z"]);
    expect(tabs.map((p) => p.ms)).toEqual([0, 7000, t.fillAtMs]);
  });
  it("the current tab is the last one the playhead has reached", () => {
    const tabs = phaseTabs(events, t.startMs);
    expect(currentPhase(tabs, 0)).toBe("callin");
    expect(currentPhase(tabs, 6999)).toBe("callin");
    expect(currentPhase(tabs, 7000)).toBe("calling");
    expect(currentPhase(tabs, t.durationMs)).toBe("covered");
  });
  it("a run that never books has no Covered tab, and never claims one", () => {
    const unbooked = events.filter((e) => e.type !== "shift.filled");
    expect(phaseTabs(unbooked, t.startMs).map((p) => p.key)).toEqual(["callin", "calling"]);
  });
});
```

(The "first frame" case relies on the demo run creating, ranking, dialing and ringing at one instant; check with `node -e "const r=require('./web/src/runs/demo-run.json');console.log(r.events.filter(e=>e.at===r.events[0].at).map(e=>e.type).join(' '))"`. It prints `campaign.created campaign.ranked campaign.wave_started attempt.dialing attempt.dialing attempt.dialing attempt.ringing attempt.ringing attempt.ringing`.)

```tsx
// web/test/crossfade-word.test.tsx
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CrossfadeWord } from "../src/ui/crossfade-word";

describe("CrossfadeWord", () => {
  it("first render shows one word with no animation state; a change keeps the old word only as a hidden leaving layer", () => {
    const { container, rerender } = render(<CrossfadeWord word="Ringing…" glyph="ring" tone="live" />);
    expect(container.querySelectorAll("[data-state]")).toHaveLength(1);
    expect(container.querySelector("[data-state='first']")!.textContent).toBe("Ringing…");
    rerender(<CrossfadeWord word="Talking…" glyph="talk" tone="live" />);
    expect(container.querySelector("[data-state='changed']")!.textContent).toBe("Talking…");
    const leaving = container.querySelector("[data-state='leaving']")!;
    expect(leaving.textContent).toBe("Ringing…");
    expect(leaving.getAttribute("aria-hidden")).toBe("true");
  });
  it("drops the leaving layer when its fade ends", async () => {
    const { container, rerender } = render(<CrossfadeWord word="A" glyph="dot" tone="quiet" />);
    rerender(<CrossfadeWord word="B" glyph="dot" tone="quiet" />);
    container.querySelector("[data-state='leaving']")!.dispatchEvent(new Event("animationend", { bubbles: true }));
    await Promise.resolve();
    expect(container.querySelector("[data-state='leaving']")).toBeNull();
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run --project web web/test/hero-frame.test.ts web/test/crossfade-word.test.tsx`
Expected: FAIL with "Failed to resolve import "../src/landing/hero-frame"" (and the same for `crossfade-word`).

- [ ] **Step 3: Write `hero-frame.ts`**

```ts
// web/src/landing/hero-frame.ts
import type { BoardState } from "@shared/board-reducer";
import type { CampaignEvent } from "@shared/events";
import { clockTime } from "../lib/format";
import type { GlyphName } from "../ui/glyph";
import { CAMPAIGN_STATUS, REASON_WORD, type StateLook, type Tone } from "../ui/state-words";
import { cleanUntrusted } from "../ui/untrusted-text";
import { followupLine, humanDuration, personLook, personState, plainReason, type PersonState } from "../words/vocabulary";

// Spec §3.3: the product is the hero. The Board's shift card and one row per person called, on a peach band, with the
// caller's call-in floating over the corner. Pure: the same board gives the same frame, so the server's first paint and
// the client's first render agree, and nothing is claimed before the run gets there.

export interface FrameCast { caller: string; client: string; people: { attemptId: string; firstName: string; reason: string | null }[] }
export interface FramePerson { key: string; name: string; reason: string | null; state: PersonState; word: string; glyph: GlyphName; tone: Tone }
export interface HeroFrame {
  /** The band warms when, and only when, the shift is covered: the receipt exists (spec §3.3, ruling B19). */
  warm: boolean;
  shift: { title: string; who: string | null; status: StateLook } | null;
  caller: { name: string; line: string; hears: string | null } | null;
  people: FramePerson[];
  stamp: { title: string; next: string | null } | null;
}

/** The people Covered rang together first (at most three, by rank), from the run's end so the cast never changes mid-run. */
export function frameCast(final: BoardState): FrameCast {
  const firstWave = final.lanes.filter((l) => l.wave === 1).sort((a, b) => a.rank - b.rank).slice(0, 3);
  return {
    caller: final.callout?.firstName ?? "A caregiver",
    client: final.shift?.clientName ?? "the client",
    people: firstWave.map((l) => ({
      attemptId: l.attemptId, firstName: l.firstName,
      reason: final.candidates.find((c) => c.caregiverId === l.caregiverId)?.reasons[0] ?? null,
    })),
  };
}

/** The look of a person the run has not called yet (also how the loop skips that word, Task 9). */
export const NOT_CALLED: StateLook = { word: "Not called yet", glyph: "phone", tone: "quiet" };

export function heroFrame(b: BoardState, cast: FrameCast): HeroFrame {
  const booking = { status: b.status, receipt: b.receipt };
  const covered = b.status === "FILLED" && b.receipt !== null;
  const people = cast.people.map((p): FramePerson => {
    const lane = b.lanes.find((l) => l.attemptId === p.attemptId);
    const look = lane ? personLook(lane, booking) : NOT_CALLED;
    return { key: p.attemptId, name: p.firstName, reason: p.reason ? plainReason(p.reason) : null, state: personState(lane, booking), word: look.word, glyph: look.glyph, tone: look.tone };
  });
  const shift = b.shift
    ? {
      title: `${cleanUntrusted(b.shift.clientName, 60)} · ${clockTime(b.shift.startAt, b.tz)}–${clockTime(b.shift.endAt, b.tz)}`,
      who: b.callout ? `${cleanUntrusted(b.callout.firstName, 40)} can't make it` : null,
      // "Covered" is CAMPAIGN_STATUS.FILLED's word, and FILLED comes only with the receipt.
      status: CAMPAIGN_STATUS[b.status],
    }
    : null;
  const caller = b.callout && b.openedAt
    ? { name: b.callout.firstName, line: `${REASON_WORD[b.callout.reason]} · ${clockTime(b.openedAt, b.tz)}`, hears: b.callerHears?.text ?? null }
    : null;
  const fill = covered ? b.receipt!.timeToFillMs : null;
  return { warm: covered, shift, caller, people, stamp: fill === null ? null : { title: `Covered in ${humanDuration(fill)}`, next: followupLine(b.followups) } };
}

export interface PhaseTab { key: "callin" | "calling" | "covered"; label: "Call-in" | "Calling" | "Covered"; at: string; ms: number }

/**
 * Spec §3.5 gallery: phase tabs above the frame, their times computed from the run, doubling as the scrubber. Call-in is
 * the campaign's creation; Calling is the first answer (the dial is at the call-in's own instant in a fast run, and a
 * tab that shows the same frame as its neighbour is noise); Covered is the booking, only if the run has one. A tab at
 * the same moment as the one before it is dropped.
 */
export function phaseTabs(events: readonly CampaignEvent[], startMs: number): PhaseTab[] {
  const find = (type: CampaignEvent["type"]) => events.find((e) => e.type === type);
  const marks = [
    ["callin", "Call-in", find("campaign.created")],
    ["calling", "Calling", find("attempt.answered") ?? find("attempt.dialing")],
    ["covered", "Covered", find("shift.filled")],
  ] as const;
  const tabs: PhaseTab[] = [];
  for (const [key, label, e] of marks) {
    if (!e) continue;
    const ms = Date.parse(e.at) - startMs;
    if (tabs.length > 0 && ms <= tabs.at(-1)!.ms) continue;
    tabs.push({ key, label, at: e.at, ms });
  }
  return tabs;
}

export function currentPhase(tabs: readonly PhaseTab[], positionMs: number): PhaseTab["key"] | null {
  return tabs.filter((p) => p.ms <= positionMs).at(-1)?.key ?? null;
}

/** One sentence for the whole frame, stamped with the run's clock: the frame's accessible description. */
export function frameLabel(f: HeroFrame, clock: string): string {
  const parts = [`At ${clock}:`];
  if (f.caller) parts.push(`${cleanUntrusted(f.caller.name, 40)} ${f.caller.line.split(" · ")[0]!.toLowerCase()}.`);
  for (const p of f.people) parts.push(`${cleanUntrusted(p.name, 40)}: ${/[.…]$/.test(p.word) ? p.word : `${p.word}.`}`);
  if (f.stamp) parts.push(`${f.stamp.title}.`);
  return parts.join(" ");
}
```

- [ ] **Step 4: Write `CrossfadeWord`**

```tsx
// web/src/ui/crossfade-word.tsx
import { useState } from "react";
import { cx } from "../lib/format";
import { Glyph, type GlyphName } from "./glyph";
import type { Tone } from "./state-words";
import s from "./crossfade-word.module.css";

/**
 * A status word that crossfades over --dur-base when it changes (spec §3.3), and only then: the first render has no
 * animation. The old word stays as a hidden layer until its fade ends, so the pill never jumps.
 */
export function CrossfadeWord({ word, glyph, tone, className }: { word: string; glyph: GlyphName; tone: Tone; className?: string }) {
  const [shown, setShown] = useState<{ now: string; before: string | null; n: number }>({ now: word, before: null, n: 0 });
  if (shown.now !== word) setShown({ now: word, before: shown.now, n: shown.n + 1 }); // derived state, set during render
  return (
    <span className={cx(s.word, className)} data-tone={tone}>
      <span key={shown.n} className={s.now} data-state={shown.n === 0 ? "first" : "changed"}><Glyph name={glyph} size={14} />{shown.now}</span>
      {shown.before !== null ? (
        <span key={`was-${shown.n}`} className={s.before} data-state="leaving" aria-hidden="true"
          onAnimationEnd={() => setShown((x) => ({ ...x, before: null }))}>{shown.before}</span>
      ) : null}
    </span>
  );
}
```

```css
/* web/src/ui/crossfade-word.module.css: green and red are the only state colours; orange never is (ruling B16). */
.word {
  display: inline-grid;
  align-items: center;
  min-block-size: 1.75rem;
  padding-inline: var(--space-3);
  border-radius: var(--radius-pill);
  border: 1px solid var(--line-strong);
  background: var(--surface);
  color: var(--ink);
  font-size: var(--step-small);
  font-weight: 600;
  white-space: nowrap;
}
.word[data-tone="live"] { border-color: var(--ink); }
.word[data-tone="wait"] { border-style: dashed; border-color: var(--ink); }
.word[data-tone="good"] { background: var(--covered); border-color: var(--covered); color: var(--on-covered); }
.word[data-tone="bad"] { border-color: var(--alert); color: var(--alert); }
/* Settled people read in the secondary text colour, never faded (spec §3.3). */
.word[data-tone="quiet"] { color: var(--muted); }
.now, .before { grid-area: 1 / 1; display: inline-flex; align-items: center; gap: var(--space-1); }
.now[data-state="changed"] { animation: word-in var(--dur-base) linear both; }
.before[data-state="leaving"] { animation: word-out var(--dur-base) linear both; }
@media (prefers-reduced-motion: reduce) {
  .now[data-state="changed"], .before[data-state="leaving"] { animation-duration: var(--dur-reduced); }
}
@keyframes word-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes word-out { from { opacity: 1; } to { opacity: 0; } }
```

- [ ] **Step 5: Write the product frame and its styles**

```tsx
// web/src/landing/product-frame.tsx
import { Avatar } from "../ui/avatar";
import { CrossfadeWord } from "../ui/crossfade-word";
import { Glyph } from "../ui/glyph";
import { SourceLabel, type RunSource } from "../ui/source-label";
import { cleanUntrusted, UntrustedText } from "../ui/untrusted-text";
import type { HeroFrame } from "./hero-frame";
import s from "./product-frame.module.css";

/**
 * The Board itself, in a rounded frame on a peach band (spec §3.3). Three phones ring at once; each row changes once per
 * real event; the first yes settles; the band warms when, and only when, the shift is covered. Every moving part carries
 * a data-* state and moves only when it changes (spec §3.8). Boxes have fixed sizes, so a changing word never moves the
 * layout (CLS 0). Lan's card comes first in the DOM: on a phone it sits above the rows; wide, it floats over the corner.
 */
export function ProductFrame({ frame, playing, warmMotion, source }: { frame: HeroFrame; playing: boolean; warmMotion: "slow" | "quick"; source: RunSource }) {
  return (
    <div className={s.band} data-frame="" data-warm={frame.warm ? "on" : "off"} data-warm-motion={warmMotion} data-playing={playing ? "true" : "false"}>
      <div className={s.warmth} aria-hidden="true" />
      <SourceLabel source={source} className={s.source} />
      <div className={s.stage}>
        {frame.caller ? (
          <article className={s.caller} aria-label={`${cleanUntrusted(frame.caller.name, 40)}'s call-in`}>
            <Avatar name={frame.caller.name} size="lg" />
            <p className={s.callerText}>
              <strong className={s.callerName}><UntrustedText text={frame.caller.name} max={40} /></strong>
              <span className={s.line}>{frame.caller.line}</span>
            </p>
            {/* Covered's words to Lan, so the product voice, not the serif (ruling B15). */}
            <p className={s.hears} data-state={frame.caller.hears ? "shown" : "hidden"}>
              {frame.caller.hears ? (
                <><span className={s.hearsLabel}><UntrustedText text={frame.caller.name} max={40} /> hears</span>
                  <q><UntrustedText text={frame.caller.hears} max={160} /></q></>
              ) : null}
            </p>
          </article>
        ) : null}
        <div className={s.window}>
          {frame.shift ? (
            <section className={s.shift} aria-label="The open shift">
              <p className="eyebrow">Open shift</p>
              <h2 className={s.title}><UntrustedText text={frame.shift.title} max={120} /></h2>
              {frame.shift.who ? <p className={s.who}><UntrustedText text={frame.shift.who} max={80} /></p> : null}
              <CrossfadeWord word={frame.shift.status.word} glyph={frame.shift.status.glyph} tone={frame.shift.status.tone} />
            </section>
          ) : null}
          <ol className={s.people} aria-label="Who Covered called at once">
            {frame.people.length === 0 ? <li className={s.nobody}>Nobody could be called under the rules.</li> : frame.people.map((p) => (
              <li key={p.key} className={s.person} data-state={p.state}>
                <span className={s.phone} data-state={p.state} aria-hidden="true"><Glyph name={p.state === "ringing" ? "ring" : p.glyph} size={20} /></span>
                <Avatar name={p.name} tone={p.tone} />
                <span className={s.name}>
                  <strong><UntrustedText text={p.name} max={40} /></strong>
                  {p.reason ? <span className={s.reason}><UntrustedText text={p.reason} max={60} /></span> : null}
                </span>
                <CrossfadeWord word={p.word} glyph={p.glyph} tone={p.tone} className={s.pill} />
              </li>
            ))}
          </ol>
          <p className={s.stamp} data-state={frame.stamp ? "shown" : "hidden"}>
            {frame.stamp ? <><strong>{frame.stamp.title}</strong>{frame.stamp.next ? <span>{frame.stamp.next}</span> : null}</> : null}
          </p>
        </div>
      </div>
    </div>
  );
}
```

```css
/* web/src/landing/product-frame.module.css: colours from tokens; motion = transform and opacity, keyed to data-*. */
.band {
  position: relative;
  display: grid;
  gap: var(--space-4);
  padding: var(--space-5) var(--space-4) var(--space-6);
  border-radius: var(--radius-card);
  background: var(--sunrise-wash);
  isolation: isolate;
  overflow: clip;
}
@media (min-width: 48rem) {
  .band { padding: var(--space-8) var(--space-8) var(--space-9); }
}
/* The warming (spec §3.3, ruling B19): a deeper wash faded in once, by opacity. It replaces the night-to-dawn sky. */
.warmth { position: absolute; inset: 0; z-index: -1; background: var(--sunrise-wash-deep); opacity: 0; transition: opacity var(--dur-reduced) linear; }
.band[data-warm="on"] .warmth { opacity: 1; }
.band[data-warm-motion="slow"] .warmth { transition-duration: var(--dur-story); transition-timing-function: var(--ease-in-out-sine); }
.source { justify-self: start; font-size: var(--step-small); font-weight: 600; color: var(--ink); }
.stage { position: relative; display: grid; gap: var(--space-4); }
.caller {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: var(--space-2) var(--space-3);
  padding: var(--space-4);
  border: 1px solid var(--line);
  border-radius: var(--radius-card);
  background: var(--surface);
}
.callerText { display: grid; min-inline-size: 0; }
.callerName { font-size: var(--step-lead); }
.line { font-size: var(--step-small); color: var(--muted); }
.hears { grid-column: 1 / -1; min-block-size: 4.5rem; display: grid; align-content: start; gap: var(--space-1); }
.hearsLabel { font-size: var(--step-small); color: var(--muted); }
.window {
  display: grid;
  gap: var(--space-4);
  padding: var(--space-5);
  border: 1px solid var(--line);
  border-radius: var(--radius-card);
  background: var(--surface);
}
@media (min-width: 48rem) {
  /* Wide: Lan's card floats over the window's top-right corner; the window keeps that corner's column for the stamp. */
  .stage { padding-block-start: var(--space-7); padding-inline-end: var(--space-7); }
  .caller { position: absolute; z-index: 1; inset-block-start: 0; inset-inline-end: 0; inline-size: min(19rem, 40%); }
  .window {
    grid-template-columns: minmax(0, 1fr) min(17rem, 36%);
    grid-template-areas: "shift ." "people stamp";
    column-gap: var(--space-6);
    padding: var(--space-6);
  }
  .shift { grid-area: shift; }
  .people { grid-area: people; }
  .stamp { grid-area: stamp; align-self: end; }
}
.shift { display: grid; gap: var(--space-2); justify-items: start; }
.title { font-size: var(--step-title); letter-spacing: -0.02em; }
.who { color: var(--muted); }
.people { list-style: none; padding: 0; display: grid; gap: var(--space-3); }
.person {
  display: grid;
  grid-template-columns: auto auto minmax(0, 1fr);
  grid-template-areas: "phone avatar name" "pill pill pill";
  align-items: center;
  gap: var(--space-2) var(--space-3);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--line);
  border-radius: var(--radius-card);
  background: var(--surface);
}
@media (min-width: 30rem) {
  .person { grid-template-columns: auto auto minmax(0, 1fr) auto; grid-template-areas: "phone avatar name pill"; }
}
.person[data-state="covered"] { border-color: var(--covered); }
.phone { grid-area: phone; display: inline-grid; color: var(--ink); }
.name { grid-area: name; display: grid; min-inline-size: 0; }
.reason { font-size: var(--step-small); color: var(--muted); }
.pill { grid-area: pill; justify-self: start; }
.nobody { color: var(--muted); }
.stamp { min-block-size: 3.5rem; display: grid; align-content: start; gap: var(--space-1); }
.stamp strong { font-size: var(--step-title); color: var(--covered); }
.stamp span { font-size: var(--step-small); color: var(--muted); }
@media (prefers-reduced-motion: no-preference) {
  /* A ringing phone rocks ±8° at 2 Hz (spec §3.3); a paused run pauses it. */
  .phone[data-state="ringing"] svg { animation: ring var(--dur-ring) var(--ease-in-out-sine) infinite alternate; transform-origin: 50% 30%; }
  .band[data-playing="false"] .phone[data-state="ringing"] svg { animation-play-state: paused; }
  /* The yes that covers the shift settles: up over --dur-quick, then the spring back (scale 1 → 1.02 → 1). */
  .person[data-state="covered"] { animation: settle var(--dur-settle) linear both; }
  .stamp[data-state="shown"] { animation: stamp-in var(--dur-slow) var(--ease-out-expo) both; }
}
@media (prefers-reduced-motion: reduce) {
  .stamp[data-state="shown"], .person[data-state="covered"] { animation: fade-in var(--dur-reduced) linear both; }
}
@keyframes ring { from { transform: rotate(-8deg); } to { transform: rotate(8deg); } }
@keyframes settle {
  0% { transform: scale(1); animation-timing-function: var(--ease-out-expo); }
  27% { transform: scale(1.02); animation-timing-function: var(--ease-spring); }
  100% { transform: scale(1); }
}
@keyframes stamp-in { from { opacity: 0; transform: translateY(0.5rem); } to { opacity: 1; transform: none; } }
@keyframes fade-in { from { opacity: 0; } to { opacity: 1; } }
```

(27% = `DURATION.quick / DURATION.settle` = 160 / 600. The warming is a `transition` on a layer keyed to `data-warm`, not an animation, so `unstatedAnimations` does not apply and the motion-state gate sees no `animationstart` for it. The frame's `h2` follows the hero's `h1`; Lan's name is not a heading, so the heading order never skips a level.)

- [ ] **Step 6: Rebuild the hero around the frame**

`web/src/landing/hero.tsx` becomes (the 2a words stay until Task 9; the eyebrow is already the spec's, ruling B24):

```tsx
import { foldEvents } from "@shared/board-reducer";
import type { RecordedRun } from "@shared/recorded-run";
import { paths } from "@shared/routes";
import type { TimelineEntry } from "@shared/board-reducer";
import { useEffect, useId, useMemo, useRef, type ReactNode } from "react";
import { clockTime, cx } from "../lib/format";
import { useMedia, usePageVisible } from "../lib/use-media";
import { Scrubber } from "../replay/scrubber";
import { isSnapping, replayFrame, replayTimeline } from "../replay/timeline";
import { usePlayback } from "../replay/use-playback";
import { ErrorBoundary } from "../ui/error-boundary";
import { DisabledPill, PillLink } from "../ui/pill";
import { UntrustedText } from "../ui/untrusted-text";
import { currentPhase, frameCast, frameLabel, heroFrame, phaseTabs } from "./hero-frame";
import s from "./hero.module.css";
import { ProductFrame } from "./product-frame";

const REDUCED = "(prefers-reduced-motion: reduce)";

/**
 * Every row of the run is always in the list, so its height never changes. Rows the playhead has not reached are
 * invisible and hidden from assistive technology: nothing is claimed before the run gets there.
 */
function EventRows({ rows, reached, tz }: { rows: readonly TimelineEntry[]; reached: number; tz: string }) {
  return (
    <ol className={s.rows}>
      {rows.map((e, i) => (
        <li key={e.eventId} data-reached={i < reached} aria-hidden={i < reached ? undefined : true}>
          <time className="voice-machine" dateTime={e.at}>{clockTime(e.at, tz, { seconds: true })}</time>
          <UntrustedText text={e.text} max={240} />
        </li>
      ))}
    </ol>
  );
}

/**
 * The frame and everything that moves with the run. The first render (the server's, and the client's before effects)
 * is the first frame; nothing reads the window, the media queries or the clock while rendering (W18).
 */
function Stage({ run }: { run: RecordedRun }) {
  const labelId = useId();
  const t = useMemo(() => replayTimeline(run.events), [run]);
  const final = useMemo(() => foldEvents(run.events), [run]);
  const cast = useMemo(() => frameCast(final), [final]);
  const tabs = useMemo(() => phaseTabs(run.events, t.startMs), [run, t.startMs]);
  const sim = run.source === "sim";
  const reduced = useMedia(REDUCED);
  const visible = usePageVisible();
  const pb = usePlayback({ durationMs: t.durationMs });
  const { seek, play, pause } = pb;

  const live = useRef({ playing: pb.playing, positionMs: pb.positionMs, reduced });
  live.current = { playing: pb.playing, positionMs: pb.positionMs, reduced };
  // Where this stretch of playback started: the band warms slowly only for a booking that playback crosses (ruling M7).
  const playedFrom = useRef(0);
  const autoplayed = useRef(false);
  const pausedByHide = useRef(false);

  // After hydration the real preference decides: the run plays once if motion is allowed and the tab is showing, or
  // jumps to its last frame (W18). The query is read here, in an effect, so the first render stays the first frame.
  useEffect(() => {
    if (window.matchMedia(REDUCED).matches) {
      autoplayed.current = true;
      seek(t.durationMs);
    } else if (!autoplayed.current && !document.hidden) {
      autoplayed.current = true;
      play();
    }
  }, [reduced, seek, play, t.durationMs]);
  // A hidden tab pauses the run, and showing it again carries on; a tab that opened hidden starts when first shown. Never a loop.
  useEffect(() => {
    if (!visible) {
      if (live.current.playing) {
        pausedByHide.current = true;
        pause();
      }
    } else if (live.current.reduced) {
      pausedByHide.current = false;
    } else if (pausedByHide.current) {
      pausedByHide.current = false;
      playedFrom.current = live.current.positionMs;
      play();
    } else if (!autoplayed.current) {
      autoplayed.current = true;
      play();
    }
  }, [visible, pause, play]);

  const { board, now } = replayFrame(run.events, t, pb.positionMs);
  const frame = heroFrame(board, cast);
  // The frame's sentence is stamped with the last event, so it changes only when the run does.
  const label = frameLabel(frame, clockTime(board.asOf ?? now.toISOString(), run.tz, { seconds: true }));
  const clock = clockTime(now.toISOString(), run.tz, { seconds: true });
  // Derived from the run: "Every event" only once the playhead has reached them all (the list holds all rows, hidden until reached).
  const reachedCount = board.timeline.length;
  const eventsLabel = reachedCount >= final.timeline.length ? "Every event in this run" : `Events so far · ${reachedCount} of ${final.timeline.length}`;
  const snapping = isSnapping(t, pb.positionMs, pb.playing, playedFrom.current);
  const onToggle = () => {
    if (!pb.playing) playedFrom.current = pb.positionMs >= t.durationMs ? 0 : pb.positionMs;
    pb.toggle();
  };

  return (
    <div className={s.stage}>
      <p className="run-label" id={labelId}>{run.label}</p>
      {/* Spec §3.5 gallery: phase tabs above the frame, times from the run; a tab is a jump, like the slider below. */}
      <div className={s.phases} role="group" aria-label="Jump to a moment in the run">
        {tabs.map((p) => (
          <button key={p.key} type="button" className={s.phase} aria-pressed={currentPhase(tabs, pb.positionMs) === p.key}
            onClick={() => { pause(); seek(p.ms); }}>
            <time dateTime={p.at}>{clockTime(p.at, run.tz, { seconds: true })}</time>
            <span>{p.label}</span>
          </button>
        ))}
      </div>
      <div className={s.frame} role="group" aria-label="The run, as it happens" aria-describedby={`${labelId}-now`}>
        <p className="sr-only" id={`${labelId}-now`}>{label}</p>
        <ProductFrame frame={frame} playing={pb.playing} warmMotion={snapping ? "slow" : "quick"} source={sim ? "sim" : "live"} />
      </div>
      <Scrubber
        positionMs={pb.positionMs} durationMs={t.durationMs} playing={pb.playing} onToggle={onToggle}
        // Moving the thumb takes over from playback, so neither the warming nor the ring plays under a hand on the slider.
        onSeek={(ms) => { pause(); seek(ms); }}
        clock={clock} label={sim ? "Position in the simulated run" : "Position in the real run"}
      />
      {/* Closed by default; under reduced motion the same list is simply open (chosen by CSS, so the first paint is final). */}
      <details className={s.events}>
        <summary>{eventsLabel}</summary>
        <EventRows rows={final.timeline} reached={board.timeline.length} tz={run.tz} />
      </details>
      <div className={s.eventsOpen} role="group" aria-label={eventsLabel}>
        <p className="run-label" aria-hidden="true">The run, event by event</p>
        <EventRows rows={final.timeline} reached={board.timeline.length} tz={run.tz} />
      </div>
    </div>
  );
}

/** Spec §3.3: on the light canvas, the copy, then the product frame playing the recorded run; reduced motion gets the end and the list. */
export function Hero({ run, liveLine }: { run: RecordedRun; liveLine?: ReactNode }) {
  const sim = run.source === "sim";
  return (
    <section className={s.hero} aria-labelledby="hero-heading">
      <div className={cx("frame", s.grid)}>
        <div className={s.copy}>
          <p className="eyebrow">For home-care agencies</p>
          <h1 id="hero-heading"><span className={s.line}>Call in sick.</span> <span className={cx(s.line, "accent")}>Go back to bed.</span></h1>
          <p className={s.lead}>{"Covered phones the right replacements at once, under your agency’s rules, and calls you back when the shift is filled."}</p>
          <div className={s.actions}>
            <PillLink href={paths.replay(run.campaignId)} glyph="play">{sim ? "Watch the simulated run" : "Watch a real run"}</PillLink>
            <DisabledPill reason="Opens once Covered has a public phone number.">Take the call yourself</DisabledPill>
          </div>
          <div className={s.live}>{liveLine}</div>
        </div>
        {/* A run that cannot be drawn replaces the frame only; the page keeps its words, its actions and its one h1. */}
        <ErrorBoundary title="The run can't be drawn" hint="The recorded run holds data the frame can't show. The replay still works." code="scene_unavailable">
          <Stage run={run} />
        </ErrorBoundary>
      </div>
    </section>
  );
}
```

`web/src/landing/hero.module.css` becomes (the event-list rules are 2a's, with `.rows time` now muted):

```css
.hero {
  padding-block: var(--space-8) var(--space-10);
  overflow: clip;
}
@media (min-width: 64rem) {
  .hero {
    padding-block: var(--space-10) var(--space-11);
  }
}
/* One column at every width (spec §3.3): the copy, centred, then the product frame under it. */
.grid {
  display: grid;
  gap: var(--space-8);
  align-items: start;
}
.grid > * {
  min-width: 0;
}
.copy {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-5);
  justify-items: center;
  max-width: 48rem;
  margin-inline: auto;
  text-align: center;
}
.copy h1 {
  font-size: clamp(2.5rem, 1.6rem + 3.6vw, 4.5rem);
  line-height: 1.02;
  max-width: none;
}
/* Each sentence stays whole: it wraps as a unit before it breaks inside itself. */
.line {
  display: inline-block;
}
@media (max-width: 23.5rem) {
  /* 320 px: "Go back to bed." must fit one line. */
  .copy h1 {
    font-size: 2.25rem;
  }
}
.lead {
  font-size: var(--step-lead);
  color: var(--muted);
  max-width: 36rem;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: flex-start;
  gap: var(--space-4);
}
.actions > span {
  display: grid;
  justify-items: center;
  gap: var(--space-1);
}
.actions > span > button {
  white-space: nowrap;
}
.actions > span > span {
  margin-top: 0;
  max-width: 18rem;
  line-height: 1.4;
}
@media (max-width: 39.99rem) {
  /* Phones (spec §3.0): both buttons full width, the reason under the outline one. */
  .actions {
    display: grid;
    inline-size: 100%;
    justify-items: stretch;
    gap: var(--space-3);
  }
  .actions > span {
    justify-items: stretch;
  }
  .actions > span > button {
    white-space: normal;
  }
  .actions > span > span {
    max-width: none;
  }
}
/* Reserved whether or not there is a live line (it arrives after a fetch): its arrival moves nothing. */
.live {
  min-height: 1.5rem;
}
@media (max-width: 26em) {
  .live {
    min-height: 3rem;
  }
}

.stage {
  display: grid;
  gap: var(--space-4);
  min-width: 0;
}
.frame {
  position: relative;
}
/* Phase tabs (spec §3.5 gallery): the time over the word; the current one is filled, by state, not by hover. */
.phases { display: flex; flex-wrap: wrap; gap: var(--space-2); }
.phase {
  display: grid;
  gap: 0.1em;
  min-block-size: 44px;
  padding: var(--space-2) var(--space-4);
  border: 1px solid var(--line);
  border-radius: var(--radius-pill);
  background: var(--surface);
  color: var(--ink);
  font: inherit;
  text-align: start;
}
.phase time { font-size: var(--step-small); color: var(--muted); font-variant-numeric: tabular-nums; }
.phase[aria-pressed="true"] { border-color: var(--ink); background: var(--ink); color: var(--on-ink); }
.phase[aria-pressed="true"] time { color: var(--on-ink); }
```

then append the 2a rules from the comment `/* The event list.` to the end of the old file unchanged, except `.rows time { color: var(--muted); }` (was `--on-night-muted`). Every rule that styled the street, the cast list, the caption or the timer (`.scene`, `.timer`, `.cast`, `.who`, `.word`, `.caption`) is gone.

`web/src/pages/landing-page.tsx`: `<PageFrame tone="night">` becomes `<PageFrame>` (the header is on paper now; the `tone` prop itself is removed in Task 9). `web/src/status/live-line.module.css`: `.line { … color: var(--muted); }`. `web/src/replay/scrubber.module.css`: in `.marks` replace `font-family: var(--font-mono);` with `font-variant-numeric: tabular-nums;` (its `:global(.night)` rules go in Task 9).

Delete `web/src/landing/street.ts`, `street-scene.tsx`, `street.module.css` and `web/test/street.test.ts`. In `web/src/styles/tokens.css` delete the `/* Illustration only (the 5 a.m. street) … */` comment and all 17 `--art-*` tokens (`--art-sky-night-top` … `--art-dog`): the sky goes too, nothing draws a sky any more. Then `grep -rn "var(--art-" web/src` must print nothing. In `web/test/tokens.test.ts` delete the `street` filter added in Task 3.

- [ ] **Step 7: Rewrite the street tests as frame tests**

In `web/test/hero.test.tsx` (case titles are 2a's; the slider's value is in whole seconds):
- Imports: delete `streetCast, streetFrame` and `StreetScene`; add `within` to the `@testing-library/react` import. Replace the two helpers `sky` and `svgLabel` with:

```tsx
const frameEl = () => document.querySelector("[data-frame]")!;
const warm = () => frameEl().getAttribute("data-warm");
const frameSentence = () => document.querySelector("[id$='-now']")!.textContent;
```

- Everywhere: `expect(sky()).toBe("night")` becomes `expect(warm()).toBe("off")`, and `expect(sky()).toBe("dawn")` becomes `expect(warm()).toBe("on")`.
- "plays the run once in real time, from night to dawn, …" becomes "…, from a calm band to a warm one, …"; its `screen.getByText("Covered in")` (the MonoTimer's label, now gone) becomes `screen.getByText("Covered in 18 seconds")`.
- "lets the scrubber move the street to any second" becomes "lets the scrubber move the frame to any second; the stamp appears only once covered", with this body:

```tsx
    render(<Hero run={demoRun} />);
    act(() => {});
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    fireEvent.change(screen.getByRole("slider"), { target: { value: String(Math.floor(t.fillAtMs! / 1000) - 1) } });
    expect(warm()).toBe("off");
    expect(screen.queryByText(/^Covered in /)).toBeNull();
    fireEvent.change(screen.getByRole("slider"), { target: { value: String(Math.ceil(t.durationMs / 1000)) } });
    expect(warm()).toBe("on");
    expect(screen.getByText("Covered in 18 seconds")).toBeTruthy();
    expect(screen.getByText("Next: Covered lets Sofia know and calls Lan back.")).toBeTruthy();
```

- "moves the dawn slowly only when playback crosses the booking, never when the reader scrubs" becomes "warms the band slowly only when playback crosses the booking, never when the reader scrubs": `const scene = () => document.querySelector("[data-sky]")!` becomes `const scene = frameEl`; every `getAttribute("data-snap")` becomes `getAttribute("data-warm-motion")`, with `"true"` read as `"slow"` and `"false"` as `"quick"`.
- "announces the street only at event times: the label never changes between events" becomes "describes the frame only at event times: the sentence never changes between events": `svgLabel()` becomes `frameSentence()` throughout, and the last line becomes `expect(labels.at(-1)).toMatch(/^At 5:02:28\sa\.m\.: Lan called in sick\. Minh: Covered\./);`.
- "claims no booking, live call or real call before the board shows one": `const text = () => visibleText(container) + (svgLabel() ?? "");` becomes `const text = () => visibleText(container);` (the frame's sentence is inside the container).
- "keeps the page when the street cannot be drawn" becomes "keeps the page when the run cannot be drawn"; its body is unchanged (the broken time zone still throws inside `Stage`, and the boundary's `role="alert"` is still there). Add `expect(screen.getByText("The run can't be drawn")).toBeTruthy();`.
- "lays the headline out as two whole sentences…": the clamp line becomes `expect(css).toMatch(/clamp\(2\.5rem,\s*1\.6rem \+ 3\.6vw,\s*4\.5rem\)/);`, and add `expect(container.querySelector("h1 > span:last-child")!.classList.contains("accent")).toBe(true);`.
- "hydrates the prerendered first frame without a mismatch": `'data-sky="night"'` becomes `'data-warm="off"'`, `"The street at 5:02:00"` becomes `` `At 5:02:00${NBSP}a.m.: Lan called in sick.` ``, and `host.querySelector("[data-sky]")` becomes `host.querySelector("[data-frame]")`.
- Add, after the scrubber case (spec §3.5 gallery, the phase tabs double as the scrubber):

```tsx
  it("phase tabs above the frame jump the run; their times come from the run, and the reached one is pressed", () => {
    render(<Hero run={demoRun} />);
    act(() => {});
    const tabs = within(screen.getByRole("group", { name: "Jump to a moment in the run" })).getAllByRole("button");
    expect(tabs.map((b) => b.textContent)).toEqual([`5:02:00${NBSP}a.m.Call-in`, `5:02:07${NBSP}a.m.Calling`, `5:02:18${NBSP}a.m.Covered`]);
    fireEvent.click(tabs[2]!);
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy(); // a jump pauses, like the slider
    expect(warm()).toBe("on");
    expect(tabs[2]!.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(tabs[0]!);
    expect(warm()).toBe("off");
    expect(tabs[0]!.getAttribute("aria-pressed")).toBe("true");
    expect(tabs[2]!.getAttribute("aria-pressed")).toBe("false");
  });
```

- Delete the street-only cases: "draws the street as one inline SVG…", "derives the eyebrow time from the run's first event…" (ruling B24 drops the time) and "centres a short cast by count: 0 and 1 caregivers (M8)" (the frame's empty case is in `hero-frame.test.ts`).
- "has no live region, one h1, a glyph and a word per house" becomes this case:

```tsx
  it("shows the Board in a frame: the shift card, Lan's card, one row per person called; one h1, no live region", () => {
    const { container } = render(<LandingPage />);
    act(() => {});
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(container.querySelectorAll("[aria-live], [role='status'], [role='alert']")).toHaveLength(0);
    const frame = frameEl() as HTMLElement;
    expect(within(frame).getByRole("region", { name: "The open shift" })).toBeTruthy();
    expect(within(frame).getByRole("article", { name: "Lan's call-in" })).toBeTruthy();
    const people = within(frame).getByRole("list", { name: "Who Covered called at once" }).querySelectorAll(":scope > li");
    expect(people).toHaveLength(3);
    for (const li of people) {
      expect(li.getAttribute("data-state")).toMatch(/^(waiting|ringing|talking|yes|covered|settled)$/);
      expect(li.querySelector("svg[data-glyph]")).not.toBeNull();
    }
    expect(container.querySelector("[data-sky], [data-window]")).toBeNull(); // no street, no sky
  });
```

The remaining 2a cases (playback, hidden tabs, reduced motion, the event list, tool timing, the "real run" label) keep their bodies.

In `web/test/landing-ssr.test.tsx` replace the two street expectations (`data-sky="night"` and the "The street at 5:02:00…" match) with:

```ts
    expect(html).toContain('data-warm="off"');
    expect(html).toContain("Called in sick · 5:02 a.m.");
    expect(html).toContain("At 5:02:00 a.m.: Lan called in sick. Minh: Ringing…");
    expect(html).not.toContain('data-warm="on"'); // the first paint is the first frame
    expect(html).not.toMatch(/<strong>Covered in \d/); // no stamp (every feed row is in the markup, hidden, so match the stamp only)
```

In `web/test/prerender.test.tsx` line 29, `'data-sky="night"'` becomes `'data-warm="off"'`. In `web/test/zoom-css.test.ts` replace the case "caps the cast's name column at a share of the row…" with:

```ts
  it("lets a person row in the frame wrap its words instead of widening a narrow phone", () => {
    const css = read("../src/landing/product-frame.module.css");
    expect(block(css, ".person {")).toMatch(/grid-template-columns:\s*auto auto minmax\(0, 1fr\)/);
    expect(block(css, ".name {")).toMatch(/min-inline-size:\s*0/);
  });
```

- [ ] **Step 8: Run the web suite and the landing gates**

Run: `npx vitest run --project web && npm run typecheck && npm run build && npm run web:size`
Expected: PASS; landing entry ≤ 105 kB gzip (the street SVG is gone; the frame is smaller).

- [ ] **Step 9: Commit**

```bash
git add web/src/landing web/src/ui/crossfade-word.tsx web/src/ui/crossfade-word.module.css web/src/pages/landing-page.tsx web/src/status/live-line.module.css web/src/replay/scrubber.module.css web/src/styles/tokens.css web/test
git rm web/src/landing/street.ts web/src/landing/street-scene.tsx web/src/landing/street.module.css web/test/street.test.ts
git commit -m "feat(web): the hero is the Board itself in a product frame on the light canvas (replaces the night street)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: The landing as the §3.4 loop: plain words, every number computed, one dark band

Spec §3.3 (hero words, honest line) and §3.4 (revision 2026-12-11): below the hero the page is the loop, in this order: loop intro, 01 Hears, 02 Chooses, 03 Calls, 04 Books and tells, the ember proof band, "Why Covered" (comparison), "Built for", the ember limits band, the closing call to action. Every number is computed from the recorded run (2a P14); no logos, ratings, testimonials or badges (2a W10). Today's sections 01–06 are moved, not deleted: the mapping is in Step 5. The footer leaves the night and the night palette is deleted (ruling B17). Cut order (spec §7): this is cut 5 (sections below the hero); the hero part is never cut.

**Files:**
- Create: `web/src/landing/loop.ts` (pure), `web/src/ui/for-engineers.tsx`, `web/src/ui/for-engineers.module.css`
- Modify: `web/src/landing/sections.tsx` (whole file), `web/src/landing/sections.module.css` (whole file), `web/src/landing/call-path.ts` (append `countWord`, `plainPath`)
- Modify: `web/src/landing/hero.tsx` (lead, CTA, honest line), `web/src/landing/hero.module.css` (`.honest`)
- Modify (ruling B17, the night goes): `web/src/ui/site-footer.tsx`, `web/src/ui/site-footer.module.css`, `web/src/ui/site-header.tsx`, `web/src/ui/site-header.module.css`, `web/src/ui/page-frame.tsx`, `web/src/ui/pill.module.css`, `web/src/ui/mono-timer.module.css`, `web/src/replay/scrubber.module.css`, `web/src/styles/base.css`, `web/src/styles/tokens.css`, `web/index.html`, `web/test/tokens.test.ts`
- Modify: `web/scripts/prerender.ts` (`BOARD_ONLY_COPY` loses "Why these people", ruling B22)
- Test: `web/test/loop.test.ts`, `web/test/call-path.test.ts` (new); Modify: `web/test/landing.test.tsx`, `web/test/hero.test.tsx`, `web/e2e/keyboard.spec.ts`, `web/e2e/no-js.spec.ts`

**Interfaces:**
- Consumes: `notCalledLine`, `humanDuration`, `plainReason` (Task 1); `.eyebrow`, `.accent`, `.ember`, `--sunrise*`, `--ember*` (Task 3); `Avatar` (Task 6); `SourceLabel` (Task 7); `frameCast`, `heroFrame`, `NOT_CALLED`, `CrossfadeWord` (Task 8); `firstWaveSize`, `callPath`, `PathStep`, `RosterStrip`, `RULE_LABEL`, `PillLink`, `DisabledPill` (2a); `REASON_WORD`, `StateLook` (`web/src/ui/state-words.ts`); `EventType` (`@shared/events`).
- Produces:
  - `ForEngineers({ children, label = "For engineers" })`: `<details data-engineers>`; the only place a landing section may show product names, tool names, ids or rule types.
  - `countWord(n: number): string` ("three" for 3; digits above nine); `interface PlainStep { key: "answer" | "ring" | "book"; title: string; what: string; lit: { at: string } | null; unlitReason: string | null; parts: PathStep[] }`; `plainPath(run: RecordedRun): PlainStep[]` (all in `call-path.ts`).
  - In `loop.ts`: `LOOP_STOPS: readonly { n: "01" | "02" | "03" | "04"; key: "hears" | "chooses" | "calls" | "books"; title: string }[]`; `interface ProofFacts { big: { lead: string; value: string } | null; facts: string[] }`, `proofFacts(run: RecordedRun): ProofFacts`; `interface CallStep { key: string; name: string; reason: string | null; words: StateLook[] }`, `callSteps(run: RecordedRun): CallStep[]`; `interface ComparisonRow { job: string; answering: string; scheduling: string; covered: string; proof: EventType }`, `comparison(run: RecordedRun): ComparisonRow[]`; `BUILT_FOR: readonly { key: string; who: string; line: string }[]`; `interface Vignette { quote: { who: string; text: string; voice: "human" | "product" } | null; chip: StateLook }`, `vignette(run: RecordedRun, key: LOOP_STOPS[number]["key"]): Vignette` (spec §3.5 gallery step vignettes).
  - The hero's honest line is "Built on Twilio Voice · an AI that says it's an AI" (spec §3.3 item 5, 1619e97); "Real phone calls over Twilio" replaces it only after an owner-approved real run, and no test or copy in this plan claims real calls beside a simulated run.

- [ ] **Step 1: Write the failing tests**

```ts
// web/test/call-path.test.ts
import { describe, expect, it } from "vitest";
import { countWord, plainPath } from "../src/landing/call-path";
import { demoRun } from "../src/runs/demo-run";
import { plainLanguageViolations } from "../src/words/plain-language";

const NB = " ";

describe("plainPath (the limits band's 'How Twilio powers it')", () => {
  const steps = plainPath(demoRun);
  it("names the three steps plainly, with the first call's size from the run", () => {
    expect(steps.map((s) => s.title)).toEqual(["Covered answers the call", "Calls three people at once", "Books the first yes"]);
    for (const s of steps) expect(plainLanguageViolations(`${s.title} ${s.what} ${s.unlitReason ?? ""}`), s.key).toEqual([]);
  });
  it("lights a step only when every part of it is in the run's log", () => {
    expect(steps.map((s) => s.lit !== null)).toEqual([false, false, true]);
    expect(steps[0]!.unlitReason).toBe("Not in a simulated run");
    expect(steps[2]!.lit!.at).toBe(`5:02:18${NB}a.m.`);
  });
  it("keeps the product names and ids in the parts, for the engineers' disclosure", () => {
    expect(steps.flatMap((s) => s.parts.map((p) => p.name))).toEqual(["TwiML", "ConversationRelay", "Claude stream", "calls.create ×3", "AMD", "accept_shift", "Booking"]);
  });
  it("spells small counts", () => {
    expect([1, 3, 9, 12].map(countWord)).toEqual(["one", "three", "nine", "12"]);
  });
});
```

```ts
// web/test/loop.test.ts
import { foldEvents } from "@shared/board-reducer";
import type { CampaignEvent } from "@shared/events";
import type { RecordedRun } from "@shared/recorded-run";
import { describe, expect, it } from "vitest";
import { notCalledLine } from "../src/words/vocabulary";
import { BUILT_FOR, LOOP_STOPS, callSteps, comparison, proofFacts, vignette } from "../src/landing/loop";
import { demoRun } from "../src/runs/demo-run";
import { plainLanguageViolations } from "../src/words/plain-language";

const altered = (change: (events: CampaignEvent[]) => CampaignEvent[], over: Partial<RecordedRun> = {}): RecordedRun =>
  ({ ...demoRun, ...over, events: change(structuredClone(demoRun.events)) });
const fillId = demoRun.events.find((e) => e.type === "shift.filled")!.id;
const slowFill = (ms: number) => altered((events) => events.map((e) => (e.id >= fillId ? { ...e, at: new Date(Date.parse(e.at) + ms).toISOString() } : e)));
const unbooked = altered((events) => events.filter((e) => e.type !== "shift.filled" && e.type !== "callout.update" && e.type !== "followup.planned"));
const words = (run: RecordedRun) => callSteps(run).map((c) => [c.name, c.words.map((w) => w.word)]);

describe("LOOP_STOPS (spec §3.4)", () => {
  it("is the four stops, in order", () => {
    expect(LOOP_STOPS.map((s) => `${s.n} ${s.title}`)).toEqual(["01 Hears", "02 Chooses", "03 Calls", "04 Books and tells"]);
  });
});

describe("proofFacts (ruling B18): every number from the run", () => {
  it("reads the demo run", () => {
    const b = foldEvents(demoRun.events);
    expect(b.candidates.length + b.excluded.length + b.needsApproval.length).toBe(25);
    expect(proofFacts(demoRun)).toEqual({
      big: { lead: "Covered in", value: "18 seconds" },
      facts: ["3 people called", "25 people checked against your rules", "3 calls at once"],
    });
  });
  it("follows the data: a slower fill, a smaller run, no booking", () => {
    expect(proofFacts(slowFill(42_000)).big).toEqual({ lead: "Covered in", value: "1 minute" });
    const small = altered((events) => events.map((e) => (e.type === "campaign.ranked" ? { ...e, candidates: e.candidates.slice(0, 1), excluded: [], needsApproval: [] } : e)));
    expect(proofFacts(small).facts[1]).toBe("1 person checked against your rules");
    expect(proofFacts(unbooked).big).toBeNull();
  });
});

describe("callSteps: each call's words, in the order the run said them", () => {
  it("reads the demo run", () => {
    expect(words(demoRun)).toEqual([
      ["Minh", ["Ringing…", "Talking…", "Said yes", "Covered"]],
      ["Grace", ["Ringing…", "Leaving a message…", "Left a message"]],
      ["Rosa", ["Ringing…", "Talking…", "Couldn't make it"]],
    ]);
  });
  it("never says Covered without the booking", () => {
    expect(words(unbooked)[0]![1]!.at(-1)).toBe("Said yes");
    expect(JSON.stringify(callSteps(unbooked))).not.toMatch(/"Covered"/);
  });
});

describe("comparison (ruling B23)", () => {
  const rows = comparison(demoRun);
  it("backs every Covered cell with an event type this run holds", () => {
    const have = new Set(demoRun.events.map((e) => e.type));
    expect(rows.length).toBe(5);
    for (const r of rows) expect(have.has(r.proof), r.covered).toBe(true);
    expect(rows.find((r) => r.proof === "attempt.dialing")!.covered).toBe("Phones three people at once");
  });
  it("drops a row the run cannot prove", () => {
    expect(comparison(unbooked).map((r) => r.proof)).not.toContain("shift.filled");
    expect(comparison(unbooked).map((r) => r.proof)).not.toContain("followup.planned");
  });
  it("describes the other kinds of tool fairly and names no product", () => {
    for (const r of rows) for (const cell of [r.answering, r.scheduling]) expect(cell.slice(1), cell).not.toMatch(/[A-Z]/);
    expect(plainLanguageViolations(rows.flatMap((r) => [r.job, r.answering, r.scheduling, r.covered]).join(" "))).toEqual([]);
  });
});

describe("vignette (spec §3.5 gallery): one quoted line from the run plus one outcome chip per stop", () => {
  it("reads the demo run", () => {
    const b = foldEvents(demoRun.events);
    const hears = vignette(demoRun, "hears");
    expect(hears.quote).toEqual({ who: "Covered, to Lan", text: b.callerHears!.text, voice: "product" });
    expect(hears.chip.word).toBe("Called in sick · 5:02\u00A0a.m.");
    const chooses = vignette(demoRun, "chooses");
    expect(chooses.quote!.text).toBe(notCalledLine(b.excluded[0]!.firstName, b.excluded[0]!.reason));
    expect(chooses.chip.word).toBe("25 people checked");
    const calls = vignette(demoRun, "calls");
    expect(calls.quote).toEqual({ who: "Minh", text: "Yes, I can take it.", voice: "human" }); // Minh's own words, the one serif
    expect(calls.chip).toMatchObject({ word: "Covered", tone: "good" });
    const books = vignette(demoRun, "books");
    expect(books.quote!.who).toBe("To Sofia");
    expect(books.quote!.text).toBe(b.followups.find((f) => f.kind === "family")!.line);
    expect(books.chip.word).toBe("Booked at 5:02:18\u00A0a.m.");
  });
  it("claims nothing the run lacks: no booking, no Covered chip, no planned line", () => {
    expect(vignette(unbooked, "calls").chip.word).not.toBe("Covered");
    expect(vignette(unbooked, "books")).toEqual({ quote: null, chip: { word: "Nothing booked", glyph: "dash", tone: "quiet" } });
    expect(vignette(unbooked, "hears").quote).toBeNull(); // the reply to Lan is a callout.update, which this run lacks
  });
  it("speaks plain words", () => {
    for (const stop of LOOP_STOPS) {
      const v = vignette(demoRun, stop.key);
      expect(plainLanguageViolations(`${v.quote?.who ?? ""} ${v.chip.word}`)).toEqual([]);
    }
  });
});

describe("BUILT_FOR", () => {
  it("is the four people a call-out touches, in plain words", () => {
    expect(BUILT_FOR.map((b) => b.who)).toEqual(["Agency owners", "Schedulers", "Caregivers", "Families"]);
    expect(plainLanguageViolations(BUILT_FOR.map((b) => b.line).join(" "))).toEqual([]);
  });
});
```

In `web/test/landing.test.tsx`: keep the helpers (`altered`, `slowFill`, `board`, `at`, `NBSP`) and the describes `callPath`, `firstWaveSize` and `landing styles` unchanged. Replace `describe("LandingSections", …)` and `describe("section 01 as a designed composition", …)` with:

```tsx
const unbooked = altered((events) => events.filter((e) => e.type !== "shift.filled" && e.type !== "callout.update" && e.type !== "followup.planned"));
const section = (id: string) => document.getElementById(id)!;

describe("LandingSections: the §3.4 loop", () => {
  it("runs in the spec's order, with the four stops linked from the intro", () => {
    const { container } = render(<LandingSections run={demoRun} />);
    expect([...container.querySelectorAll("section")].map((s) => s.id)).toEqual(
      ["how-it-works", "hears", "chooses", "calls", "books", "proof", "why-covered", "built-for", "limits", "start"],
    );
    expect(screen.getByRole("heading", { level: 2, name: "Taking the message is the easy part. Covered does the rest." })).toBeTruthy();
    const stops = within(screen.getByRole("list", { name: "What Covered does" })).getAllByRole("link");
    expect(stops.map((a) => a.getAttribute("href"))).toEqual(["#hears", "#chooses", "#calls", "#books"]);
    expect(within(stops[0]!.closest("li")!).getByText("Most phone lines stop here")).toBeTruthy();
    for (const n of ["01 Hears", "02 Chooses", "03 Calls", "04 Books and tells"]) expect(screen.getByText(n, { selector: ".eyebrow" })).toBeTruthy();
  });

  it("01 shows only what the run recorded (ruling B20)", () => {
    render(<LandingSections run={demoRun} />);
    const s = section("hears");
    expect(s.textContent).toContain("Called in sick");
    expect(s.textContent).toContain(`5:02${NBSP}a.m.`);
    expect(within(s).getByText("Minh is covering Mrs. Alvarez at 8 a.m. You're all set.")).toBeTruthy();
    expect(s.querySelector(".voice-human")).toBeNull(); // the run holds no words Lan said
  });

  it("02 lists the people chosen, every person not called as a sentence, and who needs your OK", () => {
    render(<LandingSections run={demoRun} />);
    const s = section("chooses");
    expect(within(s).getByRole("heading", { name: "Why these people" })).toBeTruthy();
    expect(within(s).getByText("worked with Mrs. Alvarez 6×", { exact: false })).toBeTruthy();
    const notCalled = within(s).getByRole("list", { name: "Not called under your rules" });
    expect(within(notCalled).getAllByRole("listitem")).toHaveLength(board.excluded.length);
    expect(within(s).getByRole("heading", { name: `Not called (${board.excluded.length})` })).toBeTruthy();
    expect(within(s).getByText("Tuan: would reach 42 hours")).toBeTruthy();
    expect(within(s).getByText(board.proposals[0]!.sentence, { exact: false })).toBeTruthy();
  });

  it("02 never drops a person and follows the run's counts", () => {
    const more = altered((events) => events.map((e) => (e.type === "campaign.ranked"
      ? { ...e, excluded: [...e.excluded, ...e.excluded.map((x, i) => ({ ...x, caregiverId: `${x.caregiverId}_b${i}`, firstName: `${x.firstName}${i}` }))] }
      : e)));
    const { rerender } = render(<LandingSections run={more} />);
    expect(within(screen.getByRole("list", { name: "Not called under your rules" })).getAllByRole("listitem")).toHaveLength(16);
    rerender(<LandingSections run={altered((events) => events.map((e) => (e.type === "campaign.ranked" ? { ...e, excluded: [] } : e)))} />);
    expect(screen.getByText("Nobody was ruled out in this run.")).toBeTruthy();
  });

  it("03 shows each call's words in order and the winner's call; 'Covered' only with the booking", () => {
    const { rerender } = render(<LandingSections run={demoRun} />);
    const calls = within(section("calls")).getByRole("list", { name: "The calls in this run" });
    expect(within(calls).getAllByRole("listitem", { name: /'s call$/ })).toHaveLength(3);
    expect(within(section("calls")).getByRole("heading", { name: "What Minh heard and said" })).toBeTruthy();
    rerender(<LandingSections run={unbooked} />);
    const minh = within(section("calls")).getByRole("listitem", { name: "Minh's call" });
    expect(minh.textContent).toContain("Said yes");
    expect(minh.textContent).not.toMatch(/Covered\b/);
  });

  it("04 books and says who will hear back, as planned, never as done (ruling B21)", () => {
    const { rerender } = render(<LandingSections run={demoRun} />);
    const tells = within(section("books")).getByRole("list", { name: "Who hears back" });
    expect(within(tells).getAllByRole("heading").map((h) => h.textContent)).toEqual(["The family", "The others", "Lan"]);
    expect(tells.textContent).toContain("Covered will tell Sofia:");
    expect(tells.textContent).toContain("Covered will call Lan back:");
    expect(tells.textContent).toContain("Grace: Left a message");
    const ours = tells.cloneNode(true) as HTMLElement; // our words only: the run's planned lines are <bdi>s
    ours.querySelectorAll("bdi").forEach((n) => n.remove());
    expect(ours.textContent).not.toMatch(/\b(?:told|thanked|called back)\b/i);
    rerender(<LandingSections run={unbooked} />);
    expect(within(section("books")).getByText("Nothing was booked in this run.")).toBeTruthy();
    expect(section("books").textContent).not.toContain("Covered will");
  });

  it("puts the one big number on the dark band, from the receipt, and follows the data", () => {
    const { rerender } = render(<LandingSections run={demoRun} />);
    expect(section("proof").classList.contains("ember")).toBe(true);
    expect(section("limits").classList.contains("ember")).toBe(true);
    expect(document.querySelectorAll(".ember")).toHaveLength(2);
    expect(section("proof").querySelector("[data-proof]")!.textContent).toBe("Covered in 18 seconds");
    rerender(<LandingSections run={slowFill(42_000)} />);
    expect(section("proof").querySelector("[data-proof]")!.textContent).toBe("Covered in 1 minute");
    rerender(<LandingSections run={unbooked} />);
    expect(section("proof").querySelector("[data-proof]")).toBeNull();
    // With no booking, no duration appears anywhere outside the disclosures: nothing is typed by hand.
    const rest = document.body.cloneNode(true) as HTMLElement;
    rest.querySelectorAll("[data-engineers]").forEach((n) => n.remove());
    expect(rest.textContent).not.toMatch(/\b\d+\s(?:seconds?|minutes?)\b/i);
  });

  it("each stop in the intro is a vignette: one quoted line, one outcome chip (spec §3.5 gallery)", () => {
    const { rerender } = render(<LandingSections run={demoRun} />);
    const stops = within(screen.getByRole("list", { name: "What Covered does" })).getAllByRole("listitem");
    expect(stops).toHaveLength(4);
    for (const li of stops) {
      const fig = li.querySelector("figure[data-vignette]")!;
      expect(fig.querySelectorAll("q")).toHaveLength(1);
      expect(fig.querySelectorAll("[data-chip]")).toHaveLength(1);
      expect(fig.querySelector("[data-chip] svg[data-glyph]")).not.toBeNull();
    }
    expect(stops[2]!.querySelector("q .voice-human")!.textContent).toBe("Yes, I can take it.");
    rerender(<LandingSections run={unbooked} />);
    const books = within(screen.getByRole("list", { name: "What Covered does" })).getAllByRole("listitem")[3]!;
    expect(books.querySelector("q")).toBeNull(); // no line is invented for a run that booked nobody
    expect(books.querySelector("[data-chip]")!.textContent).toBe("Nothing booked");
  });

  it("compares fairly: a real table, Covered's column marked, every Covered cell proved by the run", () => {
    render(<LandingSections run={demoRun} />);
    const table = within(section("why-covered")).getByRole("table");
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["What has to happen", "Answering service", "Scheduling software", "Covered"]);
    const ours = table.querySelectorAll("td[data-ours]");
    expect(ours).toHaveLength(5);
    const have = new Set(demoRun.events.map((e) => e.type));
    for (const td of ours) expect(have.has(td.getAttribute("data-proof") as never)).toBe(true);
    // Spec §3.5 gallery: Covered's column is raised and filled, not just tinted.
    const css = readFileSync(new URL("../src/landing/sections.module.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.compare \[data-ours\]\s*\{[^}]*background:\s*var\(--sunrise\)/);
    expect(css).toMatch(/\.compare thead \[data-ours\]\s*\{[^}]*box-shadow:\s*0 calc\(-1 \* var\(--space-3\)\)/);
    expect(css).not.toMatch(/\.compare\s*\{[^}]*overflow:\s*hidden/);
  });

  it("says who it is built for, with no logos, ratings, testimonials or badges anywhere", () => {
    const { container } = render(<LandingSections run={demoRun} />);
    expect(within(section("built-for")).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Agency owners", "Schedulers", "Caregivers", "Families"]);
    expect(container.querySelectorAll("img, picture, blockquote, [data-rating]")).toHaveLength(0);
    expect(container.textContent).not.toMatch(/★|\brating|testimonial|trusted by|as seen|award/i);
  });

  it("keeps the limits: what Covered won't do, how Twilio powers it, and what this page is", () => {
    render(<LandingSections run={demoRun} />);
    const s = section("limits");
    expect(s.textContent).toContain("It never books anyone your rules exclude. You can step in at any point.");
    // Spec §3.5 gallery: an equal-row list with ✕ marks in ink, never red (red means "needs you").
    const wont = within(s).getByRole("list", { name: "What Covered won't do" });
    expect(within(wont).getAllByRole("listitem")).toHaveLength(3);
    expect(wont.querySelectorAll("li > .cross svg[data-glyph='cross']")).toHaveLength(3);
    const css = readFileSync(new URL("../src/landing/sections.module.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.wont\s*\{[^}]*grid-auto-rows:\s*1fr/);
    expect(css).toMatch(/\.cross\s*\{[^}]*color:\s*var\(--ink\)/);
    expect(css).not.toMatch(/\.(?:wont|cross)[^{]*\{[^}]*var\(--alert/);
    expect(within(s).getByRole("heading", { name: "How Twilio powers it" })).toBeTruthy();
    expect(s.textContent).toContain("Calls three people at once");
    const limits = within(s).getByRole("list", { name: "Limits" });
    expect(limits.textContent).toContain("no phone rang");
    expect(limits.textContent).toContain("No run on this site was recorded from real calls.");
    expect(limits.textContent).toContain("Not on this site yet: a recorded run of real calls, taking the call yourself, the rules page, the morning report and call logs.");
    expect(limits.textContent).toContain("Every name, time and quote in the run cards comes from the engine's event log, exported by a script, never typed by hand.");
  });

  it("does not call a live recording simulated, and does not call a simulation real", () => {
    render(<LandingSections run={altered((events) => events, { source: "live", label: "Recorded run" })} />);
    expect(screen.getByRole("list", { name: "Limits" }).textContent).not.toMatch(/simulated|no phone rang/);
  });

  it("keeps every engineer word inside a For engineers disclosure: one per content section, none in the closing", () => {
    const { container } = render(<LandingSections run={demoRun} />);
    const copy = container.cloneNode(true) as HTMLElement;
    copy.querySelectorAll("[data-engineers]").forEach((d) => d.remove());
    expect(plainLanguageViolations(copy.textContent ?? "")).toEqual([]);
    for (const id of ["how-it-works", "hears", "chooses", "calls", "books", "proof", "why-covered", "built-for", "limits"]) {
      expect(section(id).querySelector(":scope > .frame > [data-engineers]"), id).not.toBeNull();
    }
    expect(section("start").querySelector("[data-engineers]")).toBeNull();
  });

  it("names people from the run, guesses no pronoun, and claims no live call", () => {
    const renamed = altered((events) => events.map((e) => (e.type === "campaign.created" ? { ...e, callout: { ...e.callout, firstName: "Quang" } } : e)));
    const { container } = render(<LandingSections run={renamed} />);
    expect(section("hears").textContent).toContain("Quang");
    // Our own words, without the run's text (every piece of run text is a <bdi>): no guessed pronoun.
    const ours = container.cloneNode(true) as HTMLElement;
    ours.querySelectorAll("bdi").forEach((n) => n.remove());
    expect(ours.textContent).not.toMatch(/\b(?:she|her|hers|he|him|his)\b/i);
    expect(container.textContent).not.toMatch(/\blive\b/i);
  });

  it("draws the scissors only for a turn the recorded run says was interrupted", () => {
    const run = altered((events) => events.map((e) => (e.type === "attempt.turn" && e.attemptId === "att_1" && e.speaker === "agent" && e.id === 14 ? { ...e, interrupted: true } : e)));
    const { container } = render(<LandingSections run={run} />);
    expect(container.querySelectorAll("[data-glyph='scissors']")).toHaveLength(1);
  });
});
```

(The last case is 2a's, unchanged: the scissors still sit in the winner's call, now inside 03. Import `plainLanguageViolations` from `../src/words/plain-language`; `formatDuration` and the `MonoTimer` import go. "How Twilio powers it" is the limits band's column; the hero's event list is outside `LandingSections`.)

In `web/test/hero.test.tsx`:
- "says what Covered does…": the lead becomes `When a caregiver calls in sick, Covered phones three of the right people at once and books the first one who says yes.`, the watch link is `{ name: "See a morning, start to finish" }` (both places), and add `expect(screen.getByText("Built on Twilio Voice · an AI that says it’s an AI")).toBeTruthy();` and `expect(document.body.textContent).not.toMatch(/Real phone calls/);` (spec 1619e97: no real-call claim beside a simulated run) and `expect(document.querySelector(".eyebrow")!.textContent).toBe("For home-care agencies");`.
- "says 'real run' and not 'simulated' for a recorded live run (M5)": the first expectation becomes `expect(screen.getByRole("link", { name: "See a morning, start to finish" })).toBeTruthy();` (the source now lives in the frame's source label: add `expect(screen.getByText("Real calls")).toBeTruthy();`).

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run --project web web/test/call-path.test.ts web/test/loop.test.ts web/test/landing.test.tsx web/test/hero.test.tsx`
Expected: FAIL: `plainPath` is not exported; "Failed to resolve import "../src/landing/loop""; the 2a sections and hero words are still there.

- [ ] **Step 3: Write the disclosure, the plain call path and the loop model**

```tsx
// web/src/ui/for-engineers.tsx
import type { ReactNode } from "react";
import s from "./for-engineers.module.css";

/** The engineering proof, moved not removed (spec ruling 10): closed by default, one click away. */
export function ForEngineers({ children, label = "For engineers" }: { children: ReactNode; label?: string }) {
  return (
    <details className={s.box} data-engineers="">
      <summary>{label}</summary>
      <div className={s.body}>{children}</div>
    </details>
  );
}
```

```css
/* web/src/ui/for-engineers.module.css: the one place on the landing where Geist Mono appears (spec §3.0). */
.box { border-top: 1px solid var(--line); padding-top: var(--space-3); margin-top: var(--space-6); }
.box > summary { cursor: pointer; font-size: var(--step-small); font-weight: 600; color: var(--muted); min-block-size: 2.75rem; display: flex; align-items: center; }
.body { display: grid; gap: var(--space-2); padding-block: var(--space-3); font-size: var(--step-small); overflow-wrap: anywhere; }
[data-engineers] > .body { font-family: var(--font-mono); }
:global(.ember) .box { border-top-color: var(--ember-line); }
:global(.ember) .box > summary { color: var(--on-ember-muted); }
```

Append to `web/src/landing/call-path.ts`:

```ts
const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
export const countWord = (n: number): string => WORDS[n] ?? String(n);

export interface PlainStep { key: "answer" | "ring" | "book"; title: string; what: string; lit: { at: string } | null; unlitReason: string | null; parts: PathStep[] }

/** The call path in plain words: three steps, each lit only when every one of its parts is in the run's log. */
export function plainPath(run: RecordedRun): PlainStep[] {
  const parts = callPath(run);
  const pick = (...keys: string[]) => parts.filter((p) => keys.includes(p.key));
  const n = firstWaveSize(run);
  const step = (key: PlainStep["key"], title: string, what: string, ps: PathStep[]): PlainStep => {
    const unlit = ps.find((p) => p.lit === null);
    return { key, title, what, parts: ps, lit: unlit ? null : { at: ps[ps.length - 1]!.lit!.at }, unlitReason: unlit ? unlit.unlitReason : null };
  };
  return [
    step("answer", "Covered answers the call", "The caregiver calls the agency's usual number. Covered picks up, finds the shift and checks it before doing anything.", pick("twiml", "relay", "llm")),
    step("ring", n > 0 ? `Calls ${countWord(n)} people at once` : "Calls the right people at once", "Covered rings the best people at the same time and tells a person from a voicemail.", pick("dial", "amd")),
    step("book", "Books the first yes", "A yes is checked against your rules before anything is booked. Nobody is ever booked twice.", pick("tool", "booking")),
  ];
}
```

```ts
// web/src/landing/loop.ts
import { foldEvents } from "@shared/board-reducer";
import type { EventType } from "@shared/events";
import type { RecordedRun } from "@shared/recorded-run";
import type { StateLook } from "../ui/state-words";
import { clockTime } from "../lib/format";
import { humanDuration, notCalledLine } from "../words/vocabulary";
import { countWord, firstWaveSize } from "./call-path";
import { frameCast, heroFrame, NOT_CALLED } from "./hero-frame";

// Spec §3.4: the loop. Pure, and computed from the recorded run only (2a P14): change the run and every number follows.

export const LOOP_STOPS = [
  { n: "01", key: "hears", title: "Hears" },
  { n: "02", key: "chooses", title: "Chooses" },
  { n: "03", key: "calls", title: "Calls" },
  { n: "04", key: "books", title: "Books and tells" },
] as const satisfies readonly { n: string; key: string; title: string }[];

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export interface ProofFacts { big: { lead: string; value: string } | null; facts: string[] }

/** The dark band's numbers (ruling B18): the time to cover from the receipt, and three counts the run recorded. */
export function proofFacts(run: RecordedRun): ProofFacts {
  const b = foldEvents(run.events);
  const checked = b.candidates.length + b.excluded.length + b.needsApproval.length;
  return {
    big: b.receipt ? { lead: "Covered in", value: humanDuration(b.receipt.timeToFillMs) } : null,
    facts: [
      `${count(b.lanes.length, "person", "people")} called`,
      `${count(checked, "person", "people")} checked against your rules`,
      `${count(firstWaveSize(run), "call", "calls")} at once`,
    ],
  };
}

export interface Vignette { quote: { who: string; text: string; voice: "human" | "product" } | null; chip: StateLook }

/**
 * Spec §3.5 gallery: each loop stop is one quoted line plus one outcome chip, both read from the run. 01 quotes Covered's
 * reply to the caller (the run holds no words the caller said, ruling B20); 02 a person not called, as Covered wrote it;
 * 03 the yes in the winner's own words (the one serif); 04 the line planned for the family. No line, no quote.
 */
export function vignette(run: RecordedRun, key: (typeof LOOP_STOPS)[number]["key"]): Vignette {
  const b = foldEvents(run.events);
  const end = heroFrame(b, frameCast(b));
  const caller = b.callout?.firstName ?? "the caregiver";
  switch (key) {
    case "hears":
      return {
        quote: b.callerHears ? { who: `Covered, to ${caller}`, text: b.callerHears.text, voice: "product" } : null,
        chip: { word: end.caller?.line ?? "The call-out", glyph: "phone", tone: "quiet" },
      };
    case "chooses": {
      const x = b.excluded[0];
      return {
        quote: x ? { who: "Not called", text: notCalledLine(x.firstName, x.reason), voice: "product" } : null,
        chip: { word: `${count(b.candidates.length + b.excluded.length + b.needsApproval.length, "person", "people")} checked`, glyph: "check", tone: "quiet" },
      };
    }
    case "calls": {
      const winner = b.lanes.find((l) => l.attemptId === b.receipt?.attemptId) ?? b.lanes.find((l) => l.wave === 1 && l.rank === 1);
      const said = run.events.flatMap((e) => (e.type === "attempt.turn" && e.attemptId === winner?.attemptId && e.speaker === "person" ? [e.text] : []));
      const look = end.people.find((p) => p.key === winner?.attemptId);
      return {
        quote: winner && said.length > 0 ? { who: winner.firstName, text: said.at(-1)!, voice: "human" } : null,
        chip: look ? { word: look.word, glyph: look.glyph, tone: look.tone } : NOT_CALLED,
      };
    }
    case "books": {
      const filled = run.events.find((e) => e.type === "shift.filled");
      const family = b.followups.find((f) => f.kind === "family");
      if (!b.receipt || !filled) return { quote: null, chip: { word: "Nothing booked", glyph: "dash", tone: "quiet" } };
      return {
        quote: family ? { who: `To ${family.to}`, text: family.line, voice: "product" } : null,
        chip: { word: `Booked at ${clockTime(filled.at, b.tz, { seconds: true })}`, glyph: "check", tone: "good" },
      };
    }
  }
}

export interface CallStep { key: string; name: string; reason: string | null; words: StateLook[] }

/** Each first-call person's words in the order the run said them: the frame's words, one per change, no repeats. */
export function callSteps(run: RecordedRun): CallStep[] {
  const cast = frameCast(foldEvents(run.events));
  const seen = cast.people.map((): StateLook[] => []);
  for (let i = 1; i <= run.events.length; i++) {
    heroFrame(foldEvents(run.events.slice(0, i)), cast).people.forEach((p, k) => {
      const list = seen[k]!;
      if (p.word !== NOT_CALLED.word && list.at(-1)?.word !== p.word) list.push({ word: p.word, glyph: p.glyph, tone: p.tone });
    });
  }
  return cast.people.map((p, k) => ({ key: p.attemptId, name: p.firstName, reason: p.reason, words: seen[k]! }));
}

export interface ComparisonRow { job: string; answering: string; scheduling: string; covered: string; proof: EventType }

/**
 * "Why Covered" (ruling B23). The other two columns describe a kind of tool, fairly, and name no product. Each Covered
 * cell carries the event type that proves this build does it, and a row the run cannot prove is left out.
 */
export function comparison(run: RecordedRun): ComparisonRow[] {
  const n = firstWaveSize(run);
  const rows: ComparisonRow[] = [
    { job: "Take the call-out", answering: "Takes a message", scheduling: "Waits until someone opens it", covered: "Answers and finds the shift", proof: "campaign.created" },
    { job: "Choose who to call", answering: "Not part of the job", scheduling: "Shows a list for a person to work through", covered: "Checks everyone against your rules first", proof: "campaign.ranked" },
    { job: "Call the replacements", answering: "Not part of the job", scheduling: "Sends texts or app alerts", covered: n > 0 ? `Phones ${countWord(n)} people at once` : "Phones the right people at once", proof: "attempt.dialing" },
    { job: "Book the shift", answering: "Not part of the job", scheduling: "A person books it by hand", covered: "Books the first yes, never twice", proof: "shift.filled" },
    { job: "Tell everyone who needs to know", answering: "Passes the message on", scheduling: "Sends a notice", covered: "Plans a call to the family and to the caller", proof: "followup.planned" },
  ];
  const have = new Set(run.events.map((e) => e.type));
  return rows.filter((r) => have.has(r.proof));
}

/** Built for: the four people a call-out touches. Each line is something this build does (2a W10). */
export const BUILT_FOR = [
  { key: "owner", who: "Agency owners", line: "Shifts are covered under the rules you set, before the morning starts." },
  { key: "scheduler", who: "Schedulers", line: "One Board shows every call as it happens. You can step in at any point." },
  { key: "caregiver", who: "Caregivers", line: "One short call that says it is an AI and asks one question: can you take the shift?" },
  { key: "family", who: "Families", line: "A call saying who is coming. Never why the regular caregiver is off." },
] as const;
```

(`"Take th
- [ ] **Step 4: The hero's words (spec §3.3, ruling B14)**

In `web/src/landing/hero.tsx`'s `Hero` (Task 8's layout), replace the lead, the actions and the live slot with:

```tsx
          <p className={s.lead}>{firstWaveSize(run) > 0
            ? `When a caregiver calls in sick, Covered phones ${countWord(firstWaveSize(run))} of the right people at once and books the first one who says yes.`
            : "When a caregiver calls in sick, Covered phones the right people at once and books the first one who says yes."}</p>
          <div className={s.actions}>
            <PillLink href={paths.replay(run.campaignId)} glyph="play">See a morning, start to finish</PillLink>
            <DisabledPill reason="Opens once Covered has a public phone number.">Take the call yourself</DisabledPill>
          </div>
          {/* Spec §3.3 item 5 (1619e97): claims only what is built. "Real phone calls over Twilio" replaces it only after an owner-approved real run. */}
          <p className={s.honest}>{"Built on Twilio Voice · an AI that says it’s an AI"}</p>
          <div className={s.live}>{liveLine}</div>
```

(import `countWord, firstWaveSize` from `./call-path`; `const sim` in `Hero` is now unused there: delete it. The promise "It never books anyone your rules exclude…" lives in the limits band.) Add to `hero.module.css`:

```css
.honest {
  font-size: var(--step-small);
  color: var(--muted);
}
```

- [ ] **Step 5: Rewrite the sections as the loop**

Where today's sections go (nothing is deleted):

| 2a section | Goes to |
|---|---|
| 01 One call-out (mini Board, transcript, family call, timer) | mini Board → 04's receipt; transcript → 03; family line → 04's "The family"; the frozen MonoTimer → the proof band's big number; "Open the replay" → the closing CTA |
| 02 How it works (four steps) | the loop intro and the headings of 01–04; the step-2 counts → 02 and the proof band |
| 03 Your rules (excluded, proposals) | 02 Chooses |
| 04 No real runs yet | the limits band, "What this page is" |
| 05 The call path | the limits band, "How Twilio powers it" (`plainPath`, with each part in "How Twilio does it") |
| 06 Proof and limits | the limits band, "What this page is" |

`web/src/landing/sections.tsx` becomes:

```tsx
import { foldEvents } from "@shared/board-reducer";
import type { RecordedRun } from "@shared/recorded-run";
import { paths } from "@shared/routes";
import type { ReactNode } from "react";
import { RosterStrip } from "../board/roster-strip";
import { RULE_LABEL } from "../board/words";
import { clockTime, cx } from "../lib/format";
import { Link } from "../router";
import { Avatar } from "../ui/avatar";
import { ForEngineers } from "../ui/for-engineers";
import { Glyph } from "../ui/glyph";
import { DisabledPill, PillLink } from "../ui/pill";
import { SourceLabel } from "../ui/source-label";
import { REASON_WORD } from "../ui/state-words";
import { cleanUntrusted, UntrustedText } from "../ui/untrusted-text";
import { notCalledLine, plainReason } from "../words/vocabulary";
import { callPath, countWord, plainPath } from "./call-path";
import { frameCast, heroFrame } from "./hero-frame";
import { BUILT_FOR, callSteps, comparison, LOOP_STOPS, proofFacts, vignette, type Vignette as VignetteData } from "./loop";
import s from "./sections.module.css";

function Section({ id, eyebrow, title, accent, lead, tone, className, children }: {
  id: string; eyebrow?: string; title: string; accent?: string; lead?: ReactNode; tone?: "wash" | "ember"; className?: string; children: ReactNode;
}) {
  return (
    <section className={cx(s.section, tone === "wash" && s.wash, tone === "ember" && "ember", className)} id={id} aria-labelledby={`${id}-h`}>
      <div className="frame">
        <div className={s.head}>
          {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
          <h2 id={`${id}-h`}>{title}{accent ? <>{" "}<span className="accent">{accent}</span></> : null}</h2>
          {lead ? <p className={s.lead}>{lead}</p> : null}
        </div>
        {children}
      </div>
    </section>
  );
}

/** A name from the run, cleaned like any outside text, for the places where it is part of a sentence. */
const nameOf = (name: string | undefined, fallback: string) => (name ? cleanUntrusted(name, 40) : fallback);

/**
 * Spec §3.4: the loop, drawn from the recorded run (ruling W10: nothing here is invented). Every number, time and name
 * is computed from the run's events (P14). Nothing reads the window, a media query or the clock, so the server's
 * markup is the client's first render. Engineer words live only inside ForEngineers (ruling 10).
 */
/** Spec §3.5 gallery: one quoted line from the run plus one outcome chip. No line in the run, no quote: never a typed one. */
function Vignette({ v, k }: { v: VignetteData; k: string }) {
  return (
    <figure className={s.vignette} data-vignette={k}>
      {v.quote ? (
        <>
          <q><UntrustedText text={v.quote.text} max={160} voice={v.quote.voice} /></q>
          <figcaption><UntrustedText text={v.quote.who} max={60} /></figcaption>
        </>
      ) : null}
      <p className={s.chip} data-chip="" data-tone={v.chip.tone}><Glyph name={v.chip.glyph} size={14} />{v.chip.word}</p>
    </figure>
  );
}

export function LandingSections({ run }: { run: RecordedRun }) {
  const b = foldEvents(run.events);
  const sim = run.source === "sim";
  const runWord = sim ? "simulated" : "recorded";
  const cast = frameCast(b);
  const end = heroFrame(b, cast);
  const caller = nameOf(b.callout?.firstName, "A caregiver");
  const clock = (iso: string) => clockTime(iso, b.tz);
  const winner = b.lanes.find((l) => l.attemptId === b.receipt?.attemptId) ?? b.lanes.find((l) => l.wave === 1 && l.rank === 1);
  const winnerName = nameOf(winner?.firstName, "the caregiver");
  // The whole call, not just the last three turns: the card is the transcript.
  const turns = run.events.flatMap((e) => (e.type === "attempt.turn" && e.attemptId === winner?.attemptId ? [e] : []));
  const chosen = b.lanes.filter((l) => l.wave === 1).sort((x, y) => x.rank - y.rank).slice(0, 3)
    .map((l) => ({ l, c: b.candidates.find((c) => c.caregiverId === l.caregiverId) }));
  const family = b.followups.find((f) => f.kind === "family");
  const callback = b.followups.find((f) => f.kind === "callback");
  const others = end.people.filter((p) => p.state !== "covered");
  const filled = run.events.find((e) => e.type === "shift.filled");
  const proof = proofFacts(run);
  const rows = comparison(run);
  const steps = plainPath(run);

  return (
    <>
      <Section id="how-it-works" eyebrow="More than an answering service" title="Taking the message is the easy part." accent="Covered does the rest.">
        <ol className={s.loop} aria-label="What Covered does">
          {LOOP_STOPS.map((stop, i) => (
            <li key={stop.key}>
              <a href={`#${stop.key}`}>
                <span className={s.stop} data-first={i === 0 ? "true" : "false"}>{stop.n}</span>
                <strong>{stop.title}</strong>
              </a>
              {i === 0 ? <p className={s.marker}>Most phone lines stop here</p> : null}
              <Vignette v={vignette(run, stop.key)} k={stop.key} />
            </li>
          ))}
        </ol>
        <ForEngineers>
          <p>{`Each stop is a group of event types in the engine's log: campaign.created; campaign.ranked; attempt.dialing to attempt.ended; shift.filled and followup.planned. This run records ${run.events.length} events.`}</p>
        </ForEngineers>
      </Section>

      <Section id="hears" eyebrow="01 Hears" title="It hears who is out, and which shift." lead={`What Covered recorded when ${caller} called.`}>
        <div className={s.split}>
          <dl className={cx(s.card, s.recorded)}>
            <dt>Who</dt><dd><UntrustedText text={caller} max={40} /></dd>
            <dt>Why</dt><dd>{b.callout ? REASON_WORD[b.callout.reason] : "Not recorded"}</dd>
            <dt>Shift</dt><dd>{end.shift ? <UntrustedText text={end.shift.title} max={120} /> : "Not recorded"}</dd>
            <dt>When</dt><dd>{b.openedAt ? clock(b.openedAt) : "Not recorded"}</dd>
          </dl>
          <div className={s.card}>
            <h3>{`${caller} hears`}</h3>
            {/* Covered's words, so the product voice (ruling B15); a caller's own lines appear only when a run records them (B20). */}
            {b.callerHears ? <p className={s.said}><UntrustedText text={b.callerHears.text} max={200} /></p> : <p className={s.quiet}>{`Covered's reply to ${caller} is not in this run.`}</p>}
          </div>
        </div>
        <ForEngineers>
          <p>{`campaign.created · callout.reason ${b.callout?.reason ?? "none"} · ${b.openedAt ? clockTime(b.openedAt, b.tz, { seconds: true }) : "no time"}`}</p>
          {b.callerHears ? <p>{`callout.update · ${clockTime(b.callerHears.at, b.tz, { seconds: true })}`}</p> : null}
        </ForEngineers>
      </Section>

      <Section id="chooses" eyebrow="02 Chooses" title="It checks everyone against your rules." lead="The server checks every rule before anyone is called or booked. The AI can't skip one." tone="wash">
        <div className={s.split}>
          <div className={s.card}>
            <h3>Why these people</h3>
            <ol className={s.people}>
              {chosen.map(({ l, c }) => (
                <li key={l.attemptId}>
                  <Avatar name={l.firstName} />
                  <span><strong><UntrustedText text={l.firstName} max={40} /></strong>
                    <UntrustedText className={s.reason} text={(c?.reasons ?? []).map(plainReason).join(" · ")} max={160} /></span>
                </li>
              ))}
            </ol>
          </div>
          <div className={s.card}>
            {b.excluded.length > 0 ? (
              <>
                <h3>{`Not called (${b.excluded.length})`}</h3>
                <ul className={s.lines} aria-label="Not called under your rules">
                  {b.excluded.map((e) => <li key={e.caregiverId}><UntrustedText text={notCalledLine(e.firstName, e.reason)} max={120} /></li>)}
                </ul>
              </>
            ) : <p className={s.quiet}>Nobody was ruled out in this run.</p>}
            {b.needsApproval.length > 0 ? (
              <>
                <h3>Needs your OK first</h3>
                <ul className={s.lines}>
                  {b.needsApproval.map((p) => <li key={p.caregiverId}><UntrustedText text={notCalledLine(p.firstName, p.reasons.join(", "))} max={120} /></li>)}
                </ul>
              </>
            ) : null}
            {b.proposals.map((p) => (
              <p className={s.proposal} key={p.proposalId}>
                {`Suggested after ${nameOf(p.firstName, "a caregiver")}'s call. Covered won't use it until you confirm it: `}
                <UntrustedText text={p.sentence} max={200} />
              </p>
            ))}
          </div>
        </div>
        <ForEngineers>
          <p>{`Rule types: ${[...new Set(b.excluded.map((e) => `${e.rule} (${RULE_LABEL[e.rule] ?? "Rule"})`))].join(", ") || "none"}. Rules version ${b.rulesVersion ?? "unknown"}.`}</p>
          <p>Ranking scores continuity with the client, distance and hours this week.</p>
        </ForEngineers>
      </Section>

      <Section id="calls" eyebrow="03 Calls" title={cast.people.length > 0 ? `It calls ${cast.people.length === 1 ? "one person" : `${countWord(cast.people.length)} people`} at once.` : "It calls the right people at once."} accent="The first yes wins.">
        <ol className={s.calls} aria-label="The calls in this run">
          {callSteps(run).map((c) => (
            <li key={c.key} className={s.card} aria-label={`${cleanUntrusted(c.name, 40)}'s call`}>
              <p className={s.person}><Avatar name={c.name} tone={c.words.at(-1)?.tone ?? "quiet"} />
                <span><strong><UntrustedText text={c.name} max={40} /></strong>{c.reason ? <UntrustedText className={s.reason} text={c.reason} max={60} /> : null}</span></p>
              <ol className={s.words}>
                {c.words.map((w, i) => <li key={i} className={s.word} data-tone={w.tone}><Glyph name={w.glyph} size={14} />{w.word}</li>)}
              </ol>
            </li>
          ))}
        </ol>
        <article className={cx(s.card, s.transcript)} aria-labelledby="calls-transcript">
          <h3 id="calls-transcript">{`What ${winnerName} heard and said`}</h3>
          {turns.length > 0 ? (
            <ol className={s.turns}>
              {turns.map((t) => (
                <li key={t.id} data-speaker={t.speaker}>
                  <span className={s.who}>{t.speaker === "agent" ? "Covered" : winnerName}</span>
                  <UntrustedText text={t.text} max={200} voice={t.speaker === "person" ? "human" : "product"} />
                  {t.interrupted ? <span className={s.cut}><Glyph name="scissors" size={12} />interrupted</span> : null}
                </li>
              ))}
            </ol>
          ) : <p className={s.quiet}>No call was placed in this run.</p>}
        </article>
        <ForEngineers>
          {callPath(run).filter((p) => ["dial", "amd", "tool"].includes(p.key)).map((p) => (
            <p key={p.key}>{`${p.name} · ${p.lit ? `${p.lit.detail} · ${p.lit.at}` : p.unlitReason}`}</p>
          ))}
        </ForEngineers>
      </Section>

      <Section id="books" eyebrow="04 Books and tells" title="The first yes is booked. Nobody is booked twice." tone="wash">
        <div className={s.split}>
          <div className={s.card}>
            {b.receipt && b.shift ? (
              <p className={s.receipt}>
                <strong>{`${nameOf(b.receipt.firstName, "A caregiver")} is covering ${nameOf(b.shift?.clientName, "the client")}`}</strong>
                <span>{`${clock(b.shift.startAt)}–${clock(b.shift.endAt)}`}</span>
                {filled ? <span>{`Booked at ${clockTime(filled.at, b.tz, { seconds: true })}`}</span> : null}
              </p>
            ) : <p className={s.quiet}>Nothing was booked in this run.</p>}
            <RosterStrip board={b} compact />
          </div>
          <ul className={s.tells} aria-label="Who hears back">
            {b.receipt ? (
              <>
                <li className={s.card}>
                  <h3>The family</h3>
                  {family ? <p>{`Covered will tell ${nameOf(family.to, "the family")}: `}<UntrustedText text={family.line} max={200} /></p> : <p className={s.quiet}>No family call is planned in this run.</p>}
                  <p className={s.reason}>{`The family hears who is coming, never why ${caller} is off.`}</p>
                </li>
                <li className={s.card}>
                  <h3>The others</h3>
                  <ul className={s.lines}>{others.map((p) => <li key={p.key}><UntrustedText text={`${p.name}: ${p.word}`} max={80} /></li>)}</ul>
                </li>
                <li className={s.card}>
                  <h3><UntrustedText text={caller} max={40} /></h3>
                  {callback ? <p>{`Covered will call ${caller} back: `}<UntrustedText text={callback.line} max={200} /></p> : <p className={s.quiet}>{`No call back to ${caller} is planned in this run.`}</p>}
                </li>
              </>
            ) : null}
          </ul>
        </div>
        <ForEngineers>
          <p>{filled && filled.type === "shift.filled" ? `shift.filled · booking ${filled.bookingId} · ${clockTime(filled.at, b.tz, { seconds: true })}` : "No shift.filled event in this run."}</p>
          <p>One compare-and-set on the shift row: the first yes wins and nobody is double-booked.</p>
        </ForEngineers>
      </Section>

      <Section id="proof" eyebrow="In this run" title="Every number here comes from the run." tone="ember">
        <SourceLabel source={sim ? "sim" : "live"} className={s.source} />
        {proof.big ? <p className={s.big} data-proof=""><span>{proof.big.lead}</span> <strong>{proof.big.value}</strong></p> : <p>This run has no booking, so there is no time to show.</p>}
        <ul className={s.facts}>{proof.facts.map((f) => <li key={f}>{f}</li>)}</ul>
        <ForEngineers>
          <p>{b.receipt ? `timeToFillMs ${b.receipt.timeToFillMs}, from campaign.created to shift.filled.` : "No receipt in this run."}</p>
          <p>{`People checked = candidates ${b.candidates.length} + excluded ${b.excluded.length} + needsApproval ${b.needsApproval.length}.`}</p>
        </ForEngineers>
      </Section>

      <Section id="why-covered" eyebrow="Why Covered" title="Other tools take the message." accent="Covered covers the shift." tone="wash">
        <table className={s.compare} role="table">
          <caption className="sr-only">Covered compared with an answering service and scheduling software</caption>
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">What has to happen</th>
              <th scope="col" role="columnheader">Answering service</th>
              <th scope="col" role="columnheader">Scheduling software</th>
              <th scope="col" role="columnheader" data-ours="">Covered</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {rows.map((r) => (
              <tr key={r.proof} role="row">
                <th scope="row" role="rowheader">{r.job}</th>
                <td role="cell" data-label="Answering service">{r.answering}</td>
                <td role="cell" data-label="Scheduling software">{r.scheduling}</td>
                <td role="cell" data-label="Covered" data-ours="" data-proof={r.proof}>{r.covered}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <ForEngineers>
          <p>{`Each Covered cell is proved by an event type this run holds: ${rows.map((r) => r.proof).join(", ")}.`}</p>
        </ForEngineers>
      </Section>

      <Section id="built-for" eyebrow="Built for" title="Everyone a call-out touches.">
        <ul className={s.built}>
          {BUILT_FOR.map((x) => <li key={x.key} className={s.card}><h3>{x.who}</h3><p>{x.line}</p></li>)}
        </ul>
        <ForEngineers>
          <p>Owners and schedulers sign in with passkeys. Caregivers and families are only phoned: they never get an account.</p>
        </ForEngineers>
      </Section>

      <Section id="limits" eyebrow="Proof and limits" title="What Covered won't do, and what this page is." tone="ember">
        <div className={s.limits}>
          <div>
            <h3 id="limits-wont">What Covered won't do</h3>
            <ul className={s.wont} aria-labelledby="limits-wont">
              {[
                "It never books anyone your rules exclude. You can step in at any point.",
                "It never hides that it is an AI: every call says so.",
                "It never tells the family why a caregiver is off.",
              ].map((line) => <li key={line}><span className={s.cross}><Glyph name="cross" size={14} /></span>{line}</li>)}
            </ul>
          </div>
          <div>
            <h3>How Twilio powers it</h3>
            <p className={s.lead}>{`Each step lights up only when this run's log shows it.${sim ? " A simulated run has no phone calls." : ""}`}</p>
            <ol className={s.path}>
              {steps.map((p) => (
                <li key={p.key} data-lit={p.lit ? "true" : "false"}>
                  <Glyph name={p.lit ? "check" : "dash"} />
                  <span>
                    <strong>{p.title}</strong> {p.what}
                    <span className={s.evidence}>{p.lit ? `Seen in this run at ${p.lit.at}` : p.unlitReason}</span>
                  </span>
                  <ForEngineers label="How Twilio does it">
                    {p.parts.map((part) => <p key={part.key}><strong>{part.name}</strong>{` · ${part.what} · `}{part.lit ? `${part.lit.detail} · ${part.lit.at}` : part.unlitReason}</p>)}
                  </ForEngineers>
                </li>
              ))}
            </ol>
          </div>
          <div>
            <h3>What this page is</h3>
            <ul aria-label="Limits">
              <li>{`No run on this site was recorded from real calls. The one run here is ${runWord}, and it says so.`}</li>
              <li>{sim ? "The run above is simulated: the caregivers are AI playing a part, the phone calls are pretend and no phone rang." : "The run above is a recording of real calls."}</li>
              <li>{"Every name, time and quote in the run cards comes from the engine's event log, exported by a script, never typed by hand."}</li>
              <li>Not on this site yet: a recorded run of real calls, taking the call yourself, the rules page, the morning report and call logs.</li>
              <li>No trackers. One cookie, only when staff sign in. Fonts are served from this site under the SIL Open Font License.</li>
              <li>Service health and spend are on the <Link href={paths.status()}>status page</Link>, with real values or none.</li>
            </ul>
          </div>
        </div>
        <ForEngineers>
          <p>{`Parts named in the call path: ${callPath(run).map((p) => p.name).join(", ")}. Campaign ${run.campaignId}, ${run.events.length} events, folded by src/shared/board-reducer.ts.`}</p>
        </ForEngineers>
      </Section>

      <Section id="start" className={s.closing} title="Watch a call-out get covered." lead={`The ${runWord} run above, from ${caller}'s call to the booking, at the pace it happened.`}>
        <div className={s.actions}>
          <PillLink href={paths.replay(run.campaignId)} glyph="play">See a morning, start to finish</PillLink>
          <DisabledPill reason="Opens once Covered has a public phone number.">Take the call yourself</DisabledPill>
        </div>
      </Section>
    </>
  );
}
```

(If Task 6 worded the cookie line differently, use Task 6's exact sentence: it is the same fact as the footer's (B7). The ForEngineers in 01 prints the reason code, which is a rule-like word: it sits inside the disclosure, where engineer words are allowed.)

`web/src/landing/sections.module.css` becomes:

```css
/* The §3.4 loop on the light canvas (spec §3.0). Colours from tokens only; motion: none here. */
.section { padding-block: var(--space-10); }
@media (min-width: 64rem) { .section { padding-block: var(--space-11); } }
.wash { background: var(--sunrise-wash); }
.head { display: grid; gap: var(--space-3); justify-items: start; max-width: 46rem; margin-block-end: var(--space-7); }
.lead { font-size: var(--step-lead); color: var(--muted); max-width: 40rem; }
:global(.ember) .lead { color: var(--on-ember-muted); }
.quiet { color: var(--muted); }
.reason { display: block; font-size: var(--step-small); color: var(--muted); }

/* Cards: white, 16 px, a hairline (spec §3.0). */
.card {
  display: grid;
  gap: var(--space-3);
  align-content: start;
  padding: var(--space-6);
  border: 1px solid var(--line);
  border-radius: var(--radius-card);
  background: var(--surface);
  color: var(--ink);
}
.split { display: grid; gap: var(--space-5); }
@media (min-width: 64rem) { .split { grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; } }

/* Loop intro */
.loop { list-style: none; padding: 0; display: grid; gap: var(--space-4); }
@media (min-width: 48rem) { .loop { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
.loop li { display: grid; gap: var(--space-3); align-content: start; }
.loop a {
  display: grid;
  gap: var(--space-3);
  justify-items: start;
  padding: var(--space-5);
  border: 1px solid var(--line);
  border-radius: var(--radius-card);
  background: var(--surface);
  color: var(--ink);
  text-decoration: none;
  font-size: var(--step-title);
}
.stop {
  display: inline-grid;
  place-items: center;
  inline-size: 2.75rem;
  block-size: 2.75rem;
  border-radius: var(--radius-pill);
  background: var(--sunrise);
  color: var(--on-sunrise);
  font-size: var(--step-body);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
/* Stop 01 is where most phone lines stop: ink, like the marker under it. */
.stop[data-first="true"] { background: var(--ink); color: var(--on-ink); }
.marker {
  justify-self: start;
  padding: var(--space-1) var(--space-3);
  border-radius: var(--radius-pill);
  background: var(--ink);
  color: var(--on-ink);
  font-size: var(--step-small);
  font-weight: 600;
}

/* 01 Hears */
.recorded { grid-template-columns: max-content minmax(0, 1fr); column-gap: var(--space-5); }
.recorded dt { color: var(--muted); }
.said { font-size: var(--step-lead); }

/* 02 Chooses */
.people, .lines { list-style: none; padding: 0; display: grid; gap: var(--space-3); }
.people li { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: var(--space-3); align-items: center; }
.proposal { padding-inline-start: var(--space-4); border-left: 3px solid var(--line-strong); }

/* 03 Calls */
.calls { list-style: none; padding: 0; display: grid; gap: var(--space-4); margin-block-end: var(--space-5); }
@media (min-width: 64rem) { .calls { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
.person { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: var(--space-3); align-items: center; }
.words { list-style: none; padding: 0; display: flex; flex-wrap: wrap; gap: var(--space-2); }
.word {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  min-block-size: 1.75rem;
  padding-inline: var(--space-3);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-pill);
  background: var(--surface);
  font-size: var(--step-small);
  font-weight: 600;
}
/* Green and red are the only state colours; orange never is (spec §3.0, ruling B16). */
.word[data-tone="live"] { border-color: var(--ink); }
.word[data-tone="wait"] { border-style: dashed; border-color: var(--ink); }
.word[data-tone="good"] { background: var(--covered); border-color: var(--covered); color: var(--on-covered); }
.word[data-tone="bad"] { border-color: var(--alert); color: var(--alert); }
.word[data-tone="quiet"] { color: var(--muted); }
.turns { list-style: none; padding: 0; display: grid; gap: var(--space-3); }
.turns li { display: grid; gap: var(--space-1); }
.who { font-size: var(--step-small); color: var(--muted); }
.cut { display: inline-flex; align-items: center; gap: var(--space-1); font-size: var(--step-small); color: var(--muted); }

/* 04 Books and tells */
.receipt { display: grid; gap: var(--space-1); }
.receipt strong { font-size: var(--step-title); color: var(--covered); }
.tells { list-style: none; padding: 0; display: grid; gap: var(--space-4); }

/* The ember proof band: one big number (spec §3.0). */
.source { justify-self: start; font-weight: 600; }
.big { display: grid; gap: var(--space-2); margin-block: var(--space-5); }
.big span { font-size: var(--step-lead); color: var(--on-ember-muted); }
.big strong { font-size: clamp(3rem, 2rem + 4vw, 5.5rem); line-height: 1; letter-spacing: -0.04em; font-variant-numeric: tabular-nums; }
.facts { list-style: none; padding: 0; display: flex; flex-wrap: wrap; gap: var(--space-3) var(--space-7); font-size: var(--step-lead); }
.facts li { padding-inline-start: var(--space-3); border-inline-start: 2px solid var(--ember-accent); }

/* Why Covered: a real table; stacked on phones, keeping its roles. */
.compare { inline-size: 100%; border-collapse: separate; border-spacing: 0; border: 1px solid var(--line); border-radius: var(--radius-card); background: var(--surface); margin-block-start: var(--space-3); }
.compare th, .compare td { padding: var(--space-4); text-align: start; vertical-align: top; border-block-end: 1px solid var(--line); }
.compare thead th { font-size: var(--step-small); color: var(--muted); }
/* Spec §3.5 gallery: Covered's column is filled, and raised: it stands a step above the table's top edge. */
.compare [data-ours] { background: var(--sunrise); color: var(--on-sunrise); font-weight: 600; position: relative; }
.compare thead [data-ours] { color: var(--on-sunrise); border-start-start-radius: var(--radius-card); border-start-end-radius: var(--radius-card); box-shadow: 0 calc(-1 * var(--space-3)) 0 0 var(--sunrise); }
.compare tbody tr:last-child [data-ours] { box-shadow: 0 var(--space-3) 0 0 var(--sunrise); border-end-start-radius: var(--radius-card); border-end-end-radius: var(--radius-card); }
@media (max-width: 47.99rem) {
  .compare thead { position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%); }
  .compare tbody, .compare tr, .compare th, .compare td { display: block; }
  .compare td::before { content: attr(data-label); display: block; font-size: var(--step-small); font-weight: 400; color: var(--muted); }
  .compare td[data-ours]::before { color: var(--on-sunrise); }
}

/* Built for */
.built { list-style: none; padding: 0; display: grid; gap: var(--space-4); }
@media (min-width: 48rem) { .built { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (min-width: 80rem) { .built { grid-template-columns: repeat(4, minmax(0, 1fr)); } }

/* The ember limits band */
.limits { display: grid; gap: var(--space-7); }
@media (min-width: 64rem) { .limits { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
.limits > div { display: grid; gap: var(--space-3); align-content: start; }
.limits ul { display: grid; gap: var(--space-3); padding-inline-start: var(--space-5); }
/* Spec §3.5 gallery: equal rows, each with a ✕ in ink. Ink on a white disc: bare ink on the ember band would not read,
   and red is kept for "needs you". */
.limits .wont { list-style: none; padding: 0; }
.wont { grid-auto-rows: 1fr; }
.wont li { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: var(--space-3); align-items: start; }
.cross { display: grid; place-items: center; inline-size: 1.5rem; block-size: 1.5rem; border-radius: 50%; background: var(--on-ember); color: var(--ink); }
/* Loop vignettes: one quoted line, one chip. */
.vignette { display: grid; gap: var(--space-2); margin: 0; }
.vignette q { quotes: "\201C" "\201D"; }
.vignette figcaption { font-size: var(--step-small); color: var(--muted); }
.chip { display: inline-flex; align-items: center; gap: var(--space-1); justify-self: start; padding: var(--space-1) var(--space-3); border: 1px solid var(--line); border-radius: var(--radius-pill); font-size: var(--step-small); }
.chip[data-tone="good"] { border-color: var(--covered); color: var(--covered); }
.limits a { color: var(--on-ember); }
.path { list-style: none; padding: 0; display: grid; gap: var(--space-4); }
.path li { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: var(--space-2) var(--space-3); }
.path li > details { grid-column: 2; }
.path svg { color: var(--on-ember); }
.evidence { display: block; font-size: var(--step-small); color: var(--on-ember-muted); }

/* Closing call to action */
.closing .head { justify-items: center; text-align: center; margin-inline: auto; }
.actions { display: flex; flex-wrap: wrap; justify-content: center; align-items: flex-start; gap: var(--space-4); }
@media (max-width: 39.99rem) { .actions { display: grid; } }
```

(The `.path li[data-lit]` state shows as a glyph and a word, in `--on-ember`, never in an orange: `orangeStateViolations` holds.)

- [ ] **Step 6: The chrome leaves the night; the night palette goes (ruling B17)**

- `web/src/ui/site-footer.tsx`: `<footer className={cx("night", s.footer)}>` becomes `<footer className={s.footer}>` (drop the `cx` import if unused); the doc comment becomes "Light footer on `--sunken`; the credit is text only (no third-party logo, spec §2.4)."
- `web/src/ui/site-footer.module.css`: `.footer { background: var(--sunken); color: var(--ink); … }`; `.brand p`, `.col h2` and `.facts` use `color: var(--muted)`; `.col h2` drops `font-family`, `letter-spacing` and `text-transform` and becomes `font-size: var(--step-small); font-weight: 600;`; `.facts` drops `font-family` and its border is `1px solid var(--line)`.
- `web/src/ui/site-header.tsx`: `SiteHeader()` takes no props; `className={s.header}`. `web/src/ui/site-header.module.css`: delete `.night`.
- `web/src/ui/page-frame.tsx`: drop `tone` from the props and call `<SiteHeader />`. Then `grep -rn 'tone="night"\|tone="paper"' web/src` prints nothing.
- `web/src/ui/pill.module.css`, `web/src/replay/scrubber.module.css`, `web/src/ui/mono-timer.module.css`: delete every `:global(.night)` rule and the comment above the mono-timer one.
- `web/src/styles/base.css`: delete `.night`, `.night :focus-visible` and `.night .eyebrow`.
- `web/src/styles/tokens.css`: delete the night block (`--night`, `--night-raised`, `--on-night`, `--on-night-muted`, `--dawn-on-night`, `--covered-on-night`, `--alert-on-night`, `--night-line`, `--night-line-strong`, `--focus-on-night`) and its comment.
- `web/test/tokens.test.ts`: delete `NIGHT_SURFACES`, `NIGHT_TEXT`, `NIGHT_EDGES`, every `pairs(NIGHT_…)` term, the `on-night` line of the 7:1 test, and the `night` and `on-night` entries of `REPEATS`.
- `web/index.html`: `<meta name="theme-color" content="#0F1B2D" />` becomes `content="#FAF8F3"` (the page is paper now).
- `web/scripts/prerender.ts`: `BOARD_ONLY_COPY` loses `"Why these people"` (ruling B22; Task 10 adds "Technical details", "Who we're calling", "Needs you").

Then `grep -rnw "night" web/src` prints nothing, and `grep -rn "var(--night\|var(--on-night\|-on-night)" web/src` prints nothing.

- [ ] **Step 7: Update the e2e words and run everything**

`web/e2e/keyboard.spec.ts`: the link name `Watch the simulated run` becomes `See a morning, start to finish`.

`web/e2e/no-js.spec.ts`: the numbered-section line becomes

```ts
  for (const n of ["01 Hears", "02 Chooses", "03 Calls", "04 Books and tells"]) await expect(page.getByText(n, { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("table")).toBeVisible();
  await expect(page.locator("[data-proof]")).toHaveText("Covered in 18 seconds");
```

(The "Built on Twilio ConversationRelay" line stays: the footer's facts still say it.)

Run: `npx vitest run --project web && npm run typecheck && npm run build && npm run web:size`
Expected: PASS; landing entry still ≤ 105 kB gzip (the loop is words and CSS; `RosterStrip` was already in the entry).

- [ ] **Step 8: Commit**

```bash
git add web/src/ui/for-engineers.tsx web/src/ui/for-engineers.module.css web/src/landing web/src/ui web/src/replay/scrubber.module.css web/src/styles web/index.html web/scripts/prerender.ts web/test web/e2e/keyboard.spec.ts web/e2e/no-js.spec.ts
git commit -m "feat(web): the landing is the §3.4 loop on a light canvas; engineering proof behind For engineers; the night palette goes

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: The Board in plain words: shift card, people, Needs you, feed, Why these people, Technical details

Spec §3.5. One DOM order for every width (keyboard and screen readers read it): shift card, Needs you (when present), receipt (when covered), Who we're calling, What happened, Why these people, Technical details. At 1440 a grid places Needs you and What happened in a right column; at 768 and 390 it is one column with Needs you directly under the shift card.

**Files:**
- Create: `web/src/board/shift-card.tsx`, `web/src/board/people.tsx`, `web/src/board/people.module.css`, `web/src/board/needs-you.tsx`, `web/src/board/technical-details.tsx`
- Modify: `web/src/board/board-view.tsx`, `web/src/board/board.module.css`, `web/src/board/why-panel.tsx`, `web/src/board/receipt-card.tsx`, `web/src/board/panels.module.css`, `web/src/board/timeline.tsx` (the event rail, Step 7), `web/src/pages/board-page.tsx` (passes the approval card to NeedsYou)
- Delete: `web/src/board/lane-card.tsx`, `web/src/board/lane-card.module.css`, `web/src/board/needs-scheduler.tsx`, `web/src/board/escalation.tsx` and their tests' cases (content moves, see Step 5)
- Modify: `web/scripts/prerender.ts` (`BOARD_ONLY_COPY` gains "Technical details", "Who we're calling", "Needs you")
- Modify (spec §3.5 first line, §3.0): `web/src/board/roster-strip.module.css` (`.tick` not mono), `web/test/guards.ts` (`monoOutsideDisclosures`), `web/test/tokens.test.ts`
- Test: `web/test/board-view.test.tsx`, `web/test/board-untrusted.test.tsx`, `web/test/panels.test.tsx`, `web/test/board-css.test.ts` (new); Modify: `web/e2e/board.spec.ts`, `web/e2e/axe.spec.ts` (region names)

**Interfaces:**
- Consumes: `personLook`, `personState`, `notCalledLine`, `plainReason`, `humanDuration` (Task 1); `Avatar` (Task 6); `CrossfadeWord` (Task 8); `SourceLabel`, `RunSource` (Task 7); `ESCALATION_WORD`, `RULE_LABEL` (`board/words.ts`); `MonoTimer`, `StatusChip`, `RosterStrip`, `ReceiptCard`, `Timeline`, `CallerHears` (2a).
- Produces:
  - `ShiftCard({ board, now, source, connection })` with the page's one `h1`; `shiftStatusLine(b: BoardState): string`.
  - `saidLine(l: Lane): { text: string; at: string | null } | null` in `web/src/board/people.tsx`: the quoted words for a row and the rail.
  - **From the engine** (mini-task after engine Task 6, `src/shared/board-reducer.ts`): `Lane.decisiveLine?: string`, the caregiver's last turn text when the lane reaches its outcome (won, declined, pending approval, lost), frozen afterwards, so a yes survives `turns` keeping only the last three. Task 10 starts only once it is on the branch: check with `grep -n decisiveLine src/shared/board-reducer.ts`.
  - `People({ board, now, source, order })` where `order: "rank" | "winner-first"`; each row `li[data-state][data-key]` (`data-key` = attempt id, an attribute only).
  - `NeedsYou({ board, approval })` (returns `null` when nothing needs the scheduler, ruling B9); `holdSentence(p: PendingHold, tz: string): string`.
  - `TechnicalDetails({ board, campaignId, source })`: `<details data-technical>`; holds tool chips (P13: a simulated run shows "simulated, not timed", never a millisecond), attempt / booking / campaign ids, rules version, raw events link.
  - `BoardView({ board, now, snapping, approval, connection, source, campaignId })`.
  - `Timeline({ board, now })` and `railItems(b: BoardState): RailItem[]` (`RailItem = { kind: "event"; key; at; text } | { kind: "quote"; key; at; name; text }`): the §3.5 gallery event rail.
  - `monoOutsideDisclosures(cssText: string): string[]` in `web/test/guards.ts`: selectors that set Geist Mono outside `[data-technical]` / `[data-engineers]`.

- [ ] **Step 1: Write the failing Board tests**

Replace the 2a `BoardView` / `NeedsScheduler` cases in `web/test/board-view.test.tsx` with (keep the file's fixtures `events`, `filled`, `open`, `at`, `flagEvent`, `ruleEvent`):

```tsx
import { plainLanguageViolations } from "../src/words/plain-language";
import { holdSentence, NeedsYou } from "../src/board/needs-you";
import { shiftStatusLine } from "../src/board/shift-card";

const view = (b = filled, extra: Partial<Parameters<typeof BoardView>[0]> = {}) =>
  render(<BoardView board={b} now={at(b, 41)} snapping={false} source="sim" campaignId="cmp_demo_run" {...extra} />);
const visibleText = (root: HTMLElement) => {
  const copy = root.cloneNode(true) as HTMLElement;
  copy.querySelectorAll("[data-technical]").forEach((d) => d.remove());
  return copy.textContent ?? "";
};

describe("Board order and words (spec §3.5)", () => {
  it("reads shift card, Needs you, receipt, people, feed, why, technical details, in that order", () => {
    const { container } = view();
    const names = [...container.querySelectorAll("section[aria-label], section[aria-labelledby], details[data-technical]")].map((el) =>
      el.getAttribute("aria-label") ?? el.querySelector("h2, summary")?.textContent);
    // The demo run proposes a rule after Rosa's call, so "Needs you" is present on the covered Board.
    expect(names).toEqual(["Shift", "Needs you", "Booked: Minh for Mrs. Alvarez", "Who we're calling", "What happened", "Lan hears", "Why these people", "Technical details"]);
  });

  it("the shift card says client, time, who can't make it, the status in words, and the frozen time", () => {
    view();
    const shift = screen.getByRole("region", { name: "Shift" });
    expect(within(shift).getByRole("heading", { level: 1 }).textContent).toMatch(/^Mrs\. Alvarez · Thu 8:00 a\.m\.–12:00 p\.m\.$/);
    expect(within(shift).getByText("Lan can't make it · Called in sick")).toBeTruthy();
    expect(within(shift).getByText("Covered by Minh")).toBeTruthy();
    expect(within(shift).getByText("Covered in")).toBeTruthy();
    expect(within(shift).getByText("Simulated run")).toBeTruthy();
  });

  it("people rows: initial avatar, name, one reason, a status word, the latest line in their own voice", () => {
    view();
    const rows = within(screen.getByRole("region", { name: "Who we're calling" })).getAllByRole("listitem");
    expect(rows.map((r) => r.getAttribute("data-state"))).toEqual(["covered", "settled", "settled"]);
    expect(rows[0]!.textContent).toContain("Minh");
    expect(rows[0]!.textContent).toContain("worked with Mrs. Alvarez 6×");
    expect(rows[0]!.textContent).toContain("Covered");
    expect(rows[2]!.textContent).toContain("Couldn't make it");
    expect(rows[2]!.querySelector(".voice-human")).toBeTruthy();
  });

  it("the default view is plain; the engineer words are all inside Technical details", () => {
    const { container } = view();
    expect(plainLanguageViolations(visibleText(container))).toEqual([]);
    const tech = container.querySelector("details[data-technical]")!;
    expect(tech.hasAttribute("open")).toBe(false);
    expect(tech.textContent).toMatch(/accept_shift/);
    expect(tech.textContent).toMatch(/simulated, not timed/);
    expect(tech.textContent).not.toMatch(/\d+ ms/); // P13: a simulated run shows no millisecond, even here
    expect(tech.textContent).toMatch(/bk_/);
  });

  it("Why these people: ranked reasons, who needs your OK, and who was not called, as sentences", () => {
    view();
    const why = screen.getByRole("region", { name: "Why these people" });
    expect(within(why).getByText("Tuan: would reach 42 hours")).toBeTruthy();
    expect(within(why).getByText("Beatriz: CPR expired Nov 30")).toBeTruthy();
    expect(within(why).getByText("Chloe: already booked 8:00 a.m.–12:00 p.m.")).toBeTruthy();
  });

  it("never says Covered or booked before the receipt exists", () => {
    const yes = { ...open, status: "DIALING" as const };
    const { container } = view(yes, { now: at(yes, 15) });
    expect(visibleText(container)).not.toMatch(/\bCovered (by|in)\b|\bBooked\b/);
  });

  it("names are untrusted: a hostile name stays one line of text (Review Focus 1)", () => {
    const evil = { ...filled, lanes: filled.lanes.map((l, i) => (i === 1 ? { ...l, firstName: `‮${"x".repeat(200)}<img src=x>` } : l)) };
    const { container } = view(evil);
    expect(container.querySelector("img")).toBeNull();
    const row = within(screen.getByRole("region", { name: "Who we're calling" })).getAllByRole("listitem")[1]!;
    expect(row.textContent).not.toContain("‮");
    expect(row.querySelector("[aria-hidden='true']")!.textContent).toBe("X");
  });
});

describe("Needs you (ruling B9)", () => {
  const withStatus = (b: BoardState, status: BoardState["status"], pending: BoardState["pending"] = null): BoardState => ({ ...b, status, pending, flags: [], proposals: [] });
  it("is absent when nothing needs the scheduler", () => {
    const { container } = render(<NeedsYou board={withStatus(open, "DIALING")} />);
    expect(container.innerHTML).toBe("");
  });
  it("a hold says the deadline and what happens if nobody confirms, in words", () => {
    const held = withStatus(open, "PENDING_APPROVAL", { attemptId: "a1", caregiverId: "cg_1", firstName: "Minh", holdUntil: "2026-12-10T10:10:00.000Z", onTimeout: "keep_waiting" });
    render(<NeedsYou board={held} approval={<p>card</p>} />);
    expect(screen.getByRole("heading", { level: 2, name: "Needs you" })).toBeTruthy();
    expect(screen.getByText("Covered holds the shift for Minh until 5:10 a.m. If nobody confirms by then, Covered keeps calling.")).toBeTruthy();
    expect(holdSentence({ ...held.pending!, onTimeout: "book" }, held.tz)).toBe("Covered holds the shift for Minh until 5:10 a.m. If nobody confirms by then, Minh is booked, as your rule says.");
  });
  it("an escalation says why, and flags and suggested rules stay", () => {
    const esc = { ...withStatus(open, "ESCALATED"), escalation: { reason: "waves_exhausted" as const, at: "2026-12-10T10:05:00.000Z" }, flags: foldEvents([flagEvent(9001, "Call the family")], open).flags, proposals: foldEvents([ruleEvent(9002, "Rosa doesn't work mornings.")], open).proposals };
    render(<NeedsYou board={esc} />);
    expect(screen.getByText("Nobody could take it: everyone called said no or didn't answer.")).toBeTruthy();
    expect(screen.getByText("Call the family")).toBeTruthy();
    expect(screen.getByText(/Covered won't use it until you confirm it/)).toBeTruthy();
  });
});

describe("shiftStatusLine", () => {
  it.each([
    ["DIALING", "Calling 3 people"], ["FILLED", "Covered by Minh"], ["ESCALATED", "Needs you: nobody could take it"], ["UNFILLED", "Not covered: the shift started"],
  ] as const)("%s → %s", (status, want) => {
    const b = status === "FILLED" ? filled : { ...open, status, lanes: open.lanes.map((l) => ({ ...l, state: "ringing" as const })), escalation: status === "ESCALATED" ? { reason: "waves_exhausted" as const, at: open.openedAt! } : null };
    expect(shiftStatusLine(b)).toBe(want);
  });
});
```

```ts
// web/test/board-css.test.ts: older eyes (spec §3.1): Board body text is at least 17 px.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Board type size", () => {
  it("sets the Board's body to at least 17 px", () => {
    const css = readFileSync(new URL("../src/board/board.module.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.board\s*\{[^}]*font-size:\s*max\(var\(--step-body\),\s*1\.0625rem\)/);
  });
});
```

(Check the demo shift's weekday in its zone before pinning "Thu": `node -e "console.log(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short'}).format(new Date('2026-12-10T13:00:00Z')))"`; use what it prints.)

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run --project web web/test/board-view.test.tsx web/test/board-css.test.ts`
Expected: FAIL with "Failed to resolve import "../src/board/needs-you"".

- [ ] **Step 3: Write the shift card, people, Needs you and Technical details**

```tsx
// web/src/board/shift-card.tsx
import type { BoardState } from "@shared/board-reducer";
import { LIVE_LANE_STATES } from "@shared/board-reducer";
import type { ReactNode } from "react";
import { clockTime } from "../lib/format";
import { MonoTimer } from "../ui/mono-timer";
import { SourceLabel, type RunSource } from "../ui/source-label";
import { REASON_WORD } from "../ui/state-words";
import { StatusChip } from "../ui/status-chip";
import { cleanUntrusted, UntrustedText } from "../ui/untrusted-text";
import s from "./board.module.css";
import { RosterStrip } from "./roster-strip";
import { ESCALATION_WORD } from "./words";

const DAY = new Map<string, Intl.DateTimeFormat>();
function weekday(iso: string, tz: string): string {
  let f = DAY.get(tz);
  if (!f) { f = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }); DAY.set(tz, f); }
  return f.format(new Date(iso));
}

/** The status in words (spec §3.5): what is happening now, with names, never an engine word. */
export function shiftStatusLine(b: BoardState): string {
  switch (b.status) {
    case "CREATED": case "RANKING": return "Choosing who to call";
    case "DIALING": {
      const n = b.lanes.filter((l) => LIVE_LANE_STATES.includes(l.state)).length;
      return n > 0 ? `Calling ${n} ${n === 1 ? "person" : "people"}` : "Calling";
    }
    case "PENDING_APPROVAL": return b.pending ? `Waiting for you to confirm ${cleanUntrusted(b.pending.firstName, 40)}` : "Waiting for you to confirm";
    case "PARTIAL_PENDING": return "Part of the shift is offered; you decide";
    case "FILLED": return b.receipt ? `Covered by ${cleanUntrusted(b.receipt.firstName, 40)}` : "Covered";
    case "ESCALATED": return "Needs you: nobody could take it";
    case "HANDED_OFF": return "Handed to a person";
    case "CANCELLED": return "Called off";
    case "UNFILLED": return "Not covered: the shift started";
    default: {
      const unreachable: never = b.status;
      return unreachable;
    }
  }
}

/** The shift card: the page's one h1. "Covered by …" appears only with the receipt (it is shiftStatusLine's FILLED case). */
export function ShiftCard({ board, now, source, connection }: { board: BoardState; now: Date; source: RunSource; connection?: ReactNode }) {
  const covered = board.status === "FILLED" && board.receipt !== null;
  const sh = board.shift;
  return (
    <section className={s.shift} aria-label="Shift" data-state={board.status}>
      <p className={s.meta}><SourceLabel source={source} className={s.sourceTag} />{connection}</p>
      <h1>
        {sh ? <><UntrustedText text={sh.clientName} max={60} />{` · ${weekday(sh.startAt, board.tz)} ${clockTime(sh.startAt, board.tz)}–${clockTime(sh.endAt, board.tz)}`}</> : "Shift"}
      </h1>
      {board.callout ? <p className={s.callout}><UntrustedText text={board.callout.firstName} max={40} />{` can't make it · ${REASON_WORD[board.callout.reason]}`}</p> : null}
      <p className={s.statusLine}><StatusChip status={board.status} /><span>{shiftStatusLine(board)}</span></p>
      <MonoTimer board={board} now={now} />
      <p className={s.stamp} data-state={covered ? "shown" : "hidden"}>
        {covered ? <>Covered by <UntrustedText text={board.receipt!.firstName} max={40} /></> : null}
      </p>
      {board.escalateAt && !covered && board.status !== "ESCALATED" && !["CANCELLED", "UNFILLED", "HANDED_OFF"].includes(board.status) ? (
        <p className={s.deadline}>{`If nobody says yes by ${clockTime(board.escalateAt, board.tz)}, Covered calls you.`}</p>
      ) : board.status === "ESCALATED" && board.escalation ? <p className={s.deadline}>{ESCALATION_WORD[board.escalation.reason]}.</p> : null}
      <div className={s.roster}><RosterStrip board={board} /></div>
    </section>
  );
}
```

(`statusSentence` in `board-view.tsx` keeps the polite live region; its FILLED sentence becomes `` `Covered. ${name} is booked for ${client}.` ``.)

```tsx
// web/src/board/people.tsx
import type { BoardState, Lane } from "@shared/board-reducer";
import { useRef } from "react";
import { Avatar } from "../ui/avatar";
import { CrossfadeWord } from "../ui/crossfade-word";
import { Glyph } from "../ui/glyph";
import type { RunSource } from "../ui/source-label";
import { UntrustedText } from "../ui/untrusted-text";
import { personLook, personState, plainReason } from "../words/vocabulary";
import s from "./people.module.css";
import { useFlip } from "./use-flip";

/**
 * The words that decided a person's call: the engine's `Lane.decisiveLine` (their last turn at the moment the lane
 * reached its outcome, frozen afterwards; engine mini-task after engine Task 6), or, while the call is still live, their
 * latest turn the board holds. `at` is known only while that turn is still among the board's last three.
 */
export function saidLine(l: Lane): { text: string; at: string | null } | null {
  const held = l.turns.filter((t) => t.speaker === "person");
  if (l.decisiveLine) return { text: l.decisiveLine, at: held.find((t) => t.text === l.decisiveLine)?.at ?? null };
  const last = held.at(-1);
  return last ? { text: last.text, at: last.at } : null;
}

/** Winner first once the shift is covered (the moment of covering, Task 11); otherwise wave, then rank. */
export function orderLanes(b: BoardState): Lane[] {
  const byRank = [...b.lanes].sort((a, c) => a.wave - c.wave || a.rank - c.rank);
  const won = b.status === "FILLED" ? b.receipt?.attemptId : null;
  return won ? [...byRank.filter((l) => l.attemptId === won), ...byRank.filter((l) => l.attemptId !== won)] : byRank;
}

/** "Who we're calling" (spec §3.5): people, not lanes. Each row moves only when its data-state changes. */
export function People({ board, source, snapping }: { board: BoardState; source: RunSource; snapping: boolean }) {
  const booking = { status: board.status, receipt: board.receipt };
  const lanes = orderLanes(board);
  const list = useRef<HTMLOListElement>(null);
  useFlip(list, lanes.map((l) => l.attemptId), snapping);
  return (
    <section className={s.people} aria-labelledby="people-heading">
      <h2 id="people-heading">Who we're calling</h2>
      {lanes.length === 0 ? <p className={s.none}>{board.status === "CREATED" || board.status === "RANKING" ? "Choosing who to call…" : "Nobody was called."}</p> : (
        <ol ref={list} className={s.rows}>
          {lanes.map((l) => {
            const look = personLook(l, booking);
            const state = personState(l, booking);
            const reason = board.candidates.find((c) => c.caregiverId === l.caregiverId)?.reasons[0];
            const said = saidLine(l);
            return (
              <li key={l.attemptId} className={s.row} data-state={state} data-key={l.attemptId}>
                <span className={s.phone} data-state={state} aria-hidden="true"><Glyph name={state === "ringing" ? "ring" : look.glyph} size={20} /></span>
                <Avatar name={l.firstName} tone={look.tone} />
                <span className={s.who}>
                  <strong><UntrustedText text={l.firstName} max={40} /></strong>
                  {source === "sim" && l.playedByAi ? <span className={s.ai}>Played by AI</span> : null}
                  {reason ? <span className={s.reason}><UntrustedText text={plainReason(reason)} max={80} /></span> : null}
                </span>
                <CrossfadeWord word={look.word} glyph={look.glyph} tone={look.tone} className={s.word} />
                {said ? <q className={s.said}><UntrustedText text={said.text} max={160} voice="human" /></q>
                  : l.reason && state === "settled" ? <q className={s.said}><UntrustedText text={l.reason} max={160} voice="human" /></q> : null}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
```

`web/src/board/people.module.css`:

```css
.people { display: grid; gap: var(--space-4); }
.rows { list-style: none; padding: 0; display: grid; gap: var(--space-3); }
.row {
  display: grid;
  grid-template-columns: auto auto minmax(0, 1fr);
  grid-template-areas: "phone avatar who" "word word word" "said said said";
  gap: var(--space-2) var(--space-3);
  align-items: center;
  padding: var(--space-4);
  border: 1px solid var(--line);
  border-radius: var(--radius-card);
  background: var(--surface);
}
@media (min-width: 48rem) {
  .row { grid-template-columns: auto auto minmax(0, 1fr) auto; grid-template-areas: "phone avatar who word" "said said said said"; }
}
.row[data-state="covered"] { border-color: var(--covered); }
.phone { grid-area: phone; display: inline-grid; color: var(--ink); }
.who { grid-area: who; display: grid; min-inline-size: 0; }
.ai, .reason { font-size: var(--step-small); color: var(--muted); }
.word { grid-area: word; justify-self: start; }
.said { grid-area: said; color: var(--ink); }
.none { color: var(--muted); }
@media (prefers-reduced-motion: no-preference) {
  .phone[data-state="ringing"] svg { animation: ring var(--dur-ring) var(--ease-in-out-sine) infinite alternate; transform-origin: 50% 30%; }
}
@keyframes ring { from { transform: rotate(-8deg); } to { transform: rotate(8deg); } }
```

(`useFlip` is written in Task 11; in this task create `web/src/board/use-flip.ts` with a no-op body `export function useFlip(_l: RefObject<HTMLElement | null>, _k: readonly string[], _a: boolean): void {}` so the import resolves.)

```tsx
// web/src/board/needs-you.tsx
import type { BoardState, PendingHold } from "@shared/board-reducer";
import type { ReactNode } from "react";
import { clockTime } from "../lib/format";
import { cleanUntrusted, UntrustedText } from "../ui/untrusted-text";
import s from "./panels.module.css";
import { ESCALATION_WORD } from "./words";

/** The deadline and its consequence, in words (spec §3.5). */
export function holdSentence(p: PendingHold, tz: string): string {
  const name = cleanUntrusted(p.firstName, 40);
  const then = p.onTimeout === "book" ? `${name} is booked, as your rule says` : "Covered keeps calling";
  return `Covered holds the shift for ${name} until ${clockTime(p.holdUntil, tz)}. If nobody confirms by then, ${then}.`;
}

/** Only when something needs the scheduler (ruling B9): a hold, an escalation, a flag or a suggested rule. */
export function NeedsYou({ board, approval }: { board: BoardState; approval?: ReactNode }) {
  const escalated = board.status === "ESCALATED" && board.escalation;
  if (!board.pending && !escalated && board.flags.length === 0 && board.proposals.length === 0) return null;
  return (
    <section className={s.needs} aria-labelledby="needs-heading" data-state={board.pending ? "hold" : escalated ? "escalated" : "notes"}>
      <h2 id="needs-heading">Needs you</h2>
      {board.pending ? <p className={s.deadline}>{holdSentence(board.pending, board.tz)}</p> : null}
      {board.pending ? approval : null}
      {escalated ? <p>{`Nobody could take it: ${ESCALATION_WORD[board.escalation!.reason].replace(/^./, (c) => c.toLowerCase())}.`}</p> : null}
      {board.flags.length > 0 ? (
        <ul className={s.flags}>{board.flags.map((f, i) => <li key={`${f.at}-${i}`}><UntrustedText text={f.text} max={240} /></li>)}</ul>
      ) : null}
      {board.proposals.map((p) => (
        <p key={p.proposalId}>{`Suggested after ${cleanUntrusted(p.firstName, 40)}'s call. Covered won't use it until you confirm it: `}<UntrustedText text={p.sentence} max={200} /></p>
      ))}
    </section>
  );
}
```

```tsx
// web/src/board/technical-details.tsx
import type { BoardState } from "@shared/board-reducer";
import { clockTime } from "../lib/format";
import type { RunSource } from "../ui/source-label";
import { cleanUntrusted } from "../ui/untrusted-text";
import s from "./panels.module.css";

/**
 * Everything an engineer wants and an owner does not (spec §3.5): closed by default, the only place on the Board with
 * tool names, ids and timings. A simulated run was never timed, so it shows "simulated, not timed" (2a P13).
 */
export function TechnicalDetails({ board, campaignId, source }: { board: BoardState; campaignId: string; source: RunSource }) {
  const t = (iso: string) => clockTime(iso, board.tz, { seconds: true });
  return (
    <details className={s.technical} data-technical="">
      <summary>Technical details</summary>
      <dl className={s.facts}>
        <dt>Campaign</dt><dd className="voice-machine">{cleanUntrusted(campaignId, 80)}</dd>
        <dt>Rules version</dt><dd className="voice-machine">{board.rulesVersion ?? "unknown"}</dd>
        {board.receipt ? <><dt>Booking</dt><dd className="voice-machine">{`${cleanUntrusted(board.receipt.bookingId, 60)} · ${board.receipt.via} · ${t(board.receipt.bookedAt)}`}</dd></> : null}
      </dl>
      {board.lanes.map((l) => (
        <div key={l.attemptId} className={s.techLane}>
          <p className="voice-machine">{`${cleanUntrusted(l.firstName, 40)} · ${cleanUntrusted(l.attemptId, 80)} · wave ${l.wave} · rank ${l.rank} · ${l.state} · rang ${t(l.startedAt)}${l.answeredAt ? ` · answered ${t(l.answeredAt)}` : ""}`}</p>
          {l.tools.length > 0 ? (
            <ul className={s.chips} aria-label={`Tool calls on ${cleanUntrusted(l.firstName, 40)}'s call`}>
              {l.tools.map((c, i) => (
                <li key={`${c.at}-${i}`} className="voice-machine" data-ok={c.ok ? "true" : "false"}>
                  {`${cleanUntrusted(c.name, 40)} · ${cleanUntrusted(c.summary, 60)} · ${source === "sim" ? "simulated, not timed" : `${c.ms} ms`}`}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ))}
      <p><a href={`/api/campaigns/${encodeURIComponent(campaignId)}/events`}>Raw events (JSON)</a></p>
    </details>
  );
}
```

- [ ] **Step 4: Rebuild `BoardView` and its grid**

```tsx
// web/src/board/board-view.tsx (whole file)
import type { BoardState } from "@shared/board-reducer";
import type { ReactNode } from "react";
import type { RunSource } from "../ui/source-label";
import { CAMPAIGN_STATUS } from "../ui/state-words";
import { cleanUntrusted } from "../ui/untrusted-text";
import s from "./board.module.css";
import { CallerHears } from "./caller-hears";
import { NeedsYou } from "./needs-you";
import { People } from "./people";
import { ReceiptCard } from "./receipt-card";
import { ShiftCard } from "./shift-card";
import { TechnicalDetails } from "./technical-details";
import { Timeline } from "./timeline";
import { WhyPanel } from "./why-panel";

/** One sentence per status for the polite live region: it changes only when the status does, so it never chatters. */
export function statusSentence(b: BoardState): string {
  const word = CAMPAIGN_STATUS[b.status].word;
  if (b.status === "FILLED" && b.receipt && b.shift) return `${word}. ${cleanUntrusted(b.receipt.firstName, 40)} is booked for ${cleanUntrusted(b.shift.clientName, 60)}.`;
  if (b.status === "PENDING_APPROVAL" && b.pending) return `${word}. ${cleanUntrusted(b.pending.firstName, 40)} said yes.`;
  return `${word}.`;
}

/**
 * The Board (spec §3.5). DOM order = reading order at every width; the grid only places blocks at 1440.
 * `now` is the server's clock (device clock + the snapshot's offset). Used live and by Replay.
 */
export function BoardView({ board, now, snapping, approval, connection, source, campaignId }: {
  board: BoardState; now: Date; snapping: boolean; approval?: ReactNode; connection?: ReactNode; source: RunSource; campaignId: string;
}) {
  return (
    <div className={s.board} data-snap={snapping ? "on" : "off"}>
      <p className="sr-only" role="status" aria-live="polite">{statusSentence(board)}</p>
      <div className={s.shiftArea}><ShiftCard board={board} now={now} source={source} connection={connection} /></div>
      <div className={s.needsArea}><NeedsYou board={board} approval={approval} /></div>
      <div className={s.mainArea}>
        <ReceiptCard board={board} />
        <People board={board} source={source} snapping={snapping} />
      </div>
      <div className={s.sideArea}>
        <Timeline board={board} now={now} />
        <CallerHears board={board} />
      </div>
      <div className={s.whyArea}><WhyPanel board={board} /></div>
      <div className={s.techArea}><TechnicalDetails board={board} campaignId={campaignId} source={source} /></div>
    </div>
  );
}
```

In `web/src/board/board.module.css` replace the `.board` grid and the 2a area rules (`.hero`, `.roster`, `.centre`, `.why`, `.side`, `.lanes`) with:

```css
.board {
  max-width: var(--frame);
  margin-inline: auto;
  padding: var(--space-6) var(--space-4) var(--space-10);
  display: grid;
  gap: var(--space-6);
  grid-template-columns: minmax(0, 1fr);
  grid-template-areas: "shift" "needs" "main" "side" "why" "tech";
  /* Older eyes (spec §3.1): never below 17 px on the Board. */
  font-size: max(var(--step-body), 1.0625rem);
}
.shiftArea { grid-area: shift; }
.needsArea { grid-area: needs; }
.needsArea:empty { display: none; }
.mainArea { grid-area: main; display: grid; gap: var(--space-6); }
.sideArea { grid-area: side; display: grid; gap: var(--space-6); align-content: start; }
.whyArea { grid-area: why; }
.techArea { grid-area: tech; }
@media (min-width: 64rem) {
  .board {
    grid-template-columns: minmax(0, 7fr) minmax(0, 5fr);
    grid-template-areas: "shift needs" "main needs" "main side" "why side" "tech tech";
  }
}
.shift { display: grid; gap: var(--space-3); padding: var(--space-6); border: 1px solid var(--line); border-radius: var(--radius-card); background: var(--surface); }
.shift h1 { font-size: var(--step-h2); text-wrap: balance; }
.callout { font-size: var(--step-lead); }
.statusLine { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3); font-size: var(--step-lead); }
.stamp { min-block-size: 2rem; font-size: var(--step-title); font-weight: 600; color: var(--covered); }
.deadline { color: var(--muted); }
```

Keep `.meta`, `.connection`, `.sourceTag` and `.roster` from 2a. Delete the 2a snap rules and keyframes (`snap-win`, `snap-dim`, `snap-fill`, `snap-rise`, `crossfade`); Task 11 adds the moment's rules.

`web/src/board/why-panel.tsx` becomes three lists under the h2 "Why these people":

```tsx
export function WhyPanel({ board }: { board: BoardState }) {
  const called = new Set(board.lanes.map((l) => l.caregiverId));
  const ranked = [...board.candidates].sort((a, b) => a.rank - b.rank).slice(0, 6);
  return (
    <section className={s.panel} aria-labelledby="why-heading">
      <h2 id="why-heading">Why these people</h2>
      {ranked.length === 0 ? <p className={s.sub}>Covered is still checking who can go.</p> : (
        <>
          <h3>Best first</h3>
          <ol className={s.ranked}>
            {ranked.map((c) => (
              <li key={c.caregiverId}>
                <strong><UntrustedText text={c.firstName} max={40} /></strong>
                {c.reasons.length > 0 ? <span>{`: ${c.reasons.map(plainReason).join(", ")}`}</span> : null}
                {called.has(c.caregiverId) ? <span className={s.sub}> · called</span> : null}
              </li>
            ))}
          </ol>
        </>
      )}
      {board.needsApproval.length > 0 ? (
        <><h3>Needs your OK first</h3><ul>{board.needsApproval.map((n) => <li key={n.caregiverId}><UntrustedText text={notCalledLine(n.firstName, n.reasons.join(", "))} max={160} /></li>)}</ul></>
      ) : null}
      {board.excluded.length > 0 ? (
        <><h3>Not called</h3><ul>{board.excluded.map((e) => <li key={e.caregiverId}><UntrustedText text={notCalledLine(e.firstName, e.reason)} max={160} /></li>)}</ul></>
      ) : null}
    </section>
  );
}
```

(imports: `BoardState`, `UntrustedText`, `notCalledLine`, `plainReason`, `s` from `./panels.module.css`; the 2a "Rules version" line moves to Technical details.)

`web/src/board/receipt-card.tsx`: keep the heading `Booked: {name} for {client}` and `data-receipt`; replace the facts list with plain sentences: `Booked at ${clockTime(r.bookedAt, tz)}${r.timeToFillMs !== null ? `, ${humanDuration(r.timeToFillMs)} after ${callout} called` : ""}.`, the `VIA` sentence, and the follow-ups as `FOLLOWUP_LABEL[kind](to)` items; remove the booking id line (it is in Technical details) and any `formatDuration` use.

`web/src/pages/board-page.tsx`: pass `source={stream.source ?? "sim"}`, `campaignId={campaignId}` and keep `approval={<ApprovalCard … />}` (NeedsYou places it). `web/src/pages/replay-page.tsx`: pass `source` from the loaded run (`run.source === "live" ? "live" : "sim"`) and `campaignId`.

Delete `lane-card.tsx`, `lane-card.module.css`, `needs-scheduler.tsx`, `escalation.tsx`. In `web/test/lane-card.test.tsx`, move the two P13 cases (no millisecond on a simulated lane; the measured `ms` on a live one) to a new `describe("TechnicalDetails")` in `board-view.test.tsx` rendering `<TechnicalDetails board={filled} campaignId="c" source="live" />` and asserting the `ms` text, then delete `lane-card.test.tsx`.

`web/scripts/prerender.ts`: `BOARD_ONLY_COPY` gains `"Technical details"`, `"Who we're calling"`, `"Needs you"`.

- [ ] **Step 5: Write the failing styling guard (spec §3.5, first line)**

Spec §3.5 opens: same visual language as §3.0 (white cards on the paper canvas, pill eyebrows, Geist 600 headings, `--sunrise` only for actions and highlights, green and red only for states). Orange-as-state is already guarded (Task 3, `orangeStateViolations`). This step guards the type: Geist Mono only inside `[data-technical]` and `[data-engineers]`.

Append to `web/test/guards.ts`:

```ts
const DISCLOSURE = /\[data-(?:technical|engineers)\]/;
const MONO_FONT = /font(?:-family)?\s*:[^;]*(?:var\(--font-mono\)|Geist Mono)/;

/** Spec §3.0: Geist Mono only inside the Technical details and For engineers disclosures. */
export function monoOutsideDisclosures(cssText: string): string[] {
  const css = withoutKeyframes(stripComments(cssText)).replace(/@(?:media|supports|container|layer)[^{]*\{/g, "");
  const bad: string[] = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!MONO_FONT.test(m[2]!)) continue;
    for (const sel of splitTop(m[1]!.trim(), /,/)) if (!DISCLOSURE.test(sel)) bad.push(sel.trim());
  }
  return bad;
}
```

Add to `web/test/tokens.test.ts` (beside the orange guard; import `monoOutsideDisclosures` from `./guards`):

```ts
describe("Geist Mono only inside the disclosures (spec §3.0, §3.5)", () => {
  // tokens.css declares --font-mono; fonts.css declares the face. Neither sets a rule's type.
  const sheets = walkAll(SRC, /\.css$/).filter((f) => !/styles[\/](?:tokens|fonts)\.css$/.test(f));
  it("sets no rule in Geist Mono outside [data-technical] or [data-engineers]", () => {
    expect(sheets.flatMap((f) => monoOutsideDisclosures(readFileSync(f, "utf8")).map((v) => `${relative(SRC, f)}: ${v}`))).toEqual([]);
  });
  it("catches planted violations and passes the allowed ones", () => {
    expect(monoOutsideDisclosures(".a { font-family: var(--font-mono); } @media (min-width: 1px) { .b { font: 400 1rem/1 var(--font-mono); } }")).toEqual([".a", ".b"]);
    expect(monoOutsideDisclosures("[data-technical] .voice-machine, [data-engineers] > .body { font-family: var(--font-mono); } .c { font-variant-numeric: tabular-nums; }")).toEqual([]);
  });
});
```

Run: `npx vitest run --project web web/test/tokens.test.ts`
Expected: FAIL, listing the 2a rules still in mono: `board/board.module.css: .connection`, `board/board.module.css: .sourceTag`, `board/panels.module.css: .panel h3`, `board/panels.module.css: .rank`, `board/panels.module.css: .rule`, `board/roster-strip.module.css: .tick` (Task 3 already took the proof line out of mono, Task 8 the scrubber's marks, Task 9 the footer; `lane-card.module.css` is deleted in Step 4).

- [ ] **Step 6: Style the Board in the §3.0 language**

- `web/src/board/panels.module.css`: every panel is a white card. Add to `.panel`: `padding: var(--space-6); border: 1px solid var(--line); border-radius: var(--radius-card); background: var(--surface);`. Replace `.panel h3` with:

```css
.panel h3 {
  font-size: var(--step-small);
  font-weight: 600;
  color: var(--muted);
}
```

  In `.rank` and `.rule`, replace `font-family: var(--font-mono);` with `font-variant-numeric: tabular-nums;`.
- `web/src/board/board.module.css`: in `.connection` and `.sourceTag`, replace `font-family: var(--font-mono);` and `font-size: var(--step-caption);` with `font-size: var(--step-small); font-weight: 600;` (the source label reads as a word, not a code).
- `web/src/board/roster-strip.module.css`: in `.tick`, replace `font-family: var(--font-mono);` with `font-variant-numeric: tabular-nums;`.
- `web/src/board/shift-card.tsx`: the pill eyebrow names the page, above the one `h1`: insert `<p className="eyebrow">One open shift</p>` between the `.meta` line and the `<h1>`.
- Sunrise on the Board is for actions only: the Board's links and the replay's play button are 2a pills (Task 3 made the primary sunrise); a state never is (`orangeStateViolations`). The hold-to-confirm wipe stays covered green (ruling B16).

Run: `npx vitest run --project web web/test/tokens.test.ts web/test/board-view.test.tsx`
Expected: PASS.

- [ ] **Step 7: The gallery patterns on the Board (spec §3.5 "Gallery patterns", `research/UI_REFERENCES_2B.md` §5)**

Six of the spec's gallery patterns belong to the Board: the event rail, the computed "Next" line, the hatched "Not covered yet" block, the empty Board as good news, the source label beside the clock, and the remembered "Technical details". (The signed-out Board is Task 7's; the hero tabs Task 8's; the vignettes, the comparison column and the limits ✕ Task 9's; the invite card and error cards Task 6's.) Append to `web/test/board-view.test.tsx` (add `fireEvent` to its `@testing-library/react` import, `afterEach` to its `vitest` import, and `import { readFileSync } from "node:fs";`; `within` and `type CampaignEvent` are already imported):

```tsx
describe("gallery patterns (spec §3.5)", () => {
  afterEach(() => sessionStorage.clear());

  it("the feed is one rail: a sentence per event with its time on the right, and a person's words in their own card", () => {
    // The end Board: Minh's yes (id 19) has rolled out of his last three turns (the agent spoke at ids 30, 32, 33);
    // the engine's frozen decisiveLine keeps it.
    const end = foldEvents(events);
    expect(end.lanes.find((l) => l.firstName === "Minh")!.decisiveLine).toBe("Yes, I can take it.");
    view(end, { now: new Date("2026-12-10T10:02:41.000Z") });
    const rail = screen.getByRole("list", { name: "Events in order" });
    const first = within(rail).getAllByRole("listitem")[0]!;
    expect(first.lastElementChild!.tagName).toBe("TIME"); // the sentence first, the time on the right
    expect(first.querySelector("time")!.textContent).toBe("5:02\u00A0a.m. · 41 s ago");
    const minh = within(rail).getByRole("figure", { name: "Minh said" });
    expect(minh.textContent).toContain("Yes, I can take it.");
    expect(minh.querySelector(".voice-human")).not.toBeNull(); // a person's own words: the one serif
    expect(minh.closest("li")!.querySelector("time")).toBeNull(); // its turn is no longer held, so no time is claimed
    const rosa = within(rail).getAllByRole("figure", { name: "Rosa said" });
    expect(rosa).toHaveLength(1); // her decisive line is still a held turn: one card, not two
    expect(rosa[0]!.textContent).toContain("I can't do mornings now");
    expect(rosa[0]!.closest("li")!.querySelector("time")).not.toBeNull();
    // The row quotes the same words.
    expect(within(screen.getByRole("region", { name: "Who we're calling" })).getByText("Yes, I can take it.")).toBeTruthy();
  });

  it("the shift card says what happens next only when the engine's timer gives a time", () => {
    const { unmount } = view(open);
    expect(screen.getByText(/^Next: if nobody says yes by \d{1,2}:\d\d\sa\.m\., Covered calls you\.$/)).toBeTruthy();
    unmount();
    const { unmount: u2 } = view({ ...open, escalateAt: null });
    expect(screen.queryByText(/^Next:/)).toBeNull();
    u2();
    view(filled);
    expect(screen.queryByText(/^Next: if nobody/)).toBeNull();
  });

  it("an uncovered shift is a hatched block that says so in words, never red alone", () => {
    const { container, unmount } = view(open);
    expect(container.querySelector("[data-covered='false']")!.textContent).toBe("Not covered yet");
    unmount();
    expect(view(filled).container.querySelector("[data-covered='false']")).toBeNull();
    const css = readFileSync(new URL("../src/board/board.module.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.uncovered\s*\{[^}]*repeating-linear-gradient\(/);
    expect(css).not.toMatch(/\.uncovered\s*\{[^}]*var\(--alert\)/);
  });

  it("a call-out taken back is good news: No open shifts with a check, and every panel keeps its frame", () => {
    const back = { id: 100, sandboxId: "demo", campaignId: "cmp_demo_run", at: "2026-12-10T10:02:05.000Z", type: "campaign.cancelled", by: "caller" } as CampaignEvent;
    const { container } = view(foldEvents([...events.filter((e) => e.id <= 3), back]));
    const good = screen.getByText("No open shifts");
    expect(good.closest("p")!.querySelector("svg[data-glyph='check']")).not.toBeNull();
    expect(container.querySelector("[data-covered='false']")).toBeNull();
    expect(screen.getByRole("region", { name: "Who we're calling" }).textContent).toContain("Nobody was called.");
    expect(screen.getByRole("region", { name: "What happened" })).toBeTruthy();
  });

  it("the source label sits in the Board header beside the clock, outside any disclosure", () => {
    view(filled);
    const label = screen.getByText("Simulated run");
    expect(label.closest("[data-technical]")).toBeNull();
    expect(label.parentElement!.querySelector("[data-frozen]")).not.toBeNull(); // the MonoTimer, same row
  });

  it("Technical details is last and remembers being open for the session", () => {
    const { container, unmount } = view(filled);
    const tech = container.querySelector("details[data-technical]")!;
    expect([...container.querySelectorAll("section, details")].at(-1)).toBe(tech);
    expect((tech as HTMLDetailsElement).open).toBe(false);
    (tech as HTMLDetailsElement).open = true;
    fireEvent(tech, new Event("toggle"));
    unmount();
    expect((view(filled).container.querySelector("details[data-technical]") as HTMLDetailsElement).open).toBe(true);
  });
});
```

(`events` is the file's `demoRun.events`; `open` is its `foldEvents(events.slice(0, filledAt - 2))`, still dialing, and the run's `campaign.created` carries `escalateAt: "2026-12-10T10:10:00.000Z"` (5:10 a.m. in `America/New_York`), checked against `web/src/runs/demo-run.json`.)

Run: `npx vitest run --project web web/test/board-view.test.tsx`
Expected: FAIL (no "· 41 s ago", no quote cards, no "Next:", no hatched block, no "No open shifts", the label is not beside the timer, Technical details forgets).

Then implement:

`web/src/board/timeline.tsx` becomes the rail (it takes `now` from `BoardView`, which passes `<Timeline board={board} now={now} />`):

```tsx
import type { BoardState } from "@shared/board-reducer";
import { clockTime } from "../lib/format";
import { cleanUntrusted, UntrustedText } from "../ui/untrusted-text";
import { saidLine } from "./people";
import s from "./panels.module.css";

type RailItem =
  | { kind: "event"; key: string; at: string; text: string }
  | { kind: "quote"; key: string; at: string; name: string; text: string; timed: boolean };

/** "12 s ago" from the server's clock; nothing past an hour (the clock time says it). */
function ago(at: string, now: Date): string | null {
  const s = Math.max(0, Math.round((now.getTime() - Date.parse(at)) / 1000));
  return s < 5 ? "just now" : s < 60 ? `${s} s ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : null;
}

/**
 * Spec §3.5 gallery: "What happened" is one rail. Each event is one sentence with its time on the right; a person's
 * own words get their own small card: the turns the board holds for that person, plus the engine's frozen
 * `decisiveLine` when it has rolled out of the last three (Minh's yes on the end Board). A decisive line whose turn is
 * no longer held has no known time: it sits at the end of that call and shows no time, because the rail never shows a
 * time it does not know (ruling B27). A decline with no words at all shows the reason the person gave. Nothing is invented.
 */
export function railItems(b: BoardState): RailItem[] {
  const items: RailItem[] = b.timeline.map((t) => ({ kind: "event", key: `e${t.eventId}`, at: t.at, text: t.text }));
  for (const l of b.lanes) {
    const said = l.turns.filter((t) => t.speaker === "person");
    for (const t of said) items.push({ kind: "quote", key: `q${l.attemptId}-${t.at}`, at: t.at, name: l.firstName, text: t.text, timed: true });
    const decisive = saidLine(l);
    if (decisive && decisive.at === null) items.push({ kind: "quote", key: `d${l.attemptId}`, at: l.endedAt ?? l.answeredAt ?? l.startedAt, name: l.firstName, text: decisive.text, timed: false });
    if (!decisive && l.state === "declined" && l.reason && l.endedAt) items.push({ kind: "quote", key: `r${l.attemptId}`, at: l.endedAt, name: l.firstName, text: l.reason, timed: true });
  }
  // Time order; on a tie the sentence comes before the words (a stable sort keeps the reducer's own order).
  return items.sort((a, c) => Date.parse(a.at) - Date.parse(c.at) || (a.kind === c.kind ? 0 : a.kind === "event" ? -1 : 1));
}

export function Timeline({ board, now }: { board: BoardState; now: Date }) {
  const items = railItems(board);
  return (
    <section className={s.panel} aria-labelledby="timeline-heading">
      <h2 id="timeline-heading">What happened</h2>
      {items.length === 0 ? <p className={s.sub}>Nothing yet.</p> : (
        <ol className={s.timeline} aria-label="Events in order">
          {items.map((it) => {
            const when = ago(it.at, now);
            const time = <time dateTime={it.at}>{`${clockTime(it.at, board.tz)}${when ? ` · ${when}` : ""}`}</time>;
            return it.kind === "event" ? (
              <li key={it.key}><UntrustedText text={it.text} max={240} />{time}</li>
            ) : (
              <li key={it.key} className={s.quoteRow}>
                <figure className={s.quote} aria-label={`${cleanUntrusted(it.name, 40)} said`}>
                  <q><UntrustedText text={it.text} max={200} voice="human" /></q>
                  <figcaption><UntrustedText text={it.name} max={40} /></figcaption>
                </figure>
                {it.timed ? time : null}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
```

(Check `l.endedAt` and `l.reason` on `Lane` in `src/shared/board-reducer.ts`: both exist today, `reason` holding the outcome's reason.) In `web/src/board/panels.module.css` replace the `.timeline li` and `.timeline time` rules with:

```css
.timeline li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--space-3); align-items: baseline; }
/* The time on the right (spec §3.5 gallery). */
.timeline time { justify-self: end; text-align: end; white-space: nowrap; font-size: var(--step-small); color: var(--muted); font-variant-numeric: tabular-nums; }
.quote { display: grid; gap: var(--space-1); padding: var(--space-3) var(--space-4); border: 1px solid var(--line); border-radius: var(--radius-card); background: var(--sunken); }
.quote figcaption { font-size: var(--step-small); color: var(--muted); }
```

`web/src/board/shift-card.tsx`:
- The header row holds the source label and the clock (spec §3.5 gallery): replace `<p className={s.meta}><SourceLabel … />{connection}</p>` and the separate `<MonoTimer board={board} now={now} />` with `<div className={s.meta}><SourceLabel source={source} className={s.sourceTag} /><MonoTimer board={board} now={now} />{connection}</div>` (a `div`: the timer is a `p`).
- The "Next" line comes only from the engine's own timer, `escalateAt` (the only timer in the snapshot; the engine has no "next wave at" field, so the line never says "calls 3 more people"): the deadline sentence becomes `` `Next: if nobody says yes by ${clockTime(board.escalateAt, board.tz)}, Covered calls you.` ``, under the same condition as today.
- Under the status line, exactly one of:

```tsx
      {board.status === "CANCELLED" ? (
        <p className={s.goodNews}><Glyph name="check" size={20} />No open shifts</p>
      ) : !covered && board.status !== "HANDED_OFF" ? (
        <p className={s.uncovered} data-covered="false">Not covered yet</p>
      ) : null}
```

(import `Glyph` from `../ui/glyph`). In `web/src/board/board.module.css` replace `.meta` and add:

```css
.meta { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-3); }
/* An uncovered shift is a hatched block with words, never red alone (spec §3.5 gallery). */
.uncovered {
  display: grid;
  place-items: center;
  min-block-size: 3rem;
  border: 2px dashed var(--ink);
  border-radius: var(--radius-card);
  background: repeating-linear-gradient(135deg, var(--sunken) 0 6px, var(--surface) 6px 12px);
  color: var(--ink);
  font-weight: 600;
}
/* An empty Board is good news. */
.goodNews { display: inline-flex; align-items: center; gap: var(--space-2); font-size: var(--step-title); font-weight: 600; color: var(--covered); }
```

(The 2a panels keep their frames when empty: "Nobody was called." in Who we're calling, "Nothing yet." in What happened. "Needs you" still renders only when something needs the scheduler, ruling B9: it is not a panel frame in §3.5.)

`web/src/board/technical-details.tsx`: remember the open state for the session (it is last in the DOM already):

```tsx
const OPEN_KEY = "covered.technicalDetailsOpen";
const readOpen = () => { try { return sessionStorage.getItem(OPEN_KEY) === "1"; } catch { return false; } };
// in the component:
  const [open, setOpen] = useState(readOpen);
  // …
    <details className={s.technical} data-technical="" open={open}
      onToggle={(e) => { const o = e.currentTarget.open; setOpen(o); try { sessionStorage.setItem(OPEN_KEY, o ? "1" : "0"); } catch { /* storage off: forget */ } }}>
```

(import `useState` from `react`. The Board and the replay are client-only routes, so reading storage while rendering cannot mismatch a server paint.)

Two 2a tests count the feed's rows and must follow the rail (quote cards are rows too):
- `web/test/panels.test.tsx`, "tells what happened in order, each line with its time" becomes "tells what happened in order on one rail, the time on the right": render `<Timeline board={filled} now={new Date("2026-12-10T10:02:41.000Z")} />`; `expect(items).toHaveLength(railItems(filled).length)`; `expect(items[0]!.querySelector("time")!.textContent).toBe("5:02\u00A0a.m. · 41 s ago")`; the first item's sentence check stays. Import `railItems` from `../src/board/timeline`. Every other `<Timeline board={…} />` in that file gains `now={new Date("2026-12-10T10:02:41.000Z")}`.
- `web/test/board-page.test.tsx`, "ignores a repeated delta…": the last line's expected length becomes `railItems(foldEvents(events.slice(0, 13))).length` (Rosa's "Sorry, I can't…" at id 12 is a quote card by then).

Run: `npx vitest run --project web web/test/board-view.test.tsx web/test/panels.test.tsx web/test/board-page.test.tsx web/test/tokens.test.ts`
Expected: PASS.

- [ ] **Step 8: Update the Board e2e names and the 2a page test**

In `web/test/board-page.test.tsx` the first case's h1 expectation becomes `/^Mrs\. Alvarez · \w{3} 8:00 a\.m\.–12:00 p\.m\.$/` (the shift card adds the weekday), and "plays the Snap once…" keeps its `data-snap` assertions unchanged.

In `web/e2e/board.spec.ts` and `web/e2e/axe.spec.ts`, region names change: `"Calls"` → `"Who we're calling"`, `"Needs the scheduler"` → `"Needs you"` (on boards where it exists: held and escalated), `"Escalation"` → `"Needs you"`. `"Booked: Minh for Mrs. Alvarez"` and `"Updating live"` stay. In `web/e2e/world.ts`, `heldName` keeps reading the approval card's h2 `"<name> said yes"`.

- [ ] **Step 9: Run the suites**

Run: `npx vitest run --project web && npm run typecheck && npm run build && npm run web:size && npm run e2e -- board.spec.ts axe.spec.ts hold.spec.ts`
Expected: PASS; heaviest route ≤ 125 kB gzip.

- [ ] **Step 10: Commit**

```bash
git add web/src/board web/src/pages/board-page.tsx web/src/pages/replay-page.tsx web/scripts/prerender.ts web/test web/e2e
git rm web/src/board/lane-card.tsx web/src/board/lane-card.module.css web/src/board/needs-scheduler.tsx web/src/board/escalation.tsx web/test/lane-card.test.tsx
git commit -m "feat(web): the Board in plain words: shift card, people, Needs you, Technical details

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: The moment of covering

Spec §3.5 "moment of covering" and ruling B10: on a live fill the winner's row rises to the top, the "Covered by Minh" stamp settles, the others settle into their final words; reduced motion = 120 ms crossfades. A snapshot or reload never plays it (Review Focus 4).

**Files:**
- Modify: `web/src/board/use-flip.ts` (real body), `web/src/board/board.module.css`
- Test: `web/test/use-flip.test.tsx` (new), `web/test/board-page.test.tsx`, `web/test/snap-css.test.ts`; Modify: `web/e2e/motion.spec.ts`

**Interfaces:**
- Consumes: `useSnap` (2a, window `DURATION.snap`), `People` (`data-key` rows), `DURATION.slow`, `DURATION.settle`, `EASING.outExpo`.
- Produces: `useFlip(list: RefObject<HTMLElement | null>, keys: readonly string[], active: boolean): void`; CSS rules `.board[data-snap="on"] …` for the stamp, the winner row and the receipt.

- [ ] **Step 1: Write the failing tests**

```tsx
// web/test/use-flip.test.tsx
import { render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useFlip } from "../src/board/use-flip";

function List({ keys, active }: { keys: string[]; active: boolean }) {
  const ref = useRef<HTMLOListElement>(null);
  useFlip(ref, keys, active);
  return <ol ref={ref}>{keys.map((k, i) => <li key={k} data-key={k} data-top={i * 50}>{k}</li>)}</ol>;
}

describe("useFlip", () => {
  const animate = vi.fn();
  const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return { top: Number(this.dataset.top ?? 0) } as DOMRect;
  });
  (HTMLElement.prototype as unknown as { animate: typeof animate }).animate = animate;
  afterEach(() => animate.mockClear());

  it("slides a row from where it was to where it is, only while active", () => {
    const { rerender } = render(<List keys={["a", "b", "c"]} active={false} />);
    rerender(<List keys={["c", "a", "b"]} active={true} />);
    const moved = animate.mock.calls.map(([frames]) => frames[0].transform);
    expect(moved).toContain("translateY(100px)"); // c was at 100, now at 0
    expect(moved).toContain("translateY(-50px)"); // a was at 0, now at 50
  });

  it("never animates a reorder it was not told about (a reload, a snapshot)", () => {
    const { rerender } = render(<List keys={["a", "b"]} active={false} />);
    rerender(<List keys={["b", "a"]} active={false} />);
    expect(animate).not.toHaveBeenCalled();
    void rect;
  });
});
```

In `web/test/board-page.test.tsx` (it already has `fakeDeps`, `FakeEventSource`, `snapshot(n)` and `events`), add inside `describe("BoardPage")`:

```tsx
it("a Board opened after the shift was covered shows the final order and stamp without the moment (Review Focus 4)", () => {
  const animate = vi.fn();
  (HTMLElement.prototype as unknown as { animate: typeof animate }).animate = animate;
  const { container } = render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
  act(() => FakeEventSource.latest().emit("snapshot", snapshot(events.length)));
  expect(screen.getByText("Covered by Minh", { selector: "p" })).toBeTruthy();
  expect(container.querySelector("[data-snap]")!.getAttribute("data-snap")).toBe("off");
  expect(within(screen.getByRole("region", { name: "Who we're calling" })).getAllByRole("listitem")[0]!.textContent).toContain("Minh");
  expect(animate).not.toHaveBeenCalled();
});
```

Replace `web/test/snap-css.test.ts`'s 2a expectations with:

```ts
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../src/board/board.module.css", import.meta.url), "utf8");

describe("the moment of covering (ruling B10)", () => {
  it("settles the winner row and the stamp only while data-snap is on, with the settle token", () => {
    expect(css).toMatch(/\.board\[data-snap="on"\] li\[data-key\]\[data-state="covered"\][^{]*\{[^}]*animation:\s*settle var\(--dur-settle\)/);
    expect(css).toMatch(/\.board\[data-snap="on"\] \.stamp\[data-state="shown"\][^{]*\{[^}]*animation:\s*settle var\(--dur-settle\)/);
  });
  it("crossfades instead under reduced motion", () => {
    expect(css).toMatch(/prefers-reduced-motion: reduce\)[\s\S]*\.board\[data-snap="on"\][\s\S]*animation:\s*fade-in var\(--dur-reduced\)/);
  });
  it("no longer carries the 2a snap keyframes", () => {
    expect(css).not.toMatch(/snap-win|snap-dim|snap-fill|snap-rise/);
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run --project web web/test/use-flip.test.tsx web/test/snap-css.test.ts web/test/board-page.test.tsx`
Expected: FAIL (the no-op `useFlip` animates nothing; the CSS rules do not exist).

- [ ] **Step 3: Implement**

```ts
// web/src/board/use-flip.ts
import { useLayoutEffect, useRef, type RefObject } from "react";
import { DURATION, EASING } from "../motion";

/**
 * The winner's row rises to the top (spec §3.5). FLIP: remember where each row was, and when the order changes while
 * `active` (a live fill, useSnap's window), slide each row from its old place with transform only. A reload or a
 * snapshot is never active, so it never animates (Review Focus 4). Reduced motion: no slide; the rows simply are in order.
 */
export function useFlip(list: RefObject<HTMLElement | null>, keys: readonly string[], active: boolean): void {
  const last = useRef(new Map<string, number>());
  const order = keys.join("\u0000");
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const rows = [...el.querySelectorAll<HTMLElement>(":scope > [data-key]")];
    const next = new Map(rows.map((r) => [r.dataset.key!, r.getBoundingClientRect().top]));
    const still = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (active && !still) {
      for (const r of rows) {
        const before = last.current.get(r.dataset.key!);
        const after = next.get(r.dataset.key!)!;
        if (before === undefined || Math.abs(before - after) < 1) continue;
        r.animate([{ transform: `translateY(${before - after}px)` }, { transform: "none" }], { duration: DURATION.slow, easing: EASING.outExpo });
      }
    }
    last.current = next;
  }, [order, active, list]);
}
```

Append to `web/src/board/board.module.css`:

```css
@media (prefers-reduced-motion: no-preference) {
  .board[data-snap="on"] .stamp[data-state="shown"] { animation: settle var(--dur-settle) linear both; transform-origin: left center; }
  .board[data-snap="on"] [data-receipt] { animation: rise var(--dur-slow) var(--ease-out-expo) var(--dur-quick) both; }
}
@media (prefers-reduced-motion: reduce) {
  .board[data-snap="on"] .stamp[data-state="shown"],
  .board[data-snap="on"] [data-receipt] { animation: fade-in var(--dur-reduced) linear both; }
}
@keyframes settle {
  0% { transform: scale(1); animation-timing-function: var(--ease-out-expo); }
  27% { transform: scale(1.02); animation-timing-function: var(--ease-spring); }
  100% { transform: scale(1); }
}
@keyframes rise { from { opacity: 0; transform: translateY(0.75rem); } to { opacity: 1; transform: none; } }
@keyframes fade-in { from { opacity: 0; } to { opacity: 1; } }
```

The winner row lives in `people.module.css`, but its moment is a Board rule, so it is selected by its attributes (no cross-module class needed). Add inside the two media blocks above:

```css
/* in @media (prefers-reduced-motion: no-preference) */
  .board[data-snap="on"] li[data-key][data-state="covered"] { animation: settle var(--dur-settle) linear both; }
/* in @media (prefers-reduced-motion: reduce) */
  .board[data-snap="on"] li[data-key][data-state="covered"] { animation: fade-in var(--dur-reduced) linear both; }
```

- [ ] **Step 4: Update the motion e2e**

In `web/e2e/motion.spec.ts`, the 2a Snap cases keep `watchSnap` (the `data-snap` window and "first filled paint is on") and change what they look for: the winner row `li[data-state="covered"]` runs the `settle` animation for `DURATION.settle` ms (was `snap-win`, `DURATION.snap`); the stamp `.stamp[data-state="shown"]` runs `settle`; under `reducedMotion: "reduce"` every animation on the Board lasts ≤ `DURATION.reduced` ms; a reload of the filled Board starts no animation on `[data-state="covered"]` (`document.getAnimations().length === 0` after `ready(page, path)`).

- [ ] **Step 5: Run the suites**

Run: `npx vitest run --project web && npm run build && npm run e2e -- motion.spec.ts hold.spec.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add web/src/board web/test web/e2e/motion.spec.ts
git commit -m "feat(web): the moment of covering replaces the Snap (ruling B10)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---


### Task 12: Three new e2e gates: plain language, motion-means-state, and the palette

Spec §3.8 and §6 (web): every default view passes the plain-language scan, and every animation coincides with a data-state change. Spec §3.0 (revision 2026-12-11): no white text on `--spark`, and no night surface left. These are gates, not reviews: they fail the build.

**Files:**
- Create: `web/e2e/plain-language.spec.ts`, `web/e2e/motion-state.spec.ts`, `web/e2e/palette.spec.ts`
- Modify: `web/e2e/world.ts` (add `watchStateChanges`)

**Interfaces:**
- Consumes: `plainLanguageViolations` (Task 1, `web/src/words/plain-language.ts`); 2a's e2e helpers in `web/e2e/world.ts`: `ready(page, path)`, `campaignOf(request, which)`, `REPLAY`, `SHIFT`; 2a's `gatePages(request)` (`web/e2e/pages.ts`); `--spark` #F26B1D and `--on-spark` #0F1B2D (Task 3).
- Produces: `watchStateChanges(page: Page): Promise<void>` and `readStateLog(page: Page): Promise<StateLog>` where `interface StateLog { loadAt: number; changes: { at: number; path: string }[]; animations: { at: number; path: string; name: string }[] }`.

- [ ] **Step 1: Write the plain-language gate**

```ts
// web/e2e/plain-language.spec.ts
import { expect, test } from "@playwright/test";
import { plainLanguageViolations } from "../src/words/plain-language";
import { campaignOf, ready, REPLAY } from "./world";

/** The words a person sees by default, with the engineer disclosures taken out (spec §3.2). */
async function defaultText(page: import("@playwright/test").Page): Promise<string> {
  return page.evaluate(() => {
    const main = document.querySelector("main")!.cloneNode(true) as HTMLElement;
    main.querySelectorAll("[data-technical], [data-engineers], .sr-only").forEach((d) => d.remove());
    return main.innerText;
  });
}

for (const width of [1440, 390]) {
  test.describe(`plain words at ${width}`, () => {
    test.use({ viewport: { width, height: width === 390 ? 844 : 900 } });

    test("the landing speaks plainly", async ({ page }) => {
      await page.goto("/");
      await ready(page, "/");
      expect(plainLanguageViolations(await defaultText(page))).toEqual([]);
    });

    test("covered, held and escalated Boards speak plainly", async ({ page, request }) => {
      for (const which of ["filled", "holdStays", "escalated"] as const) {
        const path = `/board/${await campaignOf(request, which)}`;
        await page.goto(path);
        await ready(page, path);
        expect(plainLanguageViolations(await defaultText(page)), which).toEqual([]);
      }
    });

    test("sign-in speaks plainly", async ({ page }) => {
      await page.goto("/sign-in");
      await ready(page, "/sign-in");
      expect(plainLanguageViolations(await defaultText(page))).toEqual([]);
    });

    test("the replay speaks plainly at every second", async ({ page }) => {
      await page.goto(REPLAY);
      await ready(page, REPLAY);
      const slider = page.getByRole("slider", { name: "Position in the run" });
      await slider.focus();
      await page.keyboard.press("Home");
      for (let step = 0; step <= 4; step++) {
        expect(plainLanguageViolations(await defaultText(page)), `step ${step}`).toEqual([]);
        await page.keyboard.press("PageUp"); // a native range moves a tenth of its span per PageUp
        await page.keyboard.press("PageUp");
        await page.keyboard.press("PageUp");
      }
      await page.keyboard.press("End");
      expect(plainLanguageViolations(await defaultText(page)), "end").toEqual([]);
    });
  });
}
```

(`motion.spec.ts` already drives this slider with Home and ArrowRight; PageUp and End are the same native range keys.)

- [ ] **Step 2: Write the state recorder and the motion gate**

Append to `web/e2e/world.ts`:

```ts
export interface StateLog { loadAt: number; changes: { at: number; path: string }[]; animations: { at: number; path: string; name: string }[] }

declare global { interface Window { __states: StateLog } }

/** Records every data-* change and inserted element, and every animation start, with the element's DOM path. */
export async function watchStateChanges(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const path = (el: Element | null): string => {
      const parts: string[] = [];
      for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
        parts.unshift(`${e.tagName}:${e.parentElement ? [...e.parentElement.children].indexOf(e) : 0}`);
      }
      return parts.join("/");
    };
    window.__states = { loadAt: -1, changes: [], animations: [] };
    addEventListener("load", () => { window.__states.loadAt = performance.now(); });
    new MutationObserver((records) => {
      const now = performance.now();
      for (const r of records) {
        if (r.type === "attributes" && r.attributeName?.startsWith("data-")) window.__states.changes.push({ at: now, path: path(r.target as Element) });
        if (r.type === "childList") r.addedNodes.forEach((n) => { if (n instanceof Element) window.__states.changes.push({ at: now, path: path(n) }); });
      }
    }).observe(document, { subtree: true, childList: true, attributes: true });
    document.addEventListener("animationstart", (e) => {
      window.__states.animations.push({ at: performance.now(), path: path(e.target as Element), name: (e as AnimationEvent).animationName });
    }, true);
  });
}

export const readStateLog = (page: Page): Promise<StateLog> => page.evaluate(() => window.__states);
```

```ts
// web/e2e/motion-state.spec.ts
import { expect, test } from "@playwright/test";
import { campaignOf, readStateLog, ready, REPLAY, watchStateChanges, type StateLog } from "./world";

const WINDOW_MS = 150;
/** Infinite state animations: they started when their state did and keep going while it holds (ringing, waiting). */
const STANDING = new Set(["ring", "breathe"]);

/** Every animation must start within 150 ms of a data-* change on its element or an ancestor, or before load (spec §3.8). */
function unexplained(log: StateLog): string[] {
  return log.animations
    .filter((a) => !(log.loadAt < 0 || a.at <= log.loadAt + WINDOW_MS))
    .filter((a) => !log.changes.some((c) => Math.abs(c.at - a.at) <= WINDOW_MS && (a.path === c.path || a.path.startsWith(`${c.path}/`))))
    .filter((a) => !STANDING.has(a.name.replace(/^_?(.*?)_[\w-]+$/, "$1")))
    .map((a) => `${a.name} on ${a.path} at ${Math.round(a.at)} ms`);
}

test("the landing run: every animation is a state change", async ({ page }) => {
  await watchStateChanges(page);
  await page.goto("/");
  await ready(page, "/");
  await page.waitForTimeout(19_000); // the whole recorded run plays once (fill time 18 s)
  expect(unexplained(await readStateLog(page))).toEqual([]);
});

test("the replay played across the booking: every animation is a state change", async ({ page }) => {
  await watchStateChanges(page);
  await page.goto(REPLAY);
  await ready(page, REPLAY);
  const slider = page.getByRole("slider", { name: "Position in the run" });
  await slider.focus();
  await page.keyboard.press("Home");
  for (let i = 0; i < 16; i++) await page.keyboard.press("ArrowRight");
  await page.getByRole("button", { name: "Play" }).click();
  await expect(page.getByRole("heading", { name: "Booked: Minh for Mrs. Alvarez" })).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1_600);
  expect(unexplained(await readStateLog(page))).toEqual([]);
});

test("a reload of a covered Board animates nothing (Review Focus 4)", async ({ page, request }) => {
  await watchStateChanges(page);
  const path = `/board/${await campaignOf(request, "filled")}`;
  await page.goto(path);
  await ready(page, path);
  await page.reload();
  await ready(page, path);
  await page.waitForTimeout(1_000);
  const log = await readStateLog(page);
  expect(log.animations.filter((a) => /settle|rise/.test(a.name))).toEqual([]);
});
```

(CSS Modules hash keyframe names, e.g. `_ring_1x2y3`; the `replace` strips that so the `STANDING` set matches. The replay case is the same booking crossing `motion.spec.ts` uses for the moment of covering: the Board's live fill and the replay share `useSnap`.)

(The band's warming is a CSS transition keyed to `data-warm`, not an animation: it never reaches `animationstart`, and the unit test in Task 8 pins that it changes only with the receipt.)

- [ ] **Step 3: Write the palette gate (spec §3.0)**

```ts
// web/e2e/palette.spec.ts
import { expect, test } from "@playwright/test";
import { gatePages } from "./pages";
import { ready } from "./world";

const SPARK = "rgb(242, 107, 29)"; // --spark: decoration, or --on-spark text only (white on it is 3.05:1)
const ON_SPARK = "rgb(15, 27, 45)"; // --on-spark

test("no text sits on --spark unless it is ink, and no night surface is left (spec §3.0, ruling B17)", async ({ page, request }) => {
  for (const p of await gatePages(request)) {
    await page.goto(p.path);
    await ready(page, p.path);
    const found = await page.evaluate(([spark, ink]) => {
      const bad: string[] = [];
      /** The colour a text node is painted on: the nearest ancestor with a background that is not transparent. */
      const groundOf = (el: Element | null): string => {
        for (let e = el; e; e = e.parentElement) {
          const c = getComputedStyle(e).backgroundColor;
          if (c !== "rgba(0, 0, 0, 0)" && c !== "transparent") return c;
        }
        return "rgb(255, 255, 255)";
      };
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const text = n.textContent?.trim();
        if (!text) continue;
        const el = n.parentElement!;
        const cs = getComputedStyle(el);
        if (cs.visibility === "hidden" || cs.display === "none") continue;
        if (groundOf(el) === spark && cs.color !== ink) bad.push(`${el.tagName.toLowerCase()} "${text.slice(0, 40)}" is ${cs.color} on --spark`);
      }
      if (document.querySelector(".night, [data-sky]")) bad.push("a night surface (.night or [data-sky]) is still in the page");
      return bad;
    }, [SPARK, ON_SPARK] as const);
    expect(found, p.name).toEqual([]);
  }
});
```

(The unit gates already prove the colours: Task 3's contrast pairs and `orangeStateViolations`, Task 10's `monoOutsideDisclosures`. This gate checks what the browser actually paints, on every page of the matrix, after hydration.)

- [ ] **Step 4: Run the gates**

Run: `npm run build && npm run e2e -- plain-language.spec.ts motion-state.spec.ts palette.spec.ts`
Expected: PASS. A failure names the word (plain language), the animation and element (motion), or the text and its colour (palette). Fix the source, never the rule list, the window or the colour.

- [ ] **Step 5: Commit**

```bash
git add web/e2e/plain-language.spec.ts web/e2e/motion-state.spec.ts web/e2e/palette.spec.ts web/e2e/world.ts
git commit -m "test(web): gates for plain words, motion that means a state change, and the palette

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 13: Final gates, the screenshot matrix and the handoff note

Spec §6 (web) and §7. Nothing ships on tests alone: the controller looks at the pictures and reads every word.

**Files:**
- Modify: `web/e2e/pages.ts` (more Board states), `web/e2e/screens.spec.ts` (the landing's first frame with motion allowed, and the first-viewport assertions of spec §3.3)
- Create: `docs/superpowers/handoffs/2026-12-10-covered-plan-2b-web.md`

**Interfaces:**
- Consumes: everything above; 2a's `gatePages(request)` (`web/e2e/pages.ts`), which axe, zoom and the matrix all read.
- Produces: the screenshot set under `reports/ui-review/screens/` (git-ignored, uploaded by CI) and the handoff note.

- [ ] **Step 1: Extend the screenshot matrix**

`web/e2e/pages.ts` already lists landing, status, replay, board-filled, board-held, board-escalated, board-missing, not-found, and (Task 6) sign-in and invite-expired. Add the open invite (opening the page does not use the token):

```ts
    { name: "invite-open", path: `/invite/${E2E_INVITES.open}` },
```

In `web/e2e/screens.spec.ts` the 2a loop runs under reduced motion, so the landing shot is the covered last frame. Add the first frame, with motion allowed, at every width, after the loop. It also asserts spec §3.3's first viewport: on the light canvas, the whole offer (eyebrow, headline, lead, both buttons, honest line) fits the first screen at every width, and the product frame starts under it.

```ts
for (const [width, height] of WIDTHS) {
  test(`landing first frame at ${width}px`, async ({ page }) => {
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/");
    await ready(page, "/");
    const hero = page.locator("section[aria-labelledby='hero-heading']");
    // The light canvas, and no night hero (spec §3.0, §3.3).
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(250, 248, 243)");
    await expect(page.locator(".night, [data-sky]")).toHaveCount(0);
    // The hero holds exactly one product frame: the Board itself.
    await expect(hero.locator("[data-frame]")).toHaveCount(1);
    await expect(hero.locator("[data-frame]").getByRole("list", { name: "Who Covered called at once" })).toBeVisible();
    // The whole offer is in the first viewport.
    const honest = hero.getByText("Built on Twilio Voice", { exact: false });
    const parts = [
      hero.locator(".eyebrow").first(),
      hero.getByRole("heading", { level: 1 }),
      hero.getByText(/^When a caregiver calls in sick/),
      hero.getByRole("link", { name: "See a morning, start to finish" }),
      hero.getByRole("button", { name: /Take the call yourself/ }),
      honest,
    ];
    for (const part of parts) {
      const box = (await part.boundingBox())!;
      expect(box.y + box.height, `${await part.textContent()} at ${width}px`).toBeLessThanOrEqual(height);
    }
    // The frame starts under the copy, never beside or over it.
    const honestBox = (await honest.boundingBox())!;
    expect((await hero.locator("[data-frame]").boundingBox())!.y).toBeGreaterThan(honestBox.y + honestBox.height);
    await page.screenshot({ path: join(OUT, `landing-first-frame-${width}.png`), fullPage: true });
  });
}
```

(`expect` joins the `@playwright/test` import if the 2a file does not already import it. Bounding boxes are relative to the viewport, and the page is at its top after `goto`.)

- [ ] **Step 2: Run every gate on a production build**

Run:

```bash
npm run typecheck && npm test && npm run build && npm run web:size && npm run e2e && npm run lhci
```

Expected, all unchanged from 2a and never raised:
- `web:size`: landing entry ≤ 105 kB gzip, heaviest route ≤ 125 kB, whole site ≤ 160 kB; the `forbiddenInEntry` check passes (no Board-only words, no "Sign in with your passkey", no `@simplewebauthn` in the landing entry).
- e2e: axe on every page in the matrix, keyboard, reduced motion, 200 % and 400 % zoom with no clipped text, no-JS landing, passkey (virtual authenticator), hold, motion, plain-language, motion-state, palette.
- lhci: medians of 3 runs at the 2a thresholds (Performance ≥ 95, Accessibility = Best Practices = SEO = 100; CLS = 0).

A failure is fixed in the source. If a fix would need a threshold change, stop and report it to the controller instead.

- [ ] **Step 3: Take the screenshots**

Run: `npm run e2e -- screens.spec.ts`
Expected: 11 gate pages × 4 widths + 4 first-frame shots = 48 PNGs in `reports/ui-review/screens/`, no sideways scroll and no clipped text (the 2a assertion).

- [ ] **Step 4: The controller looks (not a subagent, not a script)**

Open every 1440, 768 and 390 shot with the Read tool and look at each one through three lenses, writing one line per finding:
1. **Owner, 06:00, phone (390).** Within the first 844 px of `landing-first-frame-390`, on paper: the pill eyebrow, the headline with its sunrise second line, the lead, both full-width buttons and the honest line; the product frame starts right under them. In `board-held-390`, "Needs you" sits directly under the shift card and the hold control is in the first viewport. Nothing says Covered or booked before the receipt.
2. **Second reader (Lan, the family).** Lan's floating card and "Lan hears" are readable; names are names, never pronouns; settled people read in secondary text colour, never faded.
3. **Judge, 10 seconds.** The landing proves "three people called at once, first yes wins" from the frame alone; the loop reads 01 Hears → 04 Books and tells; the one dark band carries one big number from the run; the Board shows who is covering and how fast.
4. **The writesonic bar (spec §3.0, ruling 15).** Next to `research/UI_REFERENCES_2B.md` §4: one accent, used only for actions and highlights; white 16 px cards; pill eyebrows; generous section rhythm; nothing orange means a state; no logos, ratings, testimonials or badges. Next to §5 (gallery patterns): the hero's phase tabs sit above the frame with their times; each loop stop shows one quote and one chip; the Covered column stands above the table; the limits ✕s are ink; on the Board the times sit on the right of the rail, the source label beside the clock, an open shift is hatched, and Technical details is last.

Then read every word on every 390 shot: broken escapes (`00a0`), "undefined", "NaN", ids or tool names outside Technical details / For engineers, double spaces, a sentence that contradicts another on the same screen. Each finding becomes a fix with a test, then re-run Steps 2–3 for the affected page.

- [ ] **Step 5: Write the handoff note**

```markdown
<!-- docs/superpowers/handoffs/2026-12-10-covered-plan-2b-web.md -->
# Covered Plan 2b (web): handoff

## Shipped
- Plain words by default; engineer detail behind "For engineers" (landing) and "Technical details" (Board).
- Landing hero: the Board itself in a product frame on a peach band, playing the recorded run, with Lan's floating call-in card; the band warms only with the receipt. Below it, the §3.4 loop (01 Hears → 04 Books and tells), one ember proof band and one ember limits band, every number from the run.
- The §3.0 palette: light warm canvas, `--sunrise` for actions only, orange never a state; the night palette is gone.
- Board: shift card, Needs you (only when needed), Who we're calling, What happened, Why these people.
- The moment of covering on a live fill; never on reload.
- Staff passkeys: invite → enroll → sign in → 7-day session; `npm run staff:invite`.
- Gates: plain-language, motion-state and palette e2e; unit guards for orange-as-state and mono outside the disclosures.

## Rulings (from the plan's ledger)
<copy the B1–B24 table from the plan, with any added during execution>

## Budgets at handoff
<paste the web:size table and the lhci medians from Step 2>

## Screenshot review
<one line per finding from Step 4 and its fix commit>

## Open
- The "Take the call yourself" CTA stays disabled until a public number exists.
- SESSION_SECRET must be set in production before the first invite (startup fails without it).
```

Fill the three `<…>` blocks with the real output from this task's steps before committing (they are filled at execution time from measured output, not written in advance).

- [ ] **Step 6: Commit**

```bash
git add web/e2e/pages.ts web/e2e/screens.spec.ts docs/superpowers/handoffs/2026-12-10-covered-plan-2b-web.md
git commit -m "docs: Plan 2b web handoff with budgets and screenshot review

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

(Never `git add .impeccable/` or `reports/`.)

---

## Self-review

**Spec coverage.**
- §0 (plain words, the owner first): Tasks 1, 2, 9, 10, 12.
- §3.1 (older eyes, ≥17 px): Task 10's board-css test.
- §3.2 (vocabulary table, plain-language rules): Task 1; gate in Task 12.
- §3.0 (visual language: palette and stated ratios, one accent, one dark band, Geist 600, -0.04em, pill eyebrows, 16 px cards, full-width buttons on phones): Task 3 (tokens, contrast proofs, `orangeStateViolations`, type and shapes), Task 8 (light hero), Task 9 (loop, ember bands, footer, night deleted), Task 10 (Board, `monoOutsideDisclosures`), Task 12 (palette gate), Task 13 (first viewport, lens 4).
- §3.3 (hero: product frame playing the run, Lan's floating card, 720 ms warming, stamp, CTAs, honest line): Tasks 8, 9; first viewport in Task 13.
- §3.4 (the loop, computed numbers, comparison, Built for, ember bands, closing CTA, For engineers): Task 9.
- §3.5 (first line: the §3.0 language on the Board): Task 10, Steps 5–6. (Layout, shift card, people, Needs you, Why, Technical details, moment of covering): Tasks 10, 11.
- §3.5 Gallery patterns (950fc1e): event rail, Next line, hatched "Not covered yet", empty Board as good news, source label beside the clock, Technical details last and remembered: Task 10 Step 7; signed-out Board frame: Task 7; hero phase tabs: Task 8; step vignettes, raised comparison column, limits ✕ in ink: Task 9.
- §3.6 (sign-in, invite, owner panel, chip, signed-out states): Tasks 6, 7. The invite's single card, `/sign-in`'s one button and the error cards' "whom to ask": Task 6; `invitedBy`: Task 5.
- §3.7 (source labels): Task 7.
- §3.8 (motion tokens, motion means state): Task 3; gate in Task 12.
- §4 (staff, passkeys, staff_sessions, staff_invites): Task 4.
- §5 (SESSION_SECRET): Task 4.
- §6 web gates: Tasks 12, 13.
- §7 cut order: noted on Task 9 (cut 5); the hero, Board, auth and gates are never cut.
- §9 rulings 7–11: B-series rulings 7–11 and Tasks 5, 6, 8, 10, 11. Ruling 15 (writesonic direction): rulings B14–B24 and Tasks 3, 6, 8, 9, 10, 12, 13.

**Placeholder scan.** The only `<…>` blocks are in Task 13's handoff note. They are filled from measured output at execution time, and the step says so. Four steps also say "check X before pinning":
- the demo weekday (Task 10);
- the first instant's events (Task 8);
- the slider helper (Task 12);
- the live-fill helper option (Task 12).

Each names the exact command or fallback.

**Type consistency.**
- `PersonState` is defined in Task 1 and used in Tasks 8, 9 and 10.
- `FrameCast`, `HeroFrame`, `FramePerson`, `NOT_CALLED` are defined in Task 8 (`hero-frame.ts`) and reused by Task 9's `loop.ts` (`callSteps` folds each prefix through `heroFrame`), so the hero and 03 Calls can never disagree on a word.
- `StateLook` / `Tone` come from `web/src/ui/state-words.ts` in Tasks 8, 9 and 10; `EventType` from `@shared/events` in Task 9's `ComparisonRow`.
- `orangeStateViolations` (Task 3) and `monoOutsideDisclosures` (Task 10) share `stripComments`, `splitTop` and `withoutKeyframes` in `web/test/guards.ts`.
- `ProductFrame`'s `data-warm` / `data-warm-motion` are read by Task 8's hero tests and Task 13's screens; `[data-frame]` by Tasks 8, 12 (motion) and 13.
- `personLook(lane, booking)` takes `{status, receipt}` in Tasks 1, 8 and 10.
- `CrossfadeWord` is defined in Task 8 and reused in Task 10 (Task 9's 03 Calls draws static pills with the same tone rules).
- `SourceLabel` / `RunSource` are defined in Task 7 and used in Tasks 8, 9 and 10.
- `useFlip` is stubbed in Task 10 and implemented in Task 11 with the same signature.
- `BoardView` gains `source` and `campaignId` in Task 10, and both pages pass them.
- `ForEngineers` uses `data-engineers` and `TechnicalDetails` uses `data-technical`. Task 12 removes both attributes, and so does Task 10's `visibleText`.
- `E2E_INVITES` lives in `scripts/e2e-invites.ts` (Task 5) and is used in Tasks 6 and 13.
- `InviteInfo.invitedBy: string | null` is produced by Task 5's route and read by Task 6's invite page; every Task 6 fixture passes it.
- `PhaseTab` / `phaseTabs` / `currentPhase` are defined in Task 8's `hero-frame.ts` and used only by its `Stage`; `replayTimeline().startMs` is their origin, the same as the slider's.
- `Vignette` (`loop.ts`, Task 9) reuses `heroFrame`'s caller line and people looks, so the intro chips, the hero and 03 Calls cannot disagree; `sections.tsx` imports it as `VignetteData` beside its `Vignette` component.
- `Timeline` takes `now` (Task 10 Step 7), passed by `BoardView`; `railItems` reads `Lane.turns`, `Lane.reason`, `Lane.endedAt`, which exist in `src/shared/board-reducer.ts` today, and `Lane.decisiveLine` through `saidLine` (people.tsx), which the engine adds before Task 10.
- `SignedOutBoard` (Task 7) is used by `board-page.tsx` and `replay-page.tsx`.
- `ESCALATION_TEXT` (Task 2) and `ESCALATION_WORD` (engine-owned, read in Task 10) both cover `spend_ceiling`.

**Review Focus.** Each line is pinned by a test:
1. Hostile names: Task 1 vocabulary tests and Task 10 "names are untrusted".
2. Invite raced, expired or used: Task 5 store/route tests and Task 6 passkey e2e.
3. Passkey prompt cancelled, unsupported or network drop: Task 6 ceremony tests and e2e.
4. Reload never plays the moment: Task 11 unit test and Task 12 e2e.
5. Session expiry during approval: Task 7 approval 401 test and Task 5 idle boundary.
