# Plan 2a web: handoff

The branch `feat/plan-2a` holds the whole Plan 2a web (17 tasks). It starts at d3b28ca and ends at a4a1284. Plan 2b inherits it.

## State at a4a1284

| Gate | Result |
|---|---|
| Unit tests | 993 passing |
| e2e | 29 passing |
| Typecheck | clean |
| Lighthouse (lhci) | medians 1.0 on `/`, `/status` and the recorded replay; CLS 0 |
| JS size, gzip | landing 90.6 kB, heaviest route 99.6 kB, all JS 102.7 kB |
| JS size budgets | 105, 125 and 160 kB |

Review status:

- Every task passed its task review.
- An opus model ran the final whole-branch review, then one fix wave (F1 to F15) went in.
- A scoped re-review of that wave came back clean.

Only simulated runs (SIM) exist. Nothing has placed a real phone call, there is no public number, and nothing is deployed.

## Must land in Plan 2b before the named step

### Before `approve` is wired into `src/main.ts`

- Add staff auth to `POST /api/campaigns/:id/approve`.
- Make `approve()` await followUp against the 15 s timeout with a real dialer.

### Before real calls land in the demo sandbox

- Gate `/api/campaigns/:id/events`, the full transcripts.
- Add a cap on concurrent SSE streams; each one polls SQLite every 1 s.
- Add HSTS.

### Engine changes

- Thread `source` into StreamSnapshot and CampaignSummary, so the Board stops hard-coding `source="sim"`.
- C10: `boardAt` folds by id but filters by `at`.
- The reducer's `line()` and `mapLane` are O(n) per event.

### Polish, parked

- Memoise the replay frames.
- Remove the visual voids in section 01 and section 06, and on empty lane cards.
- Fix the +5 px growth of the hold card.
- Make the "Simulated clock" caption stronger.
- Add a back/forward focus test to the e2e suite.

## Every ruling made during the web plan (verbatim from the SDD ledger)

Each ruling reads: decision, then why, then what it costs if wrong.

- adopt P1–P18 exactly as written in preflight.md lines 171–188; each is carried into the dispatch of the task it names — the plan was verified against a reconstructed engine, the real one differs — cost if wrong: per-P costs in preflight.md (worst: P16 flaky hold/axe/screen gates; P15 a fake $0.00 spend on /status).
- P1 is global — the engine is never edited to fit the web plan; any break is patched in the web task — cost if wrong: engine contract churn.
- patch the plan-mandated boundary hole in Task 1 (containment check + cases) — it is the exact risk the test exists for — cost if wrong: none.
- close both plan-mandated gaps now in a fix round, before any component adds transitions — guards are cheapest before the first violation — cost: one round.
- impeccable hook "overused-font" for Geist / Geist Mono / Instrument Serif suppressed via ignore-value (.impeccable/config.json) — brand fonts named by spec §2.4, brand approved by the user — cost if wrong: none (the hook still fires on any other overused face).
- 2a campaign reads are scoped to the server's configured sandbox; a foreign-sandbox id gets the same 404 as an unknown id (no existence oracle). Plan 3 Try it may revisit capability-link reads — spec: each run its own sandbox, no login — cost if wrong: a legit cross-sandbox share link 404s until Plan 3.
- the stream's listener becomes a trigger for the shared catch-up read (forCampaign(id, sent)) instead of sending the published event directly — W16's "events from another writer still arrive" and RF1's "never misses one" outrank the brief's send code — cost if wrong: one indexed query per published event per open stream.
- no per-DB epoch in SSE id: — Task 11 never reads id: (verified), but production ids are cmp_<uuid> so a rebuilt DB answers 404; only cmp_demo_run is reused and its SIM rebuild is deterministic — cost if wrong: a client that held a demo stream across a non-deterministic rebuild could skip events until reload.
- static.ts compresses with built-in node:zlib (br q11 / gzip 9, cached per file+mtime, Vary), strong ETag + 304, no new dependency — global gzip budgets and the Lighthouse ≥0.95 gate (T17) are measured against this server on Fly, which does not compress — cost if wrong: ~60 lines plus first-request compression latency (one-time per file per process).
- keep "It's at 214 Pine Street." (event 32, agent → Minh after won) in the recorded run — the engine reveals address and care notes only in a won result (src/tools/candidate.ts:38), the seed is fictional, the run is labelled SIM, and showing it demonstrates the privacy rule — cost if wrong: a viewer reads a fictional street as a real one; mitigated by the SIM label.
- quiet lane-state glyphs encode meaning group (said no / not reached / stopped by Covered / not allowed / call ended / time limit), the word names the exact state; a test forbids two groups sharing a glyph — premium-product-ui §3.1 "same hue → differ in shape" without nine near-identical icons — cost if wrong: two states in one group still read alike at a glance until the word is read.
- P4 — the `partial` roster state stays driven by PARTIAL_PENDING (not filtered by open offers) — reviewer proved PARTIAL_PENDING with all offers superseded is unreachable (supersede only on shift.filled → terminal), and filtering would contradict the brief's own test — cost if wrong: a dashed "part offered" block with no hatch on synthetic data only.
- times bind with U+00A0 written as a \u00A0 escape (premium-product-ui §6.2; Task 8/9 briefs) and every brief's non-ASCII literals are audited against shipped code — a write tool normalised NBSP to space — cost if wrong: "8:00 a.m." wraps mid-label on narrow screens.
- no shift-length cap; tick step scales with span (1 h → 2/3/4/6/12 h → per-day), ≤ ~13 ticks, hard cap on tick count not shift length, ticks on local clock hours — engine/seed impose no length limit and home care has 24–48 h live-in shifts — cost if wrong: coarser ticks on very long shifts.
- lane "booked" derives from the receipt's attemptId (laneBooked) and "shift taken" from FILLED+receipt (shiftTaken) — a board-level flag mislabels the transient second winner — cost if wrong: one extra prop through Tasks 11/15.
- a board with no ranking data shows "Nobody was called." plus the escalation reason instead of zero counts — the reducer has no "ranked" flag and the 0 was never computed — cost if wrong: a truly-ranked-nobody-eligible board could read "Nobody was called" if its lists are all empty (still true).
- the Plan 2a live Board passes source="sim" with a comment; Plan 2b adds `source` to StreamSnapshot/CampaignSummary through the engine — 2a has no live dialer, the stream carries no source, and P1 forbids engine edits now — cost if wrong: a 2a board hides real latency (fails safe).
- client folds every delta with id > board.lastEventId and does not reject id gaps — events.id is store-wide AUTOINCREMENT so per-campaign ids always have holes; server sends in id order per connection — cost if wrong: none found (reviewer verified with a real EventSource).
- the 2a Board shows a mono "Simulated run" tag from the same source constant as the lanes, and the connection badge reads as connection state ("Updating live"/"Reconnecting"/"Closed") — Global Constraint: SIM always labelled, no bare "live" claims — cost if wrong: none; Plan 2b swaps one constant.
- route-level code splitting (React.lazy for Board/Replay/Status, LandingPage eager because "/" hydrates) lands in Task 15, not Task 11 — Tasks 13/15/16 edit app.tsx by exact find strings; projected landing ≈ 96–99 kB of 105 without splitting — cost if wrong: thin budget headroom until Task 15; patch Task 16's app.tsx find strings when splitting.
- approve body carries the on-screen hold's attemptId; the route folds in-scope events and refuses with a web-side "hold changed" result before calling the approver; the control locks while the stream is not live — spec §2.2 "phases follow the system" and honesty: approving Minh must never book Rosa — cost if wrong: a check-then-act window of milliseconds remains until Plan 2b moves the check into the engine's CAS.
- hold label is two layers (base --covered, aria-hidden --on-covered clipped by the fill) instead of the plan's colour switch — text ≥4.5:1 gate on every surface — cost if wrong: a few lines of CSS.
- Origin is compared to config.baseUrl's origin (scheme+host) when set — closes scheme mismatch and DNS-rebinding shape — cost if wrong: a misconfigured BASE_URL makes approvals return an honest 403.
- commits from here end with "Co-Authored-By: Claude Opus 5.5"; the 24 earlier branch commits carrying "Sonnet 5.5" are not rewritten — rewriting history costs more than attribution metadata is worth — cost if wrong: inconsistent trailers in history.
- add a ui ErrorBoundary (renders ErrorBox inside PageFrame) around the Replay Board and the live BoardView; loadReplayRun trial-folds the log and returns error if it throws — replay folds raw logs client-side, and the premium-ui "every state designed" rule forbids a blank root — cost if wrong: a few dozen lines.
- replay refuses logs spanning > 48 h or with any at before 2020-01-01 or unparseable — a call-out campaign lives minutes to hours; absurd spans make a decades-long slider — cost if wrong: a genuinely long campaign needs the bound raised.
- the Snap in replay fires only when playback crosses fillAtMs from below — a truncated 200 ms Snap reads as a glitch — cost if wrong: none.
- the caller's house word is "Call back planned" when a callback follow-up to the caller exists; "Heard it's covered" only otherwise — the engine only plans the callback; the page must not contradict "no phone rang" — cost if wrong: two pinned test strings change.
- CTA order overrides W9 — "Watch the simulated run" is the filled primary, "Take the call yourself" the quiet disabled second with reason "Opens once Covered has a public phone number." — 60-second test: the first action must work; no phone number exists yet — cost if wrong: swap back when Plan 2b has a number.
- remove transition-duration/delay overrides from base.css's reduced-motion safety net (keep animation overrides) — with transition-property:all they make colours interpolate (W23); components declare their own 120 ms opacity/transform crossfades, enforced by Task 2 guards — cost if wrong: a component without its own reduce rule would transition at full duration (guards catch it).
- font fallbacks use Chromium-measured size-adjust (400 → 102.2%, 600 → 99.9%) instead of Capsize's (which applied Arial Regular widths to Bold) — measured CLS 0 with preload at 360–1440 — cost if wrong: residual late-font CLS ≤0.0186 at one width when woff2 is slow; non-Arial platforms unadjusted (Liberation Sans/Arimo added).
- section 04 title "Where real runs will be listed", step 4 title "The first yes wins" — the brief's wording implied real runs exist / stated booking as general fact — cost if wrong: copy tweak.
- proof line narrow variant "Every event here is logged" (was "Everything here is recorded") — hand-written copy is not recorded — cost if wrong: copy tweak.
- lazy routes get a RouteBoundary (PageFrame + one h1, full-reload retry, one-shot vite:preloadError reload) — React.lazy caches rejected imports; a blank root is forbidden — cost if wrong: small.
- lastRealCallAt more than 5 min in the future is unreadable (line omitted, row "Time not readable") — only small clock skew is plausible; "just now" for 2099 is a fabricated live claim — cost if wrong: none.
- live line says "Live · last real call {ago}" only within 24 h; older reads "Last real call {ago}" without "Live"; slot reserves two lines below a 26em (em-based) viewport — "Live" 40 days later is false; em query respects text zoom — cost if wrong: a slightly taller hero gap on narrow phones.
- latency row label "Server reply time (median, 24 h)" with a muted hint that speech and network time are excluded — firstSendP50 is prompt→first relay text — cost if wrong: copy tweak.
- parseStatus stays lenient on an unparseable lastRealCallAt (row "Time not readable") rather than erroring the whole page — one bad field must not blank honest rows — cost if wrong: none.
- deviations accepted — largestLazyKb includes the shared chunk; reduced motion = 120 ms crossfade; aggregationMethod per assertMatrix entry; perf ≥0.95 + CLS 0 on all 3 lhci URLs; Snap merged into two-tab test; 27 specs — each is stricter or forced by lhci/spec — cost if wrong: none.
- NeedsScheduler copy by status — PENDING_APPROVAL "{firstName} said yes and is waiting on your approval."; ESCALATED "This call-out is with the scheduler now."; "nothing" line only when nothing is open — P14 copy from the run; a panel contradicting the hold card is a trust failure — cost if wrong: copy tweak.
- the clipped-content gate scans every element including aria-hidden; only explicit ellipsis-with-full-copy elements are allowlisted — sighted users see aria-hidden content; WCAG 1.4.4 is about lost content, not page scroll — cost if wrong: a few allowlist entries.
- 200% text-zoom sideways scroll fixed in this round (zoom spec is in hand) and gated at 20/24/32 px roots × 320/360/390 — cheaper now than in a fresh final-wave context — cost if wrong: one larger fix round.
- zoom-only reflow uses max-width 22em (352 px at default) — 360/390 at 100% keep the reviewed layout; 20/24/32 px roots stack — cost if wrong: a 320 px phone at 100% gets the stacked layout (acceptable, nothing clipped).
- commit c85839c keeps trailer 'Co-Authored-By: Claude Sonnet 5.5' (the implementer's own model, per its attribution reminder) — accurate attribution; amending rewrites a local commit for no gain — cost if wrong: one trailer line differs from the others.
- section 02 title becomes "Four steps"; the 0:18 moves into step 4 with "simulated" in the sentence — simulated-clock time read as a measured result is the P13 problem in another unit — cost if wrong: a less punchy headline.
- Board caps to the site frame (same max-width + padding as .frame) instead of a wide header/footer variant — one edge on every page; the 16/32/16rem grid fits 76rem — cost if wrong: a narrower Board at ≥1920.
- proof line keeps the spec's verbatim wording ("Every call, rule and booking here is recorded") — SIM calls are recorded events; the narrow variant stays as is — cost if wrong: a judge may read "call" as a phone call; one string to change.
- carried to Plan 2b, not fixed now — approve staff auth (must land before approve is wired in main.ts), SSE concurrency cap, HSTS, gating transcripts before real calls, replay memoisation, section 01/06 voids, lane min-height voids — none is reachable or false in a SIM-only 2a — cost if wrong: 2b must remember them (all in this ledger and the handoff).
- parked (no second fix wave) — .status 1rem vs .hint small gives +5 px card growth on hold (post-input, CLS-excluded); "Simulated clock" caption under the section 01 timer is low-emphasis; back/forward focus works but has no e2e — all cosmetic or test-only — cost if wrong: a 5 px nudge and a quiet caption in the demo; one-line CSS fix each.

## Preflight rulings P1–P18

- **P1 (all tasks). The baseline is the real engine at d3b28ca (tsc clean, 448/448). The plan's Self-review verification does not apply to engine-facing types.** Any compile or test break against `src/shared`, `src/coordination`, `src/domain` or `src/sim` is a plan defect, patched per this pre-flight in the web task. The engine is never edited to fit the plan. Per-task test counts stay as the plan states plus the tests added here. — why: the plan was verified against a reconstructed engine (C16), and C1–C4 prove the real one differs. — cost if wrong: implementers "fix" engine types to match the plan and break 448 passing tests and Plan 2b's contract.
- **P2 (Task 3). `buildFontsCss` rewrites Capsize's generated family names to the token names.** For example: `css.replace(/font-family: '([^']+) Fallback: [^']+'/g, 'font-family: "$1 Fallback"')`, or build the stack from Capsize's `fontFamily` and emit that same name into tokens. Add a test that every family named in `--font-*` has an `@font-face` with `size-adjust`. — why: as written, Task 3's own test fails and the metric overrides never apply. — cost if wrong: CLS on `/` > 0, so the lhci gate fails, and the fonts swap visibly.
- **P3 (Task 8). `LANE_STATE.talk_limit = { word: "Time limit reached", glyph: "clock", tone: "quiet" }`; the state-count test expects 20.** — why: compile error (C1/C2). — cost if wrong: Tasks 8–17 don't typecheck.
- **P4 (Task 9). Fixture gets `status: "open"`. `rosterGeometry`, `rosterLabel` and the `partial` roster state consider only `status === "open"` offers. Add one test showing a superseded offer is not drawn after FILLED.** — why: C4 compile error, C5 wrong drawing. — cost if wrong: a hatched "part offered" band over a covered shift.
- **P5 (Tasks 4, 9, 14). Interface and motion conformance.** Rig text says `withEvents`. `gap-pulse` becomes an opacity pulse of an overlay (`::after`). The street swaps `fill` instantly and fades lit layers by `opacity` only. — why: Global Constraint line 28 and W23 are binding, and W23's axe reasoning depends on colours never interpolating. — cost if wrong: reviewer rejection on the motion rule, and mid-transition contrast states axe never sees.
- **P6 (Task 10). `WRAP_UP.talk_limit = "call hit the time limit"`; `WRAP_UP.cancelled = "call stopped"`.** — why: compile error (C3), and the old copy asserts "shift taken" on cancelled/unfilled boards (C11). — cost if wrong: a false sentence on the Board.
- **P7 (Task 10). Follow-ups use an exhaustive `Record<FollowupKind, (to: string) => string>`:** family "Let {to} know", callback "Call {to} back", replacement "Call {to} back to confirm", hold_released "Tell {to} the hold ended". Key list items by index. Add a test for each kind. — why: handoff R1 asks for distinct wording, and the type is now 4-valued (C6). — cost if wrong: after an approval booking, Dana is told to "call Minh back" with no reason.
- **P8 (Task 10). The escalation block names its reason from a web-side exhaustive `ESCALATION_WORD: Record<EscalationReason,string>`.** For example: timer "Nobody said yes in time", waves_exhausted "Everyone called said no or didn't answer", no_candidates "Nobody can be called under the rules", safety "A call raised a safety concern", request "Someone asked for a person", shift_already_started "The call-out came after the shift started; nobody was called", shift_started "The shift started before anyone said yes", approval_pending "An approval is waiting for you". Also pluralise "needs approval" (D8). — why: C7 (the reducer's text map is private). — cost if wrong: the scheduler can't tell "approve now" from "find someone".
- **P9 (Tasks 8–13). Every web `switch` over an engine union ends in a `never` check.** — why: the engine adds kinds between plans (`scheduler.flag`, `talk_limit` both arrived this way). — cost if wrong: silent gaps like C6/C7 recur in Plan 2b.
- **P10 (Task 11). The Board renders a "Needs the scheduler" list from `board.flags` (and open `proposals`) in the right column, also on closed campaigns. `snap-dim` actually dims the other lanes (D4).** — why: handoff R1 and spec §3.1 "other lanes dim". — cost if wrong: flags that arrive after FILLED are only visible deep in the timeline, and the Snap misses half its meaning.
- **P11 (Task 13). `replayTimeline` takes `startMs`/`endMs` from the min/max of `at`, not from the first/last event by id. The `boardAt` id-vs-at ordering fix stays on the engine carry list.** — why: C10. The demo run is monotone (measured); live logs need not be. — cost if wrong: a live replay that starts mid-story or never reaches its last event.
- **P12 (Task 12). Timeout copy reads "Covered books {name} if the rules still allow it." The approve test awaits `h.coord.idle()` after the double approve.** — why: C17/C18. — cost if wrong: a promise the engine may not keep, and a detached effect leaking into later tests.
- **P13 (Tasks 7, 15). In a SIM run (`run.source === "sim"`), tool chips and the call path never show `ms`.** The detail reads "accept_shift: won · simulated, not timed". Line 7560's expectation changes to match. — why: ManualClock makes every `ms` 0 (C13), and the landing presents it as measured latency. — cost if wrong: a judge reads "0 ms" as a fabricated benchmark on the page whose whole pitch is "nothing is invented".
- **P14 (Task 15). Section copy.** Section 06 line → "Every name, time and quote in the run cards comes from the engine's event log, exported by a script, never typed by hand." Section 02's duration and the hero eyebrow's time come from the run. Section 03 shows all excluded people (8) or says "5 of 8". Step 1 says "finds the shift". — why: D5–D7, D13. — cost if wrong: an honesty claim that is itself false.
- **P15 (Tasks 4, 16). Plan 2a meters no spend (`addSpend` has no caller), so `/status` shows "Spend today: Not metered yet", and the lead drops "Nothing here is estimated".** Implementation: add `spendMetered: boolean` to `StatusReport` in Task 4's `src/shared/api.ts`. `buildStatus` returns `false` until Plan 2b wires metering. The web shows "Not metered yet" when it is false. Once spend is metered, show the values with an "est." mark, because the columns are estimates. Task 16's two spend expectations change to match. — why: C12, and handoff R1 "/status must not imply spend is 0". — cost if wrong: the public status page shows a fake-healthy $0.00 during real calls.
- **P16 (Task 17). `buildE2eWorld` also upserts `{ id: "r_waves", scope: "agency", subjectId: null, type: "wave_policy", params: { waveSize: 3, maxWaves: 2, ringTimeoutSeconds: 25, escalateAfterMinutes: 120, urgencyScaling: false } }` with the held campaigns' rules, and renames `ASK_FIRST` to id `r_approval`. The world test adds `expect(Date.parse(b.escalateAt!) - Date.parse(b.asOf!)).toBeGreaterThan(60 * 60_000)` for each hold.** — why: measured: the holds escalate 3m47s/5m47s/7m47s after the e2e server starts (C14). C15 depends on rowid order. — cost if wrong: hold/axe/screen gates pass or fail depending on runner speed, and the "board-held" screenshots show an escalation layout.
- **P17 (Task 17). Hygiene.** `.gitignore` gains `test-results/` and `playwright-report/`. The e2e coordinator gets `onError: coordinatorOnError(log)` from `src/app/coordinator-deps.ts`. `engines.node` becomes `>=22.19` (or the floor is documented). — why: D15, the detached-effect error path, C19. — cost if wrong: committed Playwright output, swallowed coordinator errors, and a misleading Node floor.
- **P18 (Tasks 15, 16). The prerender hydration test stubs `fetch` (resolving to an empty `StatusReport`), hydrates the same `<StrictMode><App/></StrictMode>` tree `entry-server` renders (and `main.tsx` should hydrate the same tree), and unmounts the root at the end.** — why: D14. — cost if wrong: a flaky "no console.error" assertion once `LiveLine` lands, and a leaked interval.
