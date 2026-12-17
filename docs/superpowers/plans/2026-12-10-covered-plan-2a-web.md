# Covered — Plan 2a (web track): Board, Snap, replay, landing and /status on SIM data — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Runs after the engine plan.** Execute this plan only once `docs/superpowers/plans/2026-12-10-covered-plan-2a-engine.md` is merged, or at least its Tasks 1–17 (CI workflow, schema, `/api/status`, the shared event union and Board reducer, the event store, booking, the campaign coordinator, recovery and the whole SIM campaign). Every task below imports those files unchanged; nothing here redefines `BoardState`, `CampaignEvent`, `foldEvents`, `boardAt`, `timeOpenMs`, `laneElapsedMs`, `escalationCountdownMs`, `LaneState`, `Receipt` or any other engine type.

**Goal:** Ship the web half of spec v2 phase 2a: a Vite + React app served by the existing Fastify server, with the "Dawn shift" design system, a live Board with the Snap driven by Server-Sent Events from the engine's event store, the replay scrubber, the hold-to-confirm approval, a first landing page whose 5 a.m. street is drawn in SVG and driven by a recorded SIM run, and `/status` — all gated by contrast, axe, keyboard, reduced-motion, screenshot, size and Lighthouse checks in CI.

**Architecture:** The web app lives in `web/` and is built by Vite into `dist/web/`; the landing is prerendered to static HTML and hydrated, every other route renders on the client from `app.html`. The browser imports the engine's pure `src/shared/*` modules through the `@shared` alias (types and the reducer only, enforced by a test), so live view, reload, replay and the landing hero all fold the same events with the same `foldEvents`/`boardAt`. The server adds read-only campaign routes, one SSE stream per campaign (a snapshot, then deltas, resumable with `Last-Event-ID`), an approval route that calls an injected `approve` function, and a small static-file handler; all of them read the engine's `EventStore`.

**Tech Stack:** Node 24, TypeScript 7, Fastify 5.12 (no new runtime dependency), React 19.3, Vite 8.4 with `@vitejs/plugin-react` 6.3, CSS Modules over one token file, vitest 5 (server project in Node, web project in happy-dom), Testing Library, Playwright 1.65 with axe-core, Lighthouse CI 0.16, self-hosted OFL fonts from `@fontsource`.

**Spec:** `docs/superpowers/specs/2026-12-09-covered-design-v2.md` (authority; §2 design language and the "Dawn shift" brand, §3.0 landing, §3.1 Board and the Snap, §3.5 replay, §3.6 /status, §6.1–6.2 layout and events, §9.3 web gates, §11 phase 2a "Web: tokens, Board + Snap + replay on SIM data"). The UI quality standard is the `premium-product-ui` skill (laws, §6.1 state matrix, §7 budgets, §8 review). Engine interfaces come from `docs/superpowers/plans/2026-12-10-covered-plan-2a-engine.md` Tasks 1, 3, 10, 11, 12, 13, 14, 15 and 17.

## Global Constraints

- Order: this plan starts after the engine plan's Task 17 is merged. It imports `src/shared/events.ts`, `src/shared/board-reducer.ts`, `src/coordination/events.ts` (`EventStore`), `src/coordination/clock.ts`, `src/coordination/campaign.ts` (`CampaignCoordinator.approve`), `src/coordination/recovery.ts`, `src/domain/booking.ts` (`ApproveOutcome`), `src/sim/campaign-sim.ts` (`runCampaignSim`) and `src/web/status.ts` exactly as that plan defines them.
- Layer rule (spec §6.1) kept: `src/rules` stays pure; `telephony`/`relay` know nothing of the domain. New for this plan: files in `web/src/**` import from outside `web/` only through `@shared/<file>` (which maps to `src/shared/`), and `src/shared/**` imports only `src/shared` files plus `import type` from `src/domain/types.ts`. A test enforces both (Task 1).
- No new runtime dependency (engine plan constraint). Everything the browser needs is bundled at build time, so React and its friends are devDependencies. New devDependencies, exact versions, all free and open source (checked with `npm view <pkg> version` on 2026-12-09): `vite@8.4.2`, `@vitejs/plugin-react@6.3.1`, `react@19.3.1`, `react-dom@19.3.1`, `@types/react@19.3.3`, `@types/react-dom@19.3.0`, `happy-dom@21.0.4`, `@testing-library/react@16.3.3`, `@testing-library/dom@10.4.2`, `@testing-library/user-event@14.6.14`, `@fontsource/geist@5.3.1`, `@fontsource/geist-mono@5.3.1`, `@fontsource/instrument-serif@5.3.1`, `@capsizecss/unpack@4.0.1`, `@capsizecss/core@4.1.3`, `@capsizecss/metrics@4.5.0`, `@playwright/test@1.65.2`, `@axe-core/playwright@4.14.1`, `@lhci/cli@0.16.1`.
- Brand "Dawn shift" (spec §2.4), verbatim: ink `#0F1B2D` "text, primary buttons, dark sections, footer"; paper `#FAF8F3` "page background"; covered `#0E6B50` "brand mark and the covered state only"; dawn `#C2700A` "open state and the gap; sparing highlights"; alert `#C42B3B` "escalation and failure only". "Twilio's red is not used". "No Twilio logo: text credit 'Built on Twilio ConversationRelay' only". "Every state also has a glyph and a word."
- Type (spec §2.4): "Geist 600 for display and UI (display tracking about −0.045em), Geist Mono for the machine voice, Instrument Serif italic for the human voice." Voices: "Product = Geist. Human = serif italic for what people said (rendered through the untrusted-text component: text node only, cleaned, truncated, `<bdi>`). Machine = Geist Mono, tabular numerals, for tool calls, ids, latency, times."
- Fonts are self-hosted woff2 files copied byte for byte from the `@fontsource` npm packages (official OFL builds); no Google Fonts or any third-party request at build time or runtime.
- Proof line on every page, mono, not dismissible: "Every call, rule and booking here is recorded · how it works →" (the arrow is drawn as an icon, not a character).
- Anti-patterns banned (spec §2.4): "purple/neon on black, glow, glass, vanity KPI rows, fake waveforms, chat bubbles with typing dots, confetti, orbiting nodes, emoji status, hidden engineering."
- Honesty: no fabricated metrics, testimonials, phone numbers, dates or "live" claims. Every number on screen is computed from events, the API or a test. Anything that comes from a SIM run is labelled "Simulated run"; lanes voiced by AI say "played by AI".
- Board (spec §3.1): shift hero with a mono timer "Time open 0:38" that "freezes into 'Covered in 0:41'"; left ~25% "Why these people", centre ~50% lanes, right ~25% "What happened", "Lan hears", escalation countdown, mode. The Snap is "~1.2 s, once"; "Reduced motion: 120 ms crossfades, colour and text still change". "State comes from the shared event reducer (§6.2): reload mid-campaign shows the same state."
- Hold to confirm (spec §2.2): "a 600 ms hold on 'Hold to confirm Minh'. Phases follow the system: `holding` → `booking` (compare-and-set) → `notifying` (call to the replacement) → `done`; `done` appears only after the booking row is written and shows the booking id and time. Enter confirms immediately, Space holds, assistive-technology clicks confirm, a plain mouse click does nothing."
- Motion animates only `transform` and `opacity`; every motion means a state; reduced motion turns every transition into a 120 ms crossfade and never removes information.
- Budgets (gates, never loosened to pass): contrast text ≥ 4.5:1 on every surface, body on page ≥ 7:1, borders and focus ≥ 3:1; first-load JS (gzip) landing ≤ 105 kB, any other route ≤ 125 kB, all JS ≤ 160 kB; Lighthouse mobile on `/`: Performance ≥ 0.95, Accessibility = 1, Best Practices = 1, SEO = 1, CLS = 0, median of 3 runs; axe clean (WCAG 2.2 AA tags) on every route and main state.
- Tests make no network calls. Playwright runs against a local server over a SIM database built by `scripts/e2e-server.ts`. No paid service is used anywhere.
- Commits: `git add` of the specific files listed in the step; conventional message; every commit message ends with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **A stream that reconnects after a drop or a server restart** (`Last-Event-ID` behind the store, equal to it, or ahead of it because the database was rebuilt) → the server sends exactly the missing events, or a fresh snapshot when the id is unknown; the Board never duplicates a lane or a timeline line and never misses one. Tests in Task 5 (server) and Task 11 (client).
2. **Hostile or odd transcript text** (HTML and script tags, `U+202E` bidi overrides, zero-width characters, a 5,000-character turn, emoji ZWJ sequences) → shown as plain text in its voice, direction-isolated, truncated on a grapheme boundary, never as markup or a link. Tests in Task 8 and Task 10.
3. **Double confirmation of an approval** (Enter followed by the click the browser synthesizes, Space held past 600 ms then Enter, two tabs approving the same hold) → at most one request per control, the second tab is told plainly that nothing is waiting any more, and `done` shows only with a booking id and time. Tests in Task 12.
4. **Malformed, unknown or oversized campaign ids and paths** (`/board/..%2F..%2Fetc`, a 500-character id, `/assets/../package.json`) → a designed 404 page, or a JSON 404 (414 from Fastify's router for ids over 100 characters), never a file read outside `dist/web` and never a 500. Tests in Task 4 and Task 6.
5. **A reader whose device clock is minutes off** → "Time open", lane timers and the escalation countdown use the server's clock offset from the stream snapshot, so they never show negative or jumping values. Test in Task 11.

## State matrix (premium-product-ui §6.1)

Every surface has each state designed and tested. A cell names the words on screen and the task whose test proves it.

| Surface | Loading | Empty | Error | Partial or stale | Success | Disabled |
|---|---|---|---|---|---|---|
| Board `/board/:id` | Skeleton "Loading the Board" (11) | — a campaign always has its call-out event | Designed 404 "No campaign with this id" (11); "The Board lost its connection" with Try again (11) | "Reconnecting" chip while the stream retries; resumes from `Last-Event-ID` without duplicates (5, 11) | Receipt "Booked: Minh for Mrs. Alvarez", the Snap once (10, 11, e2e 17) | Hold control with its reason when the server has no coordinator (12) |
| Hold to confirm | — | Card absent when nobody is held (12) | "Not booked: …" for lost, ineligible, closed, no hold, 403, 404, 501 (12) | "Hold a little longer to confirm." after a short press (12, e2e 17) | `done` only with booking id and time (12, e2e 17) | `aria-disabled` while booking and after a final answer (12) |
| Replay | Skeleton "Loading the replay" (13) | — | "No campaign with this id"; "Couldn't load the replay" with Try again (13) | Any second of the run via the scrubber (13) | Last frame with the receipt (13, e2e 17) | — |
| Landing `/` | Prerendered: no loading state (15) | Section 04 "No real runs yet" next to the simulated run (15) | — static | Live line absent until a real call exists (16) | Hero plays the run once; reduced motion shows the last frame and every event (14, e2e 17) | "Take the call yourself" disabled with "Opens when the phone line is live." (14) |
| `/status` | Skeleton "Loading status" (16) | "None yet", "Not run yet", "No calls in the last 24 h", "No ceiling set" (16) | "Couldn't load the status" with Try again (16) | — | Real values with n (16) | — |
| Unknown path | — | — | "Nothing here" page with HTTP 404 (6, 8) | — | — | — |

## Rulings on spec ambiguity

Each ruling: decision — why — cost if wrong.

- **W1 A hand-written router** (`src/shared/routes.ts` + `web/src/router.tsx`) instead of React Router — four routes, no nesting, ~20 kB gzip saved on the landing budget, and the server's SPA fallback reads the same route table — cost if wrong: swap in a router when Try it adds nested routes (Plan 3).
- **W2 CSS Modules over one token file, no Tailwind** — the token file *is* the palette (nothing to replace), component styles stay scoped with zero runtime, and state is drawn from `data-*` attributes that tests can also read; a test bans raw colours outside the token file — cost if wrong: more small CSS files than utility classes would need.
- **W3 happy-dom, not jsdom, for component tests** — `jsdom@31` requires Node ≥ 24.15 and the development machine runs 24.12; happy-dom 21 supports Node ≥ 20 — cost if wrong: a DOM API gap shows up as a test that must move to Playwright.
- **W4 No `@fastify/static`** — a 70-line handler (`src/web/static.ts`) serves `dist/web` with path containment, hashed-asset caching and security headers, keeping the engine plan's "no new runtime dependency" — cost if wrong: swap to the plugin later.
- **W5 The approval route exists now with an injected `approve` function.** The engine exposes `CampaignCoordinator.approve({ campaignId })` (engine Task 14) but builds no coordinator in `src/main.ts`; Plan 2b does. Until Plan 2b passes `approve: async (id) => toApproveResult(await coordinator.approve({ campaignId: id }))` to `buildServer`, the route answers 501 and the hold control says why it is disabled. The e2e server (Task 17) builds a real coordinator over the SIM database, so the real path is exercised in CI — cost if wrong: none for 2a.
- **W6 The approval route is guarded by a same-origin check only.** Staff auth (spec §13 "demo admin token") is not in 2a — cost if wrong: someone with the URL of a held demo campaign could approve it; only SIM data exists until 2b, which must add the token before real campaigns.
- **W7 The recorded run renames ids only.** `scripts/record-run.ts` runs the engine's `runCampaignSim` and rewrites `cmp_<uuid>` → `cmp_demo_run`, `att_<uuid>` → `att_1…`, `bk_…`, `po_…`, `pr_…` likewise, and renumbers event ids from 1; nothing else changes, and a test regenerates the fixture and compares it byte for byte — cost if wrong: none.
- **W8 The recorded run's goals and ring times are SIM inputs chosen to tell spec §3.0's story** (Rosa declines, Grace's voicemail picks up, Minh says yes) with ordinary ring durations. The page shows the time-to-fill the SIM produced — not the spec's illustrative "0:41" — and labels the run "Simulated run" — cost if wrong: the hero's numbers differ from the video script until a real run is recorded.
- **W9 Try it is out of scope**, so the landing's primary CTA "Take the call yourself" renders disabled with its reason ("Opens when the phone line is live"), the secondary CTA is "Watch the simulated run" (it reads "Watch a real run" only when the recorded run's `source` is `live`), and the scenario chips and floating "Call Covered" button are omitted — cost if wrong: the landing's first CTA is unusable until Plan 3.
- **W10 Landing cards never invent content.** Section 01's transcript is the run's real transcript, and the ✂ mark appears only on turns the data marks interrupted (none in SIM); the family-call card shows the planned family line and says "Audio arrives with real calls"; section 04 "Real runs" shows an honest empty state next to the labelled simulated run; section 05 lights only the steps the run actually took and draws telephony steps unlit with "not in a SIM run" — cost if wrong: a judge sees fewer flourishes until real calls exist.
- **W11 Only `/` is prerendered.** It carries the Lighthouse gate; Board, replay and status depend on live data and render from `app.html` with designed loading states — cost if wrong: those routes paint a skeleton first.
- **W12 Fonts: Geist 400 and 600, Geist Mono 400, Instrument Serif 400 italic, latin subset only** (~58 kB in total, two Geist files preloaded). All demo names are ASCII; untrusted text in other scripts falls back to system fonts, and a test proves every character of our own copy is inside the subset — cost if wrong: add `latin-ext` (+~40 kB) when a non-latin name appears.
- **W13 One theme**: paper pages with ink "night" sections (hero, footer). No dark-mode switch. The contrast test checks both surface families — cost if wrong: a dark theme is a token-file addition.
- **W14 Board breakpoints**: 390 one column (hero, roster, approval or receipt, lanes, ticker, timeline, why); 768 lanes full width then a 2-up grid of panels; 1440 and 1920 the spec's 25/50/25 grid, sized so the whole Board fits 1920×1080 for the video — cost if wrong: CSS-only changes.
- **W15 Lighthouse runs on `/`, `/status` and the recorded replay, not on `/board/:id`**: an open SSE stream keeps the network busy, which Lighthouse reads as never idle. The Board is gated by e2e, axe and screenshots instead — cost if wrong: Board performance is unmeasured by Lighthouse.
- **W16 The stream listens to the in-process `EventStore` and also polls the events table once a second**, so events written by another connection or process still arrive; ids de-duplicate — cost if wrong: one indexed query per open stream per second.
- **W17 The `notifying` phase appears only when the server says a confirmation call started** (`notifying: true` in the approval response). The 2a engine places no such call, so 2a shows `holding → booking → done`; Plan 2b sets the flag when the replacement callback exists — cost if wrong: none; the phase is already built and tested.
- **W18 The hero plays once on load when motion is allowed, pauses when the tab is hidden and never loops**; under reduced motion it shows the final frame and the whole event list — cost if wrong: a viewer who scrolls past misses the Snap (the replay link and scrubber remain).
- **W19 `StatusReport` moves to `src/shared/api.ts`** (re-exported from `src/web/status.ts`) together with the other response types, so the browser type-checks against the server's shapes without importing server code — cost if wrong: one import path.
- **W20 First-load JS budgets** (landing ≤ 105 kB gzip, other routes ≤ 125 kB, all ≤ 160 kB) were set after measuring this plan's code in a scratch build: one entry chunk of 89.8 kB gzip (level 9) that every route loads, no lazy chunk; React 19 and react-dom are about 60 kB of it — cost if wrong: a later feature has to load on intent instead of eagerly.
- **W21 The e2e world has five campaigns and no campaign mid-call.** FILLED (the recorded story), ESCALATED (nobody callable), and three held for approval under an ask-first rule with a 240-minute timeout, so nothing changes under a screenshot; two of them are booked by the hold tests, one stays held for axe and screens. A campaign with calls still ringing would change state with the wall clock; mid-run layouts are covered by the replay at any second — cost if wrong: the live "dialing" Board is screenshotted only through replay.
- **W22 The screenshot matrix gates layout, not pixels.** It fails on sideways scroll or clipped text and writes 32 PNGs for the three-lens review; pixel diffs differ between Windows and Linux font rasterisers and would fail on every machine change — cost if wrong: a purely visual regression needs a human look at the CI artifact.
- **W23 axe runs with reduced motion**, so it reads each page's final frame rather than a colour halfway through the hero's transition; the hold control is also checked after a short press — cost if wrong: a contrast problem that exists only mid-animation is not caught (motion only animates `transform` and `opacity`, so colours do not interpolate).
- **W24 The landing hydrates inside `startTransition`**, so React yields while hydrating the prerendered page; measured in the scratch build, Lighthouse mobile TBT went from 330 ms (Performance 0.93) to 14 ms (Performance 1.0) with CLS 0 — cost if wrong: an interaction during the first second waits for hydration (the only control above the fold is a link).
- **W25 Lighthouse gates `/status` and the replay on Accessibility = 1, Best Practices = 1 and CLS ≤ 0.1, not on Performance**: both render from the empty shell and fetch their data (W11), so their Performance score measures the API, not the page — cost if wrong: a slow route is noticed by a person, not CI.
- **W26 Visual fixes found by the gates were folded back into their owning tasks** (they are in this plan, not in Task 17): the covered timer's night tint on the hero (Task 8), lane cards that keep three whole two-line turns and wrap their header into two rows (Task 10), hour labels that thin out on narrow roster strips (Task 9), a themed scrubber (Task 13), the receipt's follow-up labels (Task 10), the lanes grid aligning cards to the top (Task 11), and the "a.m.." double full stop in the approval status (Task 12) — cost if wrong: none.

## File structure

```
src/shared/routes.ts           page route table shared by the server fallback and the web router (Task 1)
src/shared/api.ts              response types for /api: StatusReport, CampaignSummary, StreamSnapshot, ApproveResponse (Task 4)
src/shared/recorded-run.ts     RecordedRun type and id normalisation for recorded runs (Task 7)
src/web/campaigns.ts           GET /api/campaigns, /api/campaigns/:id, /api/campaigns/:id/events (Task 4)
src/web/sse.ts                 GET /api/campaigns/:id/stream: snapshot, deltas, Last-Event-ID, heartbeat, catch-up poll (Task 5)
src/web/static.ts              dist/web files, page fallback, security headers (Task 6)
src/web/approve.ts             POST /api/campaigns/:id/approve: injected approver, same-origin check (Task 12)
src/sim/demo-run.ts            DEMO_RUN_INPUT and recordDemoRun(): the landing's recorded SIM run (Task 7)
scripts/record-run.ts          writes web/src/runs/demo-run.json (Task 7)
scripts/e2e-world.ts           five SIM campaigns for the gates, and the continuing clock (Task 17)
scripts/e2e-server.ts          the gates' server: temp SIM database, real coordinator, the built app (Task 17)
test/web/                      rig.ts, sse-client.ts and the server tests for Tasks 4–7, 12, 17
web/                           Vite root
  index.html, vite.config.ts, vitest.config.ts, tsconfig.json, playwright.config.ts, lighthouserc.json
  public/                      favicon.svg, robots.txt, fonts/OFL-*.txt
  scripts/fonts.ts             copies OFL woff2 files and writes styles/fonts.css with metric fallbacks (Task 3)
  scripts/prerender.ts         renders / into dist/web/index.html, writes app.html, preloads fonts (Task 15)
  scripts/check-size.ts        first-load JS budgets from the Vite manifest (Task 17)
  src/main.tsx, app.tsx, router.tsx, entry-server.tsx, motion.ts, css-modules.d.ts
  src/styles/                  tokens.css, fonts.css (generated), base.css
  src/fonts/                   woff2 files (generated by scripts/fonts.ts)
  src/lib/                     format.ts, use-media.ts, use-server-now.ts
  src/ui/                      glyph, state-words, untrusted-text, proof-line, site-header, site-footer, page-frame, pill, status-chip, mono-timer, states
  src/board/                   roster.ts, roster-strip, lane-card, why-panel, timeline, caller-hears, escalation, receipt-card, board-view, stream.ts, use-campaign-stream.ts, use-snap.ts
  src/approval/                use-hold.ts, use-approval.ts, approval-card.tsx
  src/replay/                  timeline.ts, use-playback.ts, scrubber.tsx, run-source.ts
  src/landing/                 street.ts, street-scene.tsx, hero.tsx, sections.tsx, call-path.ts
  src/status/                  use-status.ts, live-line.tsx
  src/pages/                   landing-page, board-page, replay-page, status-page, not-found
  src/runs/                    demo-run.json (generated by npm run web:record-run), demo-run.ts
  test/                        vitest tests (happy-dom; files that import Node-only modules say `// @vitest-environment node`)
  e2e/                         Playwright specs and helpers (Task 17)
```

---
### Task 1: The `web/` workspace — Vite + React + TypeScript, the shared route table, the import boundary

**Files:**
- Create: `src/shared/routes.ts`, `web/index.html`, `web/vite.config.ts`, `web/vitest.config.ts`, `web/tsconfig.json`, `web/src/main.tsx`, `web/src/app.tsx`, `web/src/router.tsx`, `web/src/pages/not-found.tsx`, `web/public/favicon.svg`, `web/public/robots.txt`, `web/test/setup.ts`
- Modify: `vitest.config.ts` (full replacement), `package.json` (scripts and devDependencies), `.gitignore`
- Test: `test/shared/routes.test.ts`, `web/test/router.test.tsx`, `web/test/boundary.test.ts`

**Interfaces:**
- Consumes: nothing from earlier tasks of this plan; the engine's `src/shared/*.ts` files (for the boundary test).
- Produces:
  - `src/shared/routes.ts`: `type PageRoute = { name: "landing" } | { name: "board"; campaignId: string } | { name: "replay"; campaignId: string } | { name: "status" }`; `CAMPAIGN_ID: RegExp` (`/^[A-Za-z0-9_-]{1,80}$/`); `matchPage(pathname: string): PageRoute | null`; `paths.{landing(), board(id), replay(id), status()}: string`.
  - `web/src/router.tsx`: `usePathname(serverPath?: string): string`, `navigate(href: string): void`, `isClientNavigable(e, href): boolean`, `Link` (an `<a>` that navigates on the client for page routes).
  - `web/src/app.tsx`: `App({ path?: string })` — later tasks add one `case` per page above `default:` in `RoutePage`.
  - The `@shared/*` alias (Vite, vitest and `web/tsconfig.json`) → `src/shared/*`.
  - Root scripts: `web:dev`, `web:build`, `typecheck` (now also type-checks `web/`); `npm test` runs two vitest projects, `server` (Node) and `web` (happy-dom).
  - `dist/web/` (client build) with `.vite/manifest.json`.

- [ ] **Step 1: Install the web toolchain**

Run:
```bash
npm install --save-dev --save-exact vite@8.4.2 @vitejs/plugin-react@6.3.1 react@19.3.1 react-dom@19.3.1 @types/react@19.3.3 @types/react-dom@19.3.0 happy-dom@21.0.4 @testing-library/react@16.3.3 @testing-library/dom@10.4.2 @testing-library/user-event@14.6.14
```
Expected: `package.json` lists the ten packages under `devDependencies` with exact versions; `package-lock.json` changes. React is a devDependency on purpose: the server never imports it, the browser gets it from the bundle (ruling W4).

- [ ] **Step 2: Write the failing tests**

`test/shared/routes.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { matchPage, paths } from "../../src/shared/routes.js";

describe("matchPage", () => {
  it("knows the four page routes", () => {
    expect(matchPage("/")).toEqual({ name: "landing" });
    expect(matchPage("")).toEqual({ name: "landing" });
    expect(matchPage("/status")).toEqual({ name: "status" });
    expect(matchPage("/status/")).toEqual({ name: "status" });
    expect(matchPage("/board/cmp_0b6f8f43-6b38-4f1e-9a54-5d3c2b1a0f9e")).toEqual({ name: "board", campaignId: "cmp_0b6f8f43-6b38-4f1e-9a54-5d3c2b1a0f9e" });
    expect(matchPage("/campaigns/cmp_demo_run/replay")).toEqual({ name: "replay", campaignId: "cmp_demo_run" });
    expect(matchPage("/campaigns/cmp_demo_run/replay/")).toEqual({ name: "replay", campaignId: "cmp_demo_run" });
  });

  it("refuses anything that is not a plain campaign id", () => {
    for (const p of [
      "/board/", "/board/a/b", "/board/..%2F..%2Fetc", "/board/%00", "/board/a.b", `/board/${"x".repeat(81)}`,
      "/campaigns/x/replay/extra", "/statusx", "/api/status", "/assets/index.js", "/board/cmp 1",
    ]) expect(matchPage(p), p).toBeNull();
    expect(matchPage(`/board/${"x".repeat(80)}`)).toEqual({ name: "board", campaignId: "x".repeat(80) });
  });

  it("builds the same paths it matches", () => {
    expect(matchPage(paths.board("cmp_1"))).toEqual({ name: "board", campaignId: "cmp_1" });
    expect(matchPage(paths.replay("cmp_1"))).toEqual({ name: "replay", campaignId: "cmp_1" });
    expect(matchPage(paths.status())).toEqual({ name: "status" });
    expect(matchPage(paths.landing())).toEqual({ name: "landing" });
  });
});
```

`web/test/router.test.tsx`:
```tsx
import { act, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/app";
import { Link, navigate } from "../src/router";

afterEach(() => window.history.replaceState(null, "", "/"));

describe("the router", () => {
  it("shows the designed not-found page for an unknown address", () => {
    window.history.replaceState(null, "", "/nope");
    render(<App />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Nothing here");
    expect(screen.getByRole("link", { name: "Go to the start" }).getAttribute("href")).toBe("/");
  });

  it("renders the path it is given while prerendering", () => {
    // The prerenderer (Task 15) renders on the server side of useSyncExternalStore, where `path` decides the page.
    const html = renderToString(<App path="/definitely/not/a/page" />);
    expect(html).toContain("Nothing here");
  });

  it("navigates on the client for page links and leaves everything else to the browser", () => {
    window.history.replaceState(null, "", "/nope");
    const leftToBrowser: string[] = [];
    render(
      // Records what the link left alone, then stops the test DOM from really following it (no network in tests).
      <div onClick={(e) => { if (!e.defaultPrevented) leftToBrowser.push((e.target as HTMLElement).textContent ?? ""); e.preventDefault(); }}>
        <Link href="/status">status</Link>
        <Link href="/api/status">raw</Link>
        <Link href="/status" target="_blank">new tab</Link>
        <Link href="/status#top">anchor</Link>
      </div>,
    );
    fireEvent.click(screen.getByText("status"), { button: 0 });
    expect(window.location.pathname).toBe("/status");
    window.history.replaceState(null, "", "/nope");
    fireEvent.click(screen.getByText("raw"), { button: 0 });
    fireEvent.click(screen.getByText("new tab"), { button: 0 });
    fireEvent.click(screen.getByText("anchor"), { button: 0 });
    fireEvent.click(screen.getByText("status"), { button: 0, ctrlKey: true });
    expect(leftToBrowser).toEqual(["raw", "new tab", "anchor", "status"]);
    expect(window.location.pathname).toBe("/nope");
  });

  it("re-renders the app when navigate() is called", () => {
    window.history.replaceState(null, "", "/nope");
    render(<App />);
    act(() => navigate("/also-nope"));
    expect(window.location.pathname).toBe("/also-nope");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Nothing here");
  });
});
```

`web/test/boundary.test.ts`:
```ts
// @vitest-environment node
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const WEB_SRC = fileURLToPath(new URL("../src/", import.meta.url));
const SHARED = fileURLToPath(new URL("../../src/shared/", import.meta.url));
const DOMAIN_TYPES = fileURLToPath(new URL("../../src/domain/types.ts", import.meta.url));

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(name) ? [p] : [];
  });
}

interface Import { spec: string; typeOnly: boolean }
const IMPORT = /(?:^|[\s;])(?:import|export)\s+(type\s+)?(?:[^'";]*?\sfrom\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;
function imports(src: string): Import[] {
  return [...src.matchAll(IMPORT)].map((m) => ({ spec: (m[2] ?? m[3])!, typeOnly: Boolean(m[1]) }));
}
const inside = (file: string, dir: string) => !relative(dir, file).startsWith("..") && !relative(dir, file).includes(`..${sep}`);
const resolveTs = (from: string, spec: string) => resolve(dirname(from), spec.replace(/\.js$/, ".ts"));

const PACKAGES = new Set(["react", "react-dom/client", "react/jsx-runtime"]);

describe("the web bundle never pulls in server code", () => {
  it("web/src imports only its own files, @shared modules and React", () => {
    const bad: string[] = [];
    for (const file of walk(WEB_SRC)) {
      for (const { spec } of imports(readFileSync(file, "utf8"))) {
        const where = `${relative(WEB_SRC, file)} → ${spec}`;
        if (spec.startsWith("@shared/")) {
          if (!existsSync(join(SHARED, `${spec.slice("@shared/".length)}.ts`))) bad.push(where);
        } else if (spec.startsWith(".")) {
          if (!inside(resolve(dirname(file), spec), WEB_SRC)) bad.push(where);
        } else if (!(PACKAGES.has(spec) || (spec === "react-dom/server" && file.endsWith("entry-server.tsx")))) {
          bad.push(where);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it("src/shared imports only src/shared, plus types from src/domain/types.ts", () => {
    const bad: string[] = [];
    for (const file of walk(SHARED)) {
      for (const { spec, typeOnly } of imports(readFileSync(file, "utf8"))) {
        const where = `${relative(SHARED, file)} → ${spec}`;
        if (!spec.startsWith(".")) { bad.push(where); continue; }
        const target = resolveTs(file, spec);
        if (inside(target, SHARED)) continue;
        if (target === DOMAIN_TYPES && typeOnly) continue;
        bad.push(where);
      }
    }
    expect(bad).toEqual([]);
  });

  it("finds the imports it is meant to police", () => {
    expect(imports(`import type { A } from "../domain/types.js";\nimport { b } from "./x.js";\nimport "./s.css";\nconst L = import("./lazy");`)).toEqual([
      { spec: "../domain/types.js", typeOnly: true }, { spec: "./x.js", typeOnly: false },
      { spec: "./s.css", typeOnly: false }, { spec: "./lazy", typeOnly: false },
    ]);
  });
});
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `npx vitest run test/shared/routes.test.ts`
Expected: FAIL — `Cannot find module '../../src/shared/routes.js'`.

(The web tests cannot run yet: the `web` vitest project does not exist until Step 4.)

- [ ] **Step 4: Write the route table, the Vite workspace and the app shell**

`src/shared/routes.ts`:
```ts
// Page routes, shared by the server's SPA fallback (src/web/static.ts) and the web router, so they cannot disagree.

export type PageRoute =
  | { name: "landing" }
  | { name: "board"; campaignId: string }
  | { name: "replay"; campaignId: string }
  | { name: "status" };

/** Engine campaign ids are `cmp_<uuid>`; the recorded landing run is `cmp_demo_run`. Nothing else may reach a page. */
export const CAMPAIGN_ID = /^[A-Za-z0-9_-]{1,80}$/;

export function matchPage(pathname: string): PageRoute | null {
  const p = pathname === "" ? "/" : pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (p === "/") return { name: "landing" };
  if (p === "/status") return { name: "status" };
  const board = /^\/board\/([^/]+)$/.exec(p);
  if (board && CAMPAIGN_ID.test(board[1]!)) return { name: "board", campaignId: board[1]! };
  const replay = /^\/campaigns\/([^/]+)\/replay$/.exec(p);
  if (replay && CAMPAIGN_ID.test(replay[1]!)) return { name: "replay", campaignId: replay[1]! };
  return null;
}

export const paths = {
  landing: (): string => "/",
  board: (campaignId: string): string => `/board/${campaignId}`,
  replay: (campaignId: string): string => `/campaigns/${campaignId}/replay`,
  status: (): string => "/status",
};
```

`web/vite.config.ts`:
```ts
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: here("."),
  publicDir: here("public"),
  plugins: [react()],
  resolve: { alias: { "@shared": here("../src/shared") } },
  build: {
    outDir: here("../dist/web"),
    emptyOutDir: true,
    manifest: true,
    target: "es2022",
    assetsInlineLimit: 0,
  },
  server: {
    port: 5173,
    strictPort: true,
    // The API (and its SSE streams) come from the Fastify dev server: npm run dev.
    proxy: { "/api": { target: `http://127.0.0.1:${process.env.PORT ?? "8080"}` } },
  },
});
```

`web/vitest.config.ts`:
```ts
import { defineProject, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config";

export default mergeConfig(viteConfig, defineProject({
  test: {
    name: "web",
    environment: "happy-dom",
    include: ["test/**/*.test.{ts,tsx}"],
    setupFiles: ["./test/setup.ts"],
  },
}));
```

`web/tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "lib": ["ES2023", "DOM", "DOM.Iterable"],
    "types": ["node", "vite/client"],
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "verbatimModuleSyntax": true,
    "noEmit": true,
    "paths": { "@shared/*": ["../src/shared/*"] }
  },
  "include": ["src", "test", "e2e", "scripts", "*.ts"]
}
```

`web/index.html`:
```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Covered: call in sick, go back to bed</title>
    <meta name="description" content="Covered phones the right replacement caregivers at once, under your agency's rules, and calls you back when the shift is filled." />
    <meta name="theme-color" content="#0F1B2D" />
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <!--preload-->
  </head>
  <body>
    <div id="root"><!--app--></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

The mark is a roster block whose gap is filled.

`web/public/favicon.svg`:
```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="2" y="9" width="28" height="14" rx="3" fill="#0F1B2D"/><rect x="12" y="11" width="10" height="10" rx="2" fill="#0E6B50"/></svg>
```

`web/public/robots.txt`:
```
User-agent: *
Allow: /
Disallow: /api/
```

`web/src/router.tsx`:
```tsx
import { matchPage } from "@shared/routes";
import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from "react";

const NAVIGATE = "covered:navigate";

function subscribe(onChange: () => void): () => void {
  window.addEventListener("popstate", onChange);
  window.addEventListener(NAVIGATE, onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(NAVIGATE, onChange);
  };
}

/** The current pathname. `serverPath` is what the prerenderer renders, and what hydration starts from. */
export function usePathname(serverPath = "/"): string {
  return useSyncExternalStore(subscribe, () => window.location.pathname, () => serverPath);
}

export function navigate(href: string): void {
  window.history.pushState(null, "", href);
  window.dispatchEvent(new Event(NAVIGATE));
  try { window.scrollTo(0, 0); } catch { /* not every test DOM implements scrolling */ }
}

/** Plain left clicks on links to our own pages stay in the app; everything else is the browser's. */
export function isClientNavigable(e: MouseEvent<HTMLAnchorElement>, href: string): boolean {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
  const target = e.currentTarget.getAttribute("target");
  if (target && target !== "_self") return false;
  if (!href.startsWith("/") || href.startsWith("//") || href.includes("#")) return false;
  return matchPage(href.split("?")[0]!) !== null;
}

export function Link({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return (
    <a
      {...rest}
      href={href}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented && isClientNavigable(e, href)) {
          e.preventDefault();
          navigate(href);
        }
      }}
    />
  );
}
```

`web/src/pages/not-found.tsx`:
```tsx
import { Link } from "../router";

export function NotFoundPage() {
  return (
    <main id="main" className="page-narrow">
      <h1>Nothing here</h1>
      <p>This address doesn't match a page. Board links look like /board/ followed by a campaign id.</p>
      <p><Link href="/">Go to the start</Link></p>
    </main>
  );
}
```

`web/src/app.tsx`:
```tsx
import { matchPage, type PageRoute } from "@shared/routes";
import { NotFoundPage } from "./pages/not-found";
import { usePathname } from "./router";

export function App({ path }: { path?: string }) {
  const route = matchPage(usePathname(path));
  return <RoutePage route={route} />;
}

function RoutePage({ route }: { route: PageRoute | null }) {
  switch (route?.name) {
    default:
      return <NotFoundPage />;
  }
}
```

`web/src/main.tsx`:
```tsx
import { startTransition, StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { App } from "./app";

const root = document.getElementById("root")!;
const app = <StrictMode><App /></StrictMode>;
// "/" is prerendered (Task 15) and hydrates; every other route starts from the empty app.html shell.
// Hydrating in a transition lets React yield every few milliseconds: no long task on a slow phone (Lighthouse TBT).
if (root.firstElementChild) startTransition(() => { hydrateRoot(root, app); });
else createRoot(root).render(app);
```

`web/test/setup.ts`:
```ts
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => cleanup());
```

`vitest.config.ts`:

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      { test: { name: "server", include: ["test/**/*.test.ts"], environment: "node" } },
      "./web/vitest.config.ts",
    ],
  },
});
```

Modify `package.json` — find:
```json
    "typecheck": "tsc --noEmit -p tsconfig.json",
```
replace with:
```json
    "typecheck": "tsc --noEmit -p tsconfig.json && tsc --noEmit -p web/tsconfig.json",
    "web:dev": "vite --config web/vite.config.ts",
    "web:build": "vite build --config web/vite.config.ts",
```

Modify `.gitignore` — find:
```
.superpowers/
```
replace with:
```
.superpowers/
test-results/
playwright-report/
.lighthouseci/
```

- [ ] **Step 5: Run the tests and the build to verify they pass**

Run: `npx vitest run test/shared/routes.test.ts web/test`
Expected: PASS — routes 3, router 4, boundary 3.

Run: `npm test && npm run typecheck`
Expected: both vitest projects pass (`server` keeps every engine test green); both `tsc` runs report no errors.

Run: `npm run web:build`
Expected: `dist/web/index.html`, `dist/web/.vite/manifest.json` and one hashed `dist/web/assets/index-*.js` exist.

- [ ] **Step 6: Commit**

```bash
git add src/shared/routes.ts web/index.html web/vite.config.ts web/vitest.config.ts web/tsconfig.json web/src/main.tsx web/src/app.tsx web/src/router.tsx web/src/pages/not-found.tsx web/public/favicon.svg web/public/robots.txt web/test/setup.ts web/test/router.test.tsx web/test/boundary.test.ts test/shared/routes.test.ts vitest.config.ts package.json package-lock.json .gitignore
git commit -m "feat(web): Vite + React workspace, shared route table and import boundary

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 2: Design tokens, motion tokens, base styles and the contrast gate

**Files:**
- Create: `web/src/styles/tokens.css`, `web/src/styles/base.css`, `web/src/motion.ts`
- Modify: `web/src/main.tsx` (import the two style sheets)
- Test: `web/test/tokens.test.ts`

**Interfaces:**
- Consumes: the `web` vitest project (Task 1).
- Produces:
  - CSS custom properties (the only place a colour value may appear in `web/src`): brand `--ink --paper --covered --dawn --alert`; light surfaces `--paper --surface --sunken`; light text `--ink --muted --covered --dawn-ink --alert`; lines `--line` (decorative) and `--line-strong`; `--focus`; night surfaces `--night --night-raised`; night text `--on-night --on-night-muted --dawn-on-night --covered-on-night --alert-on-night`; `--night-line --night-line-strong --focus-on-night`; text on fills `--on-ink --on-covered --on-alert --on-dawn`; illustration-only `--art-*`; type `--font-sans --font-mono --font-serif --step-{caption,small,body,lead,title,h2,h1,display}`; space `--space-1…--space-12`; radii `--radius-chip --radius-card --radius-pill`; motion `--dur-{instant,quick,base,slow,story,snap,reduced,hold}` and `--ease-out-expo --ease-in-out-sine`; layout `--frame`.
  - Global classes in `base.css`: `.night` (an ink section), `.sr-only`, `.skip-link`, `.voice-human`, `.voice-machine`, `.eyebrow`, `.page-narrow`, `.frame`.
  - `web/src/motion.ts`: `DURATION = { instant: 90, quick: 160, base: 240, slow: 420, story: 720, snap: 1200, reduced: 120, hold: 600 }` (ms), `EASING = { outExpo, inOutSine }` — JS reads the same numbers CSS uses.

- [ ] **Step 1: Write the failing test**

`web/test/tokens.test.ts`:
```ts
// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DURATION, EASING } from "../src/motion";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const TOKENS_FILE = join(SRC, "styles", "tokens.css");
const css = readFileSync(TOKENS_FILE, "utf8");
const tokens = new Map([...css.matchAll(/--([a-z0-9-]+):\s*(#[0-9A-Fa-f]{6})\s*;/g)].map((m) => [m[1]!, m[2]!.toUpperCase()]));

const channel = (c: number) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
const hex = (name: string) => {
  const v = tokens.get(name);
  if (!v) throw new Error(`token --${name} is missing from tokens.css`);
  return v;
};

const LIGHT_SURFACES = ["paper", "surface", "sunken"];
const LIGHT_TEXT = ["ink", "muted", "covered", "dawn-ink", "alert"];
const LIGHT_EDGES = ["line-strong", "focus", "dawn", "covered", "alert"];
const NIGHT_SURFACES = ["night", "night-raised"];
const NIGHT_TEXT = ["on-night", "on-night-muted", "dawn-on-night", "covered-on-night", "alert-on-night"];
const NIGHT_EDGES = ["night-line-strong", "focus-on-night", "dawn-on-night"];
const ON_FILLS: [string, string][] = [["on-ink", "ink"], ["on-covered", "covered"], ["on-alert", "alert"], ["on-dawn", "dawn"]];
const TEXT_TOKENS = new Set([...LIGHT_TEXT, ...NIGHT_TEXT, ...ON_FILLS.map(([t]) => t)]);

function pairs(fg: string[], bg: string[]) {
  return fg.flatMap((f) => bg.map((b) => ({ pair: `--${f} on --${b}`, ratio: Math.round(contrast(hex(f), hex(b)) * 100) / 100 })));
}

describe("the Dawn shift palette (spec §2.4)", () => {
  it("keeps the approved brand colours verbatim", () => {
    expect(Object.fromEntries(["ink", "paper", "covered", "dawn", "alert"].map((n) => [n, hex(n)]))).toEqual({
      ink: "#0F1B2D", paper: "#FAF8F3", covered: "#0E6B50", dawn: "#C2700A", alert: "#C42B3B",
    });
  });

  it("gives every text token at least 4.5:1 on every surface it can sit on", () => {
    const failing = [...pairs(LIGHT_TEXT, LIGHT_SURFACES), ...pairs(NIGHT_TEXT, NIGHT_SURFACES)].filter((p) => p.ratio < 4.5);
    expect(failing).toEqual([]);
  });

  it("gives body text at least 7:1 on the page", () => {
    expect(contrast(hex("ink"), hex("paper"))).toBeGreaterThanOrEqual(7);
    expect(contrast(hex("on-night"), hex("night"))).toBeGreaterThanOrEqual(7);
  });

  it("gives control borders, the focus ring and state edges at least 3:1", () => {
    const failing = [...pairs(LIGHT_EDGES, LIGHT_SURFACES), ...pairs(NIGHT_EDGES, NIGHT_SURFACES)].filter((p) => p.ratio < 3);
    expect(failing).toEqual([]);
  });

  it("gives text on filled controls at least 4.5:1", () => {
    const failing = ON_FILLS.map(([t, f]) => ({ pair: `--${t} on --${f}`, ratio: contrast(hex(t), hex(f)) })).filter((p) => p.ratio < 4.5);
    expect(failing).toEqual([]);
  });

  it("never lets dawn be text: it is below 4.5:1 on paper, which is why --dawn-ink exists", () => {
    expect(contrast(hex("dawn"), hex("paper"))).toBeLessThan(4.5);
    expect(contrast(hex("dawn-ink"), hex("paper"))).toBeGreaterThanOrEqual(4.5);
  });
});

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : /\.(css|tsx|ts)$/.test(name) ? [p] : [];
  });
}

describe("tokens replace the palette (no colour may creep in)", () => {
  const files = walk(SRC).filter((f) => f !== TOKENS_FILE);

  it("has no raw colour values outside tokens.css", () => {
    const raw = /(?:^|[\s:("'=,])#[0-9A-Fa-f]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch)\(/;
    const bad = files.filter((f) => {
      const text = readFileSync(f, "utf8");
      return f.endsWith(".css") ? raw.test(text) : /(?:fill|stroke|color|background)\s*[:=]\s*["']?#[0-9A-Fa-f]{3,8}/.test(text) || /\b(?:rgb|hsl|oklch)\(/.test(text);
    }).map((f) => relative(SRC, f));
    expect(bad).toEqual([]);
  });

  it("uses only text tokens for text colour", () => {
    const bad: string[] = [];
    for (const f of files.filter((x) => x.endsWith(".css"))) {
      for (const m of readFileSync(f, "utf8").matchAll(/(?<![-\w])color:\s*var\(--([a-z0-9-]+)\)/g)) {
        if (!TEXT_TOKENS.has(m[1]!)) bad.push(`${relative(SRC, f)}: --${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe("motion tokens", () => {
  it("are the same numbers in CSS and in JS", () => {
    for (const [name, ms] of Object.entries(DURATION)) expect(css, name).toContain(`--dur-${name}: ${ms}ms;`);
    expect(css).toContain(`--ease-out-expo: ${EASING.outExpo};`);
    expect(css).toContain(`--ease-in-out-sine: ${EASING.inOutSine};`);
  });

  it("make reduced motion a 120 ms crossfade and the hold 600 ms (spec §2.2, §3.1)", () => {
    expect(DURATION.reduced).toBe(120);
    expect(DURATION.hold).toBe(600);
    expect(DURATION.snap).toBe(1200);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run --project web web/test/tokens.test.ts`
Expected: FAIL — `Cannot find module '../src/motion'` (and `ENOENT … tokens.css`).

- [ ] **Step 3: Write the tokens, the motion constants and the base styles**

`web/src/styles/tokens.css`:
```css
/* Covered design tokens. The only file in web/src that may hold a colour value (web/test/tokens.test.ts). */
:root {
  /* Brand "Dawn shift" (spec §2.4) */
  --ink: #0F1B2D;
  --paper: #FAF8F3;
  --covered: #0E6B50;
  --dawn: #C2700A; /* fills, edges and the gap only: 3.2 to 3.7:1, never text */
  --alert: #C42B3B;

  /* Light surfaces and their text */
  --surface: #FFFFFF;
  --sunken: #F1EDE4;
  --muted: #4F5B6B;
  --dawn-ink: #8A4E05; /* the open state when it has to be text */
  --line: #E4DED2; /* decorative, about 1.3:1 on purpose */
  --line-strong: #7D8794; /* control borders, at least 3:1 */
  --focus: #0F1B2D;

  /* Night surfaces (the hero street, the footer) and their text */
  --night: #0F1B2D;
  --night-raised: #1A2A42;
  --on-night: #FAF8F3;
  --on-night-muted: #AEB8C6;
  --dawn-on-night: #F2A541;
  --covered-on-night: #5CC9A0;
  --alert-on-night: #FF8A95;
  --night-line: #2A3A52;
  --night-line-strong: #6E7F96;
  --focus-on-night: #F2A541;

  /* Text on filled controls */
  --on-ink: #FAF8F3;
  --on-covered: #FAF8F3;
  --on-alert: #FFFFFF;
  --on-dawn: #0F1B2D;

  /* Illustration only (the 5 a.m. street): never text, never a control */
  --art-sky-night-top: #0A1322;
  --art-sky-night-low: #1B2D49;
  --art-sky-dawn-top: #4F6B8F;
  --art-sky-dawn-low: #F2B872;
  --art-star: #DCE3EE;
  --art-house: #1F3150;
  --art-house-dawn: #3A4F70;
  --art-roof: #142238;
  --art-trim: #2C4265;
  --art-window-dark: #0D1829;
  --art-window-lamp: #F2C46D;
  --art-window-phone: #FBE6B8;
  --art-window-covered: #5CC9A0;
  --art-street: #101B2D;
  --art-curb: #26395A;
  --art-dog: #0A1322;

  /* Type: Geist for the product, Instrument Serif italic for people, Geist Mono for the machine */
  --font-sans: "Geist", "Geist Fallback", system-ui, sans-serif;
  --font-mono: "Geist Mono", "Geist Mono Fallback", ui-monospace, monospace;
  --font-serif: "Instrument Serif", "Instrument Serif Fallback", Georgia, serif;
  --step-caption: 0.75rem;
  --step-small: 0.875rem;
  --step-body: clamp(1rem, 0.96rem + 0.18vw, 1.0625rem);
  --step-lead: clamp(1.125rem, 1.04rem + 0.4vw, 1.3125rem);
  --step-title: clamp(1.25rem, 1.12rem + 0.6vw, 1.625rem);
  --step-h2: clamp(1.75rem, 1.38rem + 1.6vw, 2.75rem);
  --step-h1: clamp(2.5rem, 1.55rem + 4.1vw, 5rem);
  --step-display: clamp(3rem, 1.75rem + 5.6vw, 7rem);

  /* Space (4 px base), radii, layout */
  --space-1: 0.25rem;
  --space-2: 0.5rem;
  --space-3: 0.75rem;
  --space-4: 1rem;
  --space-5: 1.25rem;
  --space-6: 1.5rem;
  --space-7: 2rem;
  --space-8: 2.5rem;
  --space-9: 3rem;
  --space-10: 4rem;
  --space-11: 5rem;
  --space-12: 6rem;
  --radius-chip: 0.5rem;
  --radius-card: 1.25rem;
  --radius-pill: 999px;
  --frame: 76rem;

  /* Motion (mirrors web/src/motion.ts; the test keeps them equal) */
  --dur-instant: 90ms;
  --dur-quick: 160ms;
  --dur-base: 240ms;
  --dur-slow: 420ms;
  --dur-story: 720ms;
  --dur-snap: 1200ms;
  --dur-reduced: 120ms;
  --dur-hold: 600ms;
  --ease-out-expo: cubic-bezier(0.16, 1, 0.3, 1);
  --ease-in-out-sine: cubic-bezier(0.37, 0, 0.63, 1);
}
```

`web/src/motion.ts`:
```ts
/** Motion tokens in milliseconds; tokens.css carries the same values as --dur-*. Every motion means a state. */
export const DURATION = {
  instant: 90,
  quick: 160,
  base: 240,
  slow: 420,
  story: 720,
  /** The Snap (spec §3.1): about 1.2 s, once. */
  snap: 1200,
  /** Under prefers-reduced-motion every transition becomes a crossfade of this length. */
  reduced: 120,
  /** Hold to confirm (spec §2.2): the timer decides, not the animation. */
  hold: 600,
} as const;

export const EASING = {
  outExpo: "cubic-bezier(0.16, 1, 0.3, 1)",
  inOutSine: "cubic-bezier(0.37, 0, 0.63, 1)",
} as const;
```

`web/src/styles/base.css`:
```css
*,
*::before,
*::after {
  box-sizing: border-box;
}

html {
  color-scheme: light;
  -webkit-text-size-adjust: 100%;
  scroll-padding-top: var(--space-11); /* focused elements stay clear of the sticky header (WCAG 2.4.11) */
}

body {
  margin: 0;
  background: var(--paper);
  color: var(--ink);
  font-family: var(--font-sans);
  font-size: var(--step-body);
  line-height: 1.6;
  font-weight: 400;
  -webkit-font-smoothing: antialiased;
  overflow-x: clip;
}

h1,
h2,
h3,
h4 {
  margin: 0;
  font-weight: 600;
  text-wrap: balance;
}
h1 {
  font-size: var(--step-h1);
  line-height: 1;
  letter-spacing: -0.045em;
}
h2 {
  font-size: var(--step-h2);
  line-height: 1.08;
  letter-spacing: -0.035em;
}
h3 {
  font-size: var(--step-title);
  line-height: 1.25;
  letter-spacing: -0.02em;
}
p {
  margin: 0;
  text-wrap: pretty;
}
a {
  color: inherit;
  text-decoration-thickness: 1px;
  text-underline-offset: 0.2em;
}
button {
  font: inherit;
  color: inherit;
}
ol,
ul {
  margin: 0;
  padding: 0;
}

:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 3px;
  border-radius: 4px;
}

.night {
  background: var(--night);
  color: var(--on-night);
}
.night :focus-visible {
  outline-color: var(--focus-on-night);
}

.frame {
  width: 100%;
  max-width: var(--frame);
  margin-inline: auto;
  padding-inline: var(--space-4);
}
@media (min-width: 40rem) {
  .frame {
    padding-inline: var(--space-6);
  }
}

.page-narrow {
  max-width: 40rem;
  margin: 0 auto;
  padding: var(--space-10) var(--space-4);
  display: grid;
  gap: var(--space-4);
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}

.skip-link {
  position: absolute;
  left: var(--space-3);
  top: var(--space-3);
  z-index: 10;
  padding: var(--space-2) var(--space-4);
  border-radius: var(--radius-pill);
  background: var(--ink);
  color: var(--on-ink);
  transform: translateY(-200%);
}
.skip-link:focus-visible {
  transform: none;
}

/* Voices (spec §2.4): people speak in serif italic, the machine in mono with tabular numerals. */
.voice-human {
  font-family: var(--font-serif);
  font-style: italic;
  font-weight: 400;
  letter-spacing: 0;
}
.voice-machine {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  font-variant-ligatures: none;
}
.eyebrow {
  font-family: var(--font-mono);
  font-size: var(--step-caption);
  line-height: 1.4;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--muted);
}
.night .eyebrow {
  color: var(--on-night-muted);
}

/* Safety net: components put movement inside (prefers-reduced-motion: no-preference) and write their own
   crossfades; this rule makes sure nothing loops or lingers if one forgets. */
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: var(--dur-reduced) !important;
    animation-iteration-count: 1 !important;
    transition-duration: var(--dur-reduced) !important;
    scroll-behavior: auto !important;
  }
}
```

Modify `web/src/main.tsx` — find:
```tsx
import { App } from "./app";
```
replace with:
```tsx
import { App } from "./app";
import "./styles/tokens.css";
import "./styles/base.css";
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run --project web web/test/tokens.test.ts`
Expected: PASS (10 tests).

Run: `npm test && npm run typecheck && npm run web:build`
Expected: all pass; the build now emits one `dist/web/assets/index-*.css`.

- [ ] **Step 5: Check the gate catches a regression, then undo it**

Temporarily change `--muted: #4F5B6B;` to `--muted: #8A93A0;` in `tokens.css` and run `npx vitest run --project web web/test/tokens.test.ts`.
Expected: FAIL listing `--muted on --paper`, `--muted on --surface` and `--muted on --sunken` with ratios below 4.5. Restore `#4F5B6B`.

- [ ] **Step 6: Commit**

```bash
git add web/src/styles/tokens.css web/src/styles/base.css web/src/motion.ts web/src/main.tsx web/test/tokens.test.ts
git commit -m "feat(web): Dawn shift tokens, motion tokens and a contrast gate in CI

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 3: Self-hosted OFL fonts with metric-adjusted fallbacks

**Files:**
- Create: `web/scripts/fonts.ts`; generated by it and committed: `web/src/styles/fonts.css`, `web/src/fonts/geist-latin-400-normal.woff2`, `web/src/fonts/geist-latin-600-normal.woff2`, `web/src/fonts/geist-mono-latin-400-normal.woff2`, `web/src/fonts/instrument-serif-latin-400-italic.woff2`, `web/public/fonts/OFL-geist.txt`, `web/public/fonts/OFL-geist-mono.txt`, `web/public/fonts/OFL-instrument-serif.txt`
- Modify: `web/src/main.tsx` (import `fonts.css` first), `package.json` (devDependencies, script `web:fonts`)
- Test: `web/test/fonts.test.ts`

**Interfaces:**
- Consumes: `--font-sans`, `--font-mono`, `--font-serif` (Task 2), which already name `"Geist Fallback"`, `"Geist Mono Fallback"` and `"Instrument Serif Fallback"`.
- Produces:
  - `web/scripts/fonts.ts`: `FONT_FILES: FontFile[]`, `latinRange(pkg: string): string`, `buildFontsCss(): Promise<string>`, `copyFonts(): void`; run as `npm run web:fonts`.
  - Font faces: `Geist` 400 and 600, `Geist Mono` 400, `Instrument Serif` 400 italic, each with a latin `unicode-range`; fallback faces with `size-adjust`, `ascent-override` and `descent-override` (plus `line-gap-override` where the font has a line gap to cancel) computed from the real files by Capsize.
  - `FIRST_PAINT_FONTS = ["geist-latin-600-normal", "geist-latin-400-normal"]` — the two files Task 15's prerender preloads (ruling W12).

- [ ] **Step 1: Install the font packages and Capsize**

Run:
```bash
npm install --save-dev --save-exact @fontsource/geist@5.3.1 @fontsource/geist-mono@5.3.1 @fontsource/instrument-serif@5.3.1 @capsizecss/unpack@4.0.1 @capsizecss/core@4.1.3 @capsizecss/metrics@4.5.0
```
Expected: six exact devDependencies added. `@fontsource` packages carry the official OFL builds (Geist from github.com/vercel/geist-font, Instrument Serif from github.com/Instrument/instrument-serif) and their licences; nothing is fetched from Google Fonts.

- [ ] **Step 2: Write the failing test**

`web/test/fonts.test.ts`:
```ts
// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildFontsCss, FIRST_PAINT_FONTS, FONT_FILES, latinRange } from "../scripts/fonts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const WEB_SRC = join(ROOT, "web", "src");

function parseRanges(range: string): [number, number][] {
  return range.split(",").map((part) => {
    const [a, b] = part.trim().replace(/^U\+/i, "").split("-");
    return [Number.parseInt(a!, 16), Number.parseInt(b ?? a!, 16)];
  });
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx|css|json)$/.test(name) ? [p] : [];
  });
}

describe("self-hosted fonts", () => {
  it("are byte-for-byte the files published in the @fontsource packages", () => {
    for (const f of FONT_FILES) {
      const ours = readFileSync(join(WEB_SRC, "fonts", `${f.file}.woff2`));
      const theirs = readFileSync(join(ROOT, "node_modules", f.pkg, "files", `${f.file}.woff2`));
      expect(ours.equals(theirs), f.file).toBe(true);
    }
  });

  it("ship each family's SIL Open Font License", () => {
    for (const name of ["geist", "geist-mono", "instrument-serif"]) {
      expect(readFileSync(join(ROOT, "web", "public", "fonts", `OFL-${name}.txt`), "utf8")).toContain("SIL Open Font License");
    }
  });

  it("match the generated fonts.css, so the fallback metrics come from the real files", async () => {
    const committed = readFileSync(join(WEB_SRC, "styles", "fonts.css"), "utf8").replace(/\r\n/g, "\n");
    expect(committed).toBe(await buildFontsCss());
  });

  it("give every fallback face its size and vertical metric overrides", async () => {
    const css = await buildFontsCss();
    for (const family of ["Geist Fallback", "Geist Mono Fallback", "Instrument Serif Fallback"]) {
      const faces = css.split("@font-face").filter((f) => f.includes(`font-family: "${family}"`));
      expect(faces.length, family).toBeGreaterThan(0);
      for (const face of faces) for (const prop of ["size-adjust", "ascent-override", "descent-override"]) expect(face, `${family} ${prop}`).toContain(prop);
    }
  });

  it("preload only first-paint files that exist", () => {
    expect(FIRST_PAINT_FONTS.every((name) => FONT_FILES.some((f) => f.file === name))).toBe(true);
  });

  it("cover every character in our own source, copy and recorded runs", () => {
    const ranges = parseRanges(latinRange("@fontsource/geist"));
    const inRange = (cp: number) => ranges.some(([a, b]) => cp >= a && cp <= b);
    const bad: string[] = [];
    for (const file of walk(WEB_SRC)) {
      for (const ch of new Set(readFileSync(file, "utf8"))) {
        const cp = ch.codePointAt(0)!;
        if (!inRange(cp)) bad.push(`${relative(WEB_SRC, file)}: U+${cp.toString(16).toUpperCase().padStart(4, "0")} ${ch}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `npx vitest run --project web web/test/fonts.test.ts`
Expected: FAIL — `Cannot find module '../scripts/fonts'`.

- [ ] **Step 4: Write the font script, then run it**

`web/scripts/fonts.ts`:
```ts
import { createFontStack } from "@capsizecss/core";
import arial from "@capsizecss/metrics/arial";
import courierNew from "@capsizecss/metrics/courierNew";
import timesNewRoman from "@capsizecss/metrics/timesNewRoman";
import { fromFile } from "@capsizecss/unpack/fs";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// npm run web:fonts — copies the OFL woff2 files we ship from their @fontsource packages into web/src/fonts
// (so Vite hashes them) and writes web/src/styles/fonts.css with metric-adjusted fallback faces.

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
type Metrics = typeof arial;

export interface FontFile {
  family: string;
  weight: 400 | 600;
  style: "normal" | "italic";
  pkg: string;
  /** File name in the package's files/ folder, without .woff2. */
  file: string;
  /** The installed system face the fallback stands in with, and its metrics. */
  fallback: Metrics;
}

const arialBold: Metrics = { ...arial, fullName: "Arial Bold", postscriptName: "Arial-BoldMT" };
const timesItalic: Metrics = { ...timesNewRoman, fullName: "Times New Roman Italic", postscriptName: "TimesNewRomanPS-ItalicMT" };

export const FONT_FILES: FontFile[] = [
  { family: "Geist", weight: 400, style: "normal", pkg: "@fontsource/geist", file: "geist-latin-400-normal", fallback: arial },
  { family: "Geist", weight: 600, style: "normal", pkg: "@fontsource/geist", file: "geist-latin-600-normal", fallback: arialBold },
  { family: "Geist Mono", weight: 400, style: "normal", pkg: "@fontsource/geist-mono", file: "geist-mono-latin-400-normal", fallback: courierNew },
  { family: "Instrument Serif", weight: 400, style: "italic", pkg: "@fontsource/instrument-serif", file: "instrument-serif-latin-400-italic", fallback: timesItalic },
];

/** Geist 600 (the H1) and Geist 400 (the lead) are on the landing's first paint; mono and serif are not preloaded. */
export const FIRST_PAINT_FONTS = ["geist-latin-600-normal", "geist-latin-400-normal"];

const LICENCES: [pkg: string, name: string][] = [
  ["@fontsource/geist", "geist"], ["@fontsource/geist-mono", "geist-mono"], ["@fontsource/instrument-serif", "instrument-serif"],
];

/** The latin unicode-range the package publishes for its latin files. */
export function latinRange(pkg: string): string {
  const ranges = JSON.parse(readFileSync(join(ROOT, "node_modules", pkg, "unicode.json"), "utf8")) as Record<string, string>;
  return ranges.latin!.split(",").map((r) => r.trim()).join(", ");
}

const fontFile = (f: FontFile) => join(ROOT, "node_modules", f.pkg, "files", `${f.file}.woff2`);

export async function buildFontsCss(): Promise<string> {
  const out = [
    "/* Generated by web/scripts/fonts.ts (npm run web:fonts) from the @fontsource packages. SIL Open Font License 1.1:",
    "   see /fonts/OFL-*.txt. Do not edit by hand: web/test/fonts.test.ts compares this file with a fresh build. */",
    "",
  ];
  for (const f of FONT_FILES) {
    out.push(
      "@font-face {",
      `  font-family: "${f.family}";`,
      `  font-style: ${f.style};`,
      `  font-weight: ${f.weight};`,
      "  font-display: swap;",
      `  src: url("../fonts/${f.file}.woff2") format("woff2");`,
      `  unicode-range: ${latinRange(f.pkg)};`,
      "}",
      "",
    );
  }
  for (const f of FONT_FILES) {
    const metrics = await fromFile(fontFile(f));
    const { fontFaces } = createFontStack([{ ...metrics, familyName: f.family }, f.fallback], {
      fontFaceProperties: { fontWeight: String(f.weight), fontStyle: f.style },
    });
    out.push(fontFaces.trim(), "");
  }
  return out.join("\n");
}

export function copyFonts(): void {
  mkdirSync(join(ROOT, "web", "src", "fonts"), { recursive: true });
  mkdirSync(join(ROOT, "web", "public", "fonts"), { recursive: true });
  for (const f of FONT_FILES) copyFileSync(fontFile(f), join(ROOT, "web", "src", "fonts", `${f.file}.woff2`));
  for (const [pkg, name] of LICENCES) copyFileSync(join(ROOT, "node_modules", pkg, "LICENSE"), join(ROOT, "web", "public", "fonts", `OFL-${name}.txt`));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  copyFonts();
  writeFileSync(join(ROOT, "web", "src", "styles", "fonts.css"), await buildFontsCss());
  console.log(`fonts: ${FONT_FILES.length} files copied, web/src/styles/fonts.css written`);
}
```

Modify `package.json` — find:
```json
    "web:build": "vite build --config web/vite.config.ts",
```
replace with:
```json
    "web:build": "vite build --config web/vite.config.ts",
    "web:fonts": "tsx web/scripts/fonts.ts",
```

Modify `web/src/main.tsx` — find:
```tsx
import "./styles/tokens.css";
```
replace with:
```tsx
import "./styles/fonts.css";
import "./styles/tokens.css";
```

Run: `npm run web:fonts`
Expected: `fonts: 4 files copied, web/src/styles/fonts.css written`; four `.woff2` files in `web/src/fonts/` (about 58 kB together) and three `OFL-*.txt` in `web/public/fonts/`. `fonts.css` holds four `@font-face` blocks for the real fonts, then four fallback blocks such as:
```css
@font-face {
  font-family: "Geist Fallback";
  src: local('Arial'), local('ArialMT');
  font-weight: 400;
  font-style: normal;
  ascent-override: …%;
  descent-override: …%;
  line-gap-override: 0%;
  size-adjust: …%;
}
```
(the percentages are computed from the font files; never type them by hand).

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run --project web web/test/fonts.test.ts`
Expected: PASS (6 tests).

Run: `npm test && npm run typecheck && npm run web:build`
Expected: all pass; `dist/web/assets/` now holds four hashed `.woff2` files referenced from the CSS.

- [ ] **Step 6: Commit**

```bash
git add web/scripts/fonts.ts web/src/styles/fonts.css web/src/fonts web/public/fonts web/src/main.tsx web/test/fonts.test.ts package.json package-lock.json
git commit -m "feat(web): self-hosted OFL Geist, Geist Mono and Instrument Serif with metric fallbacks

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 4: Response types in `src/shared/api.ts` and the read-only campaign API

**Files:**
- Create: `src/shared/api.ts`, `src/web/campaigns.ts`, `test/web/rig.ts` (shared by the server tests of Tasks 4, 5, 6 and 12)
- Modify: `src/web/status.ts` (the `StatusReport` interface moves to `src/shared/api.ts`, ruling W19), `src/domain/repo.ts` (add `recentCampaignIds` after `sandboxExists`), `src/server.ts` (dep `events`, routes), `src/main.ts` (one `EventStore` for the process)
- Test: `test/web/campaigns.test.ts`

**Interfaces:**
- Consumes: `EventStore` with `append`, `forCampaign`, `subscribe` (engine Task 11); `foldEvents`, `BoardState` (engine Task 10); `CampaignStatus` (engine Task 2); `StatusReport` and `buildStatus` (engine Task 3); `CAMPAIGN_ID` (Task 1); `story`, `demoStory` (engine Task 10 fixture `test/shared/story.ts`).
- Produces:
  - `src/shared/api.ts` (types only): `StatusReport` (unchanged fields), `CampaignSummary { campaignId; sandboxId; shiftId: string | null; status: CampaignStatus; clientName: string | null; calloutFirstName: string | null; openedAt: string | null; closedAt: string | null; timeToFillMs: number | null; lastEventId: number }`, `CampaignListResponse { campaigns: CampaignSummary[] }`, `CampaignEventsResponse { campaignId: string; events: CampaignEvent[] }`, `StreamSnapshot { board: BoardState; serverNow: string; canApprove: boolean }`, `ApproveResult` (`{ kind: "won"; bookingId } | { kind: "lost"; winnerFirstName: string | null } | { kind: "ineligible"; reasons: string[] } | { kind: "closed"; status: CampaignStatus } | { kind: "no_hold" } | { kind: "pending_approval" }`), `ApproveResponse { result: ApproveResult; notifying: boolean }`, `ApiErrorCode = "not_found" | "approval_unavailable" | "forbidden"`, `ApiError { error: ApiErrorCode; message: string }`.
  - `Repo.recentCampaignIds(sandboxId: string, limit: number): string[]` — campaigns with events, most recently active first.
  - `src/web/campaigns.ts`: `summarize(board: BoardState): CampaignSummary`, `notFound(): ApiError`, `isCampaignId(id: unknown): id is string`, `registerCampaignRoutes(app, { repo, events, sandboxId })` with `GET /api/campaigns?limit=` (1–50, default 20), `GET /api/campaigns/:id`, `GET /api/campaigns/:id/events`.
  - `buildServer` deps gain `events?: EventStore`; the campaign routes exist only when it is given. `src/main.ts` builds one `EventStore` and passes it (Plan 2b's coordinator must reuse that same instance so the stream hears its events).
  - `test/web/rig.ts`: `rig(o?: { events?: boolean; approve?: …; now?: () => Date; webRoot?: string | null })` → `{ db, repo, events, app }`, and `addStory(events, list)` → the stored events.

- [ ] **Step 1: Write the failing tests**

`test/web/rig.ts`:
```ts
import { seedSandbox } from "../../db/seed.js";
import { loadConfig } from "../../src/config.js";
import { EventStore } from "../../src/coordination/events.js";
import { openDb } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import { FakeLlm } from "../../src/llm/fake.js";
import { createLogger } from "../../src/observability/log.js";
import { buildServer } from "../../src/server.js";
import type { CampaignEvent, NewEvent } from "../../src/shared/events.js";

type ServerDeps = Parameters<typeof buildServer>[0];

/** A seeded database, one EventStore and a server over them. `extra` passes the web deps later tasks add. */
export async function rig(extra: Partial<Omit<ServerDeps, "config" | "repo" | "llm" | "log">> & { withEvents?: boolean } = {}) {
  const db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: new Date("2026-12-10T10:00:00Z") });
  const repo = new Repo(db);
  const events = new EventStore(db);
  const { withEvents = true, ...deps } = extra;
  const app = await buildServer({
    config: loadConfig({}), repo, llm: new FakeLlm([]), log: createLogger("silent"),
    ...(withEvents ? { events } : {}), ...deps,
  });
  return { db, repo, events, app };
}

/** Stores a story's events (engine fixture test/shared/story.ts) through the real EventStore; returns them with their new ids. */
export function addStory(events: EventStore, list: readonly CampaignEvent[]): CampaignEvent[] {
  return list.map(({ id: _id, ...rest }) => events.append(rest as NewEvent));
}
```

`test/web/campaigns.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { foldEvents } from "../../src/shared/board-reducer.js";
import type { CampaignListResponse, CampaignSummary } from "../../src/shared/api.js";
import { demoStory, SHIFT, story } from "../shared/story.js";
import { addStory, rig } from "./rig.js";

async function withTwoCampaigns() {
  const r = await rig();
  const filled = addStory(r.events, demoStory().events);
  const other = story("cmp_2");
  other.add(100, { type: "campaign.created", shift: { ...SHIFT, shiftId: "sh_lan_2", clientName: "Mr. Okafor" }, callout: { caregiverId: "cg_lan", firstName: "Lan", reason: "family" }, rulesVersion: 1, mode: "ask_first", escalateAt: other.at(580), tz: "America/New_York" });
  const second = addStory(r.events, other.events);
  const elsewhere = story("cmp_9", "another_sandbox");
  elsewhere.add(0, { type: "campaign.created", shift: SHIFT, callout: { caregiverId: "cg_x", firstName: "Xu", reason: "sick" }, rulesVersion: 1, mode: "auto", escalateAt: elsewhere.at(480), tz: "America/New_York" });
  addStory(r.events, elsewhere.events);
  return { ...r, filled, second };
}

describe("Repo.recentCampaignIds", () => {
  it("lists campaigns of one sandbox, most recently active first", async () => {
    const { repo } = await withTwoCampaigns();
    expect(repo.recentCampaignIds("demo", 10)).toEqual(["cmp_2", "cmp_1"]);
    expect(repo.recentCampaignIds("demo", 1)).toEqual(["cmp_2"]);
    expect(repo.recentCampaignIds("nobody", 10)).toEqual([]);
  });
});

describe("GET /api/campaigns", () => {
  it("summarizes each campaign from its folded events", async () => {
    const { app, filled } = await withTwoCampaigns();
    const res = await app.inject({ method: "GET", url: "/api/campaigns" });
    expect(res.statusCode).toBe(200);
    const body = res.json() as CampaignListResponse;
    expect(body.campaigns.map((c) => c.campaignId)).toEqual(["cmp_2", "cmp_1"]);
    expect(body.campaigns[1]).toEqual({
      campaignId: "cmp_1", sandboxId: "demo", shiftId: "sh_lan_1", status: "FILLED", clientName: "Mrs. Alvarez", calloutFirstName: "Lan",
      openedAt: "2026-12-10T10:02:00.000Z", closedAt: "2026-12-10T10:02:17.000Z", timeToFillMs: 17_000, lastEventId: filled.at(-1)!.id,
    } satisfies CampaignSummary);
    expect(body.campaigns[0]).toMatchObject({ status: "CREATED", clientName: "Mr. Okafor", timeToFillMs: null, closedAt: null });
  });

  it("clamps the limit to 1–50 and ignores nonsense", async () => {
    const { app } = await withTwoCampaigns();
    const count = async (q: string) => ((await app.inject({ method: "GET", url: `/api/campaigns${q}` })).json() as CampaignListResponse).campaigns.length;
    expect(await count("?limit=1")).toBe(1);
    expect(await count("?limit=0")).toBe(1);
    expect(await count("?limit=abc")).toBe(2);
    expect(await count("?limit=9999")).toBe(2);
  });
});

describe("GET /api/campaigns/:id and /events", () => {
  it("returns one summary and the full event list", async () => {
    const { app, filled } = await withTwoCampaigns();
    expect((await app.inject({ method: "GET", url: "/api/campaigns/cmp_1" })).json()).toMatchObject({ campaignId: "cmp_1", status: "FILLED" });
    const res = await app.inject({ method: "GET", url: "/api/campaigns/cmp_1/events" });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { campaignId: string; events: typeof filled };
    expect(body.campaignId).toBe("cmp_1");
    expect(body.events).toEqual(filled);
    expect(foldEvents(body.events)).toEqual(foldEvents(filled));
  });

  it("answers 404 JSON for unknown, malformed or oversized ids, and never a 500", async () => {
    const { app } = await withTwoCampaigns();
    for (const id of ["nope", "..%2F..%2Fetc", "a.b", "%00", "x".repeat(81)]) {
      for (const suffix of ["", "/events"]) {
        const res = await app.inject({ method: "GET", url: `/api/campaigns/${id}${suffix}` });
        expect(res.statusCode, `${id}${suffix}`).toBe(404);
        expect(res.headers["content-type"]).toMatch(/application\/json/);
      }
    }
    // Longer than Fastify's maxParamLength (100): the router refuses it before our handler, still as JSON.
    const huge = await app.inject({ method: "GET", url: `/api/campaigns/${"x".repeat(500)}/events` });
    expect(huge.statusCode).toBe(414);
    expect(huge.headers["content-type"]).toMatch(/application\/json/);
    expect((await app.inject({ method: "GET", url: "/api/campaigns/nope" })).json()).toEqual({ error: "not_found", message: "No campaign with this id." });
  });

  it("does not exist on a server built without an event store", async () => {
    const { app } = await rig({ withEvents: false });
    expect((await app.inject({ method: "GET", url: "/api/campaigns" })).statusCode).toBe(404);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project server test/web/campaigns.test.ts`
Expected: FAIL — `Cannot find module '../../src/shared/api.js'`.

- [ ] **Step 3: Move `StatusReport` and write the response types**

`src/shared/api.ts`:
```ts
import type { CampaignStatus } from "../domain/types.js";
import type { BoardState } from "./board-reducer.js";
import type { CampaignEvent } from "./events.js";

// Response shapes of the HTTP API, shared with the web app (types only: nothing here reaches the bundle at runtime).

export interface StatusReport {
  version: string;
  lastRealCallAt: string | null;
  /** The daily self-check arrives in a later plan; null means "not run", never "passed". */
  lastSelfCheck: null;
  latencyP50Ms24h: number | null;
  latencyTurns24h: number;
  spendToday: { day: string; twilioUsd: number; llmUsd: number; totalUsd: number; ceilingUsd: null };
}

export interface CampaignSummary {
  campaignId: string;
  sandboxId: string;
  shiftId: string | null;
  status: CampaignStatus;
  clientName: string | null;
  calloutFirstName: string | null;
  openedAt: string | null;
  closedAt: string | null;
  timeToFillMs: number | null;
  lastEventId: number;
}

export interface CampaignListResponse { campaigns: CampaignSummary[] }
export interface CampaignEventsResponse { campaignId: string; events: CampaignEvent[] }

/** The first message of a campaign stream (event "snapshot"); every later message is one CampaignEvent (event "delta"). */
export interface StreamSnapshot {
  board: BoardState;
  /** The server's clock when the snapshot was sent: the Board measures time against this, not the reader's device. */
  serverNow: string;
  /** False until this server runs a campaign coordinator (Plan 2b); the hold control then says why it is disabled. */
  canApprove: boolean;
}

/** What approving a held caregiver did (the engine's ApproveOutcome without its internal fields). */
export type ApproveResult =
  | { kind: "won"; bookingId: string }
  | { kind: "lost"; winnerFirstName: string | null }
  | { kind: "ineligible"; reasons: string[] }
  | { kind: "closed"; status: CampaignStatus }
  | { kind: "no_hold" }
  | { kind: "pending_approval" };

export interface ApproveResponse {
  result: ApproveResult;
  /** True only when the server started a confirmation call to the replacement (ruling W17); false in 2a. */
  notifying: boolean;
}

export type ApiErrorCode = "not_found" | "approval_unavailable" | "forbidden";
export interface ApiError { error: ApiErrorCode; message: string }
```

Modify `src/web/status.ts` — find:
```ts
export interface StatusReport {
  version: string;
  lastRealCallAt: string | null;
  /** The daily self-check arrives in a later plan; null means "not run", never "passed". */
  lastSelfCheck: null;
  latencyP50Ms24h: number | null;
  latencyTurns24h: number;
  spendToday: { day: string; twilioUsd: number; llmUsd: number; totalUsd: number; ceilingUsd: null };
}
```
replace with:
```ts
import type { StatusReport } from "../shared/api.js";

// The shape lives in src/shared/api.ts so the web app type-checks against it without importing server code.
export type { StatusReport };
```

- [ ] **Step 4: Add the repository query and the campaign routes**

Modify `src/domain/repo.ts` — find:
```ts
  sandboxExists(id: string): boolean {
    return this.db.prepare("SELECT 1 FROM sandboxes WHERE id = ?").get(id) !== undefined;
  }
```
replace with:
```ts
  sandboxExists(id: string): boolean {
    return this.db.prepare("SELECT 1 FROM sandboxes WHERE id = ?").get(id) !== undefined;
  }

  /** Campaigns that have events in a sandbox, most recently active first (uses the events_campaign index per campaign). */
  recentCampaignIds(sandboxId: string, limit: number): string[] {
    const rows = this.db.prepare(`SELECT campaign_id, MAX(id) AS last FROM events
      WHERE sandbox_id = ? AND campaign_id IS NOT NULL GROUP BY campaign_id ORDER BY last DESC LIMIT ?`).all(sandboxId, limit) as Row[];
    return rows.map((r) => String(r.campaign_id));
  }
```

`src/web/campaigns.ts`:
```ts
import type { FastifyInstance } from "fastify";
import type { EventStore } from "../coordination/events.js";
import type { Repo } from "../domain/repo.js";
import type { ApiError, CampaignEventsResponse, CampaignListResponse, CampaignSummary } from "../shared/api.js";
import { foldEvents, type BoardState } from "../shared/board-reducer.js";
import { CAMPAIGN_ID } from "../shared/routes.js";

export const isCampaignId = (id: unknown): id is string => typeof id === "string" && CAMPAIGN_ID.test(id);
export const notFound = (): ApiError => ({ error: "not_found", message: "No campaign with this id." });

export function summarize(b: BoardState): CampaignSummary {
  return {
    campaignId: b.campaignId ?? "", sandboxId: b.sandboxId ?? "", shiftId: b.shift?.shiftId ?? null, status: b.status,
    clientName: b.shift?.clientName ?? null, calloutFirstName: b.callout?.firstName ?? null, openedAt: b.openedAt,
    closedAt: b.closedAt, timeToFillMs: b.receipt?.timeToFillMs ?? null, lastEventId: b.lastEventId,
  };
}

function limitOf(raw: unknown): number {
  const n = Number.parseInt(String(raw ?? ""), 10);
  return Number.isFinite(n) ? Math.min(50, Math.max(1, n)) : 20;
}

/** Read-only views of the engine's event log. Every answer is a fold of stored events: nothing is cached or invented. */
export function registerCampaignRoutes(app: FastifyInstance, deps: { repo: Repo; events: EventStore; sandboxId: string }): void {
  app.get("/api/campaigns", async (req): Promise<CampaignListResponse> => {
    const ids = deps.repo.recentCampaignIds(deps.sandboxId, limitOf((req.query as Record<string, unknown>).limit));
    const campaigns = ids.map((id) => foldEvents(deps.events.forCampaign(id))).filter((b) => b.campaignId !== null).map(summarize);
    return { campaigns };
  });

  app.get("/api/campaigns/:id", async (req, reply) => {
    const { id } = req.params as { id?: string };
    if (!isCampaignId(id)) return reply.code(404).send(notFound());
    const events = deps.events.forCampaign(id);
    if (events.length === 0) return reply.code(404).send(notFound());
    return summarize(foldEvents(events));
  });

  app.get("/api/campaigns/:id/events", async (req, reply) => {
    const { id } = req.params as { id?: string };
    if (!isCampaignId(id)) return reply.code(404).send(notFound());
    const events = deps.events.forCampaign(id);
    if (events.length === 0) return reply.code(404).send(notFound());
    return { campaignId: id, events } satisfies CampaignEventsResponse;
  });
}
```

Modify `src/server.ts` — find:
```ts
import { buildStatus, readVersion } from "./web/status.js";
```
replace with:
```ts
import type { EventStore } from "./coordination/events.js";
import { registerCampaignRoutes } from "./web/campaigns.js";
import { buildStatus, readVersion } from "./web/status.js";
```

Modify `src/server.ts` — find:
```ts
export async function buildServer(deps: { config: Config; repo: Repo; llm: LlmAdapter; log: Logger; version?: string }): Promise<FastifyInstance> {
```
replace with:
```ts
export interface WebDeps {
  /** The process's one event store (the campaign coordinator must emit through this same instance). */
  events?: EventStore;
}

export async function buildServer(deps: { config: Config; repo: Repo; llm: LlmAdapter; log: Logger; version?: string } & WebDeps): Promise<FastifyInstance> {
```

Modify `src/server.ts` — find:
```ts
  app.get("/api/status", async () => buildStatus(repo, new Date(), version));
```
replace with:
```ts
  app.get("/api/status", async () => buildStatus(repo, new Date(), version));
  if (deps.events) {
    registerCampaignRoutes(app, { repo, events: deps.events, sandboxId: config.DEMO_SANDBOX_ID });
  }
```

Modify `src/main.ts` — find:
```ts
import { Repo } from "./domain/repo.js";
```
replace with:
```ts
import { EventStore } from "./coordination/events.js";
import { Repo } from "./domain/repo.js";
```

Modify `src/main.ts` — find:
```ts
const app = await buildServer({ config, repo, llm, log });
```
replace with:
```ts
// One event store per process: the Board's streams subscribe to it, and Plan 2b's coordinator emits through it.
const events = new EventStore(db, (err) => log.error({ err }, "event listener failed"));
const app = await buildServer({ config, repo, llm, log, events });
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run --project server test/web/campaigns.test.ts`
Expected: PASS (6 tests).

Run: `npm test && npm run typecheck`
Expected: all pass, including the engine's `test/web/status.test.ts` (the `StatusReport` shape did not change) and Task 1's boundary test (`src/shared/api.ts` imports only types).

- [ ] **Step 6: Commit**

```bash
git add src/shared/api.ts src/web/campaigns.ts src/web/status.ts src/domain/repo.ts src/server.ts src/main.ts test/web/rig.ts test/web/campaigns.test.ts
git commit -m "feat(web): shared API types and read-only campaign routes over the event store

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 5: The campaign stream — one snapshot, then deltas, resumable with `Last-Event-ID`

**Files:**
- Create: `src/web/sse.ts`, `test/web/sse-client.ts` (a tiny SSE reader for tests)
- Modify: `src/server.ts` (deps `now`, register the stream)
- Test: `test/web/sse.test.ts`

**Interfaces:**
- Consumes: `EventStore.forCampaign/subscribe` (engine Task 11), `foldEvents` (engine Task 10), `StreamSnapshot` (Task 4), `isCampaignId`, `notFound` (Task 4), `rig`, `addStory` (Task 4).
- Produces:
  - `GET /api/campaigns/:id/stream` (`text/event-stream`): first `retry: 2000`; then either one `event: snapshot` (`id:` = the board's `lastEventId`, `data:` = `StreamSnapshot`) or — when the request carries `Last-Event-ID: n` (header, or `?lastEventId=n`) with `n` ≤ the newest stored id — no snapshot; then one `event: delta` per new event (`id:` = event id, `data:` = the `CampaignEvent`), never a duplicate, never out of order; a `: keep-alive` comment every `heartbeatMs` (15 s); a catch-up poll of the events table every `pollMs` (1 s, ruling W16). Unknown campaign → 404 JSON before any stream starts. Open streams end when the server closes.
  - `src/web/sse.ts`: `sseMessage({ event, id?, data }): string`, `parseLastEventId(header: unknown, query: unknown): number | null`, `registerCampaignStream(app, { events, canApprove: () => boolean, now?: () => Date, heartbeatMs?: number, pollMs?: number })`.
  - `WebDeps.now?: () => Date` — the server clock the snapshot reports (`serverNow`); the e2e server passes the SIM clock.
  - `test/web/sse-client.ts`: `openStream(url, headers?) → { next(count, timeoutMs?): Promise<SseMessage[]>; raw(): string; close(): void }`, `interface SseMessage { event: string; id: string | null; data: string }`.

- [ ] **Step 1: Write the test helper and the failing tests**

`test/web/sse-client.ts`:
```ts
export interface SseMessage { event: string; id: string | null; data: string }

/** Reads a text/event-stream over real HTTP (app.inject cannot stream). Comments are kept in raw() only. */
export async function openStream(url: string, headers: Record<string, string> = {}) {
  const ctrl = new AbortController();
  const res = await fetch(url, { headers: { accept: "text/event-stream", ...headers }, signal: ctrl.signal });
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let all = "";
  const queue: SseMessage[] = [];

  function drain() {
    let cut: number;
    while ((cut = buffer.indexOf("\n\n")) >= 0) {
      const frame = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      const msg: SseMessage = { event: "message", id: null, data: "" };
      let hasData = false;
      for (const line of frame.split("\n")) {
        if (line.startsWith(":") || line === "") continue;
        const [field, ...rest] = line.split(":");
        const value = rest.join(":").replace(/^ /, "");
        if (field === "event") msg.event = value;
        else if (field === "id") msg.id = value;
        else if (field === "data") { msg.data += (hasData ? "\n" : "") + value; hasData = true; }
      }
      if (hasData) queue.push(msg);
    }
  }

  return {
    status: res.status,
    headers: res.headers,
    /** Waits until `count` more messages have arrived (or fails after timeoutMs). */
    async next(count: number, timeoutMs = 2000): Promise<SseMessage[]> {
      const deadline = Date.now() + timeoutMs;
      while (queue.length < count) {
        if (Date.now() > deadline) throw new Error(`timed out waiting for ${count} messages; have ${queue.length}: ${all}`);
        const chunk = await Promise.race([
          reader.read(),
          new Promise<{ done: true; value: undefined }>((r) => setTimeout(() => r({ done: true, value: undefined }), Math.max(1, deadline - Date.now()))),
        ]);
        if (chunk.value) { const text = decoder.decode(chunk.value, { stream: true }); buffer += text; all += text; drain(); }
        else if (chunk.done && Date.now() <= deadline) await new Promise((r) => setTimeout(r, 5));
      }
      return queue.splice(0, count);
    },
    /** Everything received so far, comments included. */
    raw: () => all,
    async readFor(ms: number): Promise<void> {
      const until = Date.now() + ms;
      while (Date.now() < until) {
        const chunk = await Promise.race([reader.read(), new Promise<{ value: undefined }>((r) => setTimeout(() => r({ value: undefined }), until - Date.now()))]);
        if (chunk.value) { const text = decoder.decode(chunk.value, { stream: true }); buffer += text; all += text; drain(); }
      }
    },
    pending: () => queue.length,
    close: () => ctrl.abort(),
  };
}
```

`test/web/sse.test.ts`:
```ts
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { EventStore } from "../../src/coordination/events.js";
import type { StreamSnapshot } from "../../src/shared/api.js";
import { foldEvents } from "../../src/shared/board-reducer.js";
import type { CampaignEvent } from "../../src/shared/events.js";
import { parseLastEventId, sseMessage } from "../../src/web/sse.js";
import { demoStory } from "../shared/story.js";
import { addStory, rig } from "./rig.js";
import { openStream } from "./sse-client.js";

const NOW = new Date("2026-12-10T10:03:00Z");
const closers: (() => Promise<unknown> | void)[] = [];
afterEach(async () => { for (const c of closers.splice(0).reverse()) await c(); });

async function live(o: { pollMs?: number; heartbeatMs?: number } = {}) {
  const r = await rig({ now: () => NOW, streamTiming: o });
  const stored = addStory(r.events, demoStory().events);
  await r.app.listen({ port: 0, host: "127.0.0.1" });
  closers.push(() => r.app.close());
  const base = `http://127.0.0.1:${(r.app.server.address() as AddressInfo).port}`;
  const stream = async (id = "cmp_1", headers: Record<string, string> = {}) => {
    const s = await openStream(`${base}/api/campaigns/${id}/stream`, headers);
    closers.push(() => s.close());
    return s;
  };
  return { ...r, stored, base, stream };
}

const update = (text: string, campaignId = "cmp_1") =>
  ({ sandboxId: "demo", campaignId, at: "2026-12-10T10:02:50.000Z", type: "callout.update", text }) as const;

describe("sseMessage and parseLastEventId", () => {
  it("frames one message per event", () => {
    expect(sseMessage({ event: "delta", id: 7, data: { a: 1 } })).toBe('id: 7\nevent: delta\ndata: {"a":1}\n\n');
  });

  it("accepts only whole non-negative numbers, from the header first", () => {
    expect(parseLastEventId("12", undefined)).toBe(12);
    expect(parseLastEventId(undefined, "5")).toBe(5);
    expect(parseLastEventId("12", "5")).toBe(12);
    for (const bad of ["", "abc", "-1", "1.5", "1e3", " 7", "99999999999999999999"]) expect(parseLastEventId(bad, undefined), bad).toBeNull();
  });
});

describe("GET /api/campaigns/:id/stream", () => {
  it("starts with one snapshot of the folded board, the server time and whether approval is available", async () => {
    const { stream, stored } = await live();
    const s = await stream();
    expect(s.status).toBe(200);
    expect(s.headers.get("content-type")).toMatch(/^text\/event-stream/);
    expect(s.headers.get("cache-control")).toContain("no-cache");
    const [first] = await s.next(1);
    expect(first!.event).toBe("snapshot");
    expect(first!.id).toBe(String(stored.at(-1)!.id));
    const snap = JSON.parse(first!.data) as StreamSnapshot;
    expect(snap).toEqual({ board: foldEvents(stored), serverNow: NOW.toISOString(), canApprove: false });
    expect(s.raw().startsWith("retry: 2000\n\n")).toBe(true);
  });

  it("then sends each new event of this campaign once, in order, and nothing from other campaigns", async () => {
    const { stream, events } = await live();
    const s = await stream();
    await s.next(1);
    const a = events.append(update("one"));
    events.append(update("elsewhere", "cmp_other"));
    const b = events.append(update("two"));
    const deltas = await s.next(2);
    expect(deltas.map((m) => [m.event, m.id])).toEqual([["delta", String(a.id)], ["delta", String(b.id)]]);
    expect(JSON.parse(deltas[0]!.data) as CampaignEvent).toEqual(a);
    await s.readFor(100);
    expect(s.pending()).toBe(0);
  });

  it("resumes after Last-Event-ID with exactly the missing events and no snapshot", async () => {
    const { stream, stored } = await live();
    const from = stored[10]!.id;
    const s = await stream("cmp_1", { "last-event-id": String(from) });
    const missing = stored.filter((e) => e.id > from);
    const got = await s.next(missing.length);
    expect(got.every((m) => m.event === "delta")).toBe(true);
    expect(got.map((m) => Number(m.id))).toEqual(missing.map((e) => e.id));
    expect(foldEvents(got.map((m) => JSON.parse(m.data) as CampaignEvent), foldEvents(stored.filter((e) => e.id <= from)))).toEqual(foldEvents(stored));
  });

  it("sends a fresh snapshot when Last-Event-ID is unknown (ahead of the store) or garbage", async () => {
    const { stream } = await live();
    for (const id of ["999999", "abc"]) {
      const s = await stream("cmp_1", { "last-event-id": id });
      expect((await s.next(1))[0]!.event, id).toBe("snapshot");
    }
  });

  it("picks up events written by another writer through the catch-up poll", async () => {
    const { stream, db } = await live({ pollMs: 20 });
    const s = await stream();
    await s.next(1);
    const otherWriter = new EventStore(db); // a second connection or process: our store's listeners never hear it
    const e = otherWriter.append(update("from elsewhere"));
    const [m] = await s.next(1);
    expect(Number(m!.id)).toBe(e.id);
  });

  it("keeps idle connections alive with comments", async () => {
    const { stream } = await live({ heartbeatMs: 20 });
    const s = await stream();
    await s.next(1);
    await s.readFor(80);
    expect(s.raw()).toContain(": keep-alive\n\n");
  });

  it("answers 404 JSON for a campaign without events, before any stream starts", async () => {
    const { base } = await live();
    const res = await fetch(`${base}/api/campaigns/nope/stream`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found", message: "No campaign with this id." });
  });

  it("ends open streams when the server closes", async () => {
    const r = await rig({ now: () => NOW });
    addStory(r.events, demoStory().events);
    await r.app.listen({ port: 0, host: "127.0.0.1" });
    const s = await openStream(`http://127.0.0.1:${(r.app.server.address() as AddressInfo).port}/api/campaigns/cmp_1/stream`);
    await s.next(1);
    const started = Date.now();
    await r.app.close();
    expect(Date.now() - started).toBeLessThan(1000);
    s.close();
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project server test/web/sse.test.ts`
Expected: FAIL — `Cannot find module '../../src/web/sse.js'`.

- [ ] **Step 3: Write the stream**

`src/web/sse.ts`:
```ts
import type { FastifyInstance } from "fastify";
import type { ServerResponse } from "node:http";
import type { EventStore } from "../coordination/events.js";
import type { StreamSnapshot } from "../shared/api.js";
import { foldEvents } from "../shared/board-reducer.js";
import type { CampaignEvent } from "../shared/events.js";
import { isCampaignId, notFound } from "./campaigns.js";

export interface StreamDeps {
  events: EventStore;
  canApprove: () => boolean;
  now?: () => Date;
  /** Comment lines that keep proxies from closing an idle stream. */
  heartbeatMs?: number;
  /** Catch-up read of the events table for events another connection or process wrote (ruling W16). */
  pollMs?: number;
}

export function sseMessage(o: { event: string; id?: number; data: unknown }): string {
  return `${o.id === undefined ? "" : `id: ${o.id}\n`}event: ${o.event}\ndata: ${JSON.stringify(o.data)}\n\n`;
}

/** EventSource sends Last-Event-ID as a header on reconnect; `?lastEventId=` serves clients that cannot set headers. */
export function parseLastEventId(header: unknown, query: unknown): number | null {
  for (const v of [header, query]) {
    if (typeof v !== "string" || !/^\d{1,15}$/.test(v)) continue;
    return Number(v);
  }
  return null;
}

export function registerCampaignStream(app: FastifyInstance, deps: StreamDeps): void {
  const now = deps.now ?? (() => new Date());
  const open = new Set<ServerResponse>();
  app.addHook("preClose", async () => { for (const res of open) res.end(); });

  app.get("/api/campaigns/:id/stream", async (req, reply) => {
    const { id } = req.params as { id?: string };
    if (!isCampaignId(id)) return reply.code(404).send(notFound());
    const backlog = deps.events.forCampaign(id);
    if (backlog.length === 0) return reply.code(404).send(notFound());
    const newest = backlog.at(-1)!.id;
    const resumeAfter = parseLastEventId(req.headers["last-event-id"], (req.query as Record<string, unknown>).lastEventId);

    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
      "x-content-type-options": "nosniff",
    });
    res.write("retry: 2000\n\n");
    open.add(res);

    let sent = 0;
    const send = (e: CampaignEvent) => {
      if (e.id <= sent || res.writableEnded) return; // duplicates (listener and poll) and replays never go out twice
      sent = e.id;
      res.write(sseMessage({ event: "delta", id: e.id, data: e }));
    };

    if (resumeAfter !== null && resumeAfter <= newest) {
      sent = resumeAfter;
      for (const e of backlog) send(e);
    } else {
      // A new reader, or an id this store never issued (the database was rebuilt): start again from a snapshot.
      const board = foldEvents(backlog);
      const snapshot: StreamSnapshot = { board, serverNow: now().toISOString(), canApprove: deps.canApprove() };
      res.write(sseMessage({ event: "snapshot", id: board.lastEventId, data: snapshot }));
      sent = board.lastEventId;
    }

    // Subscribing in the same tick as the backlog read leaves no gap for this process's events.
    const unsubscribe = deps.events.subscribe(send, { campaignId: id });
    const poll = setInterval(() => { for (const e of deps.events.forCampaign(id, sent)) send(e); }, deps.pollMs ?? 1000);
    const beat = setInterval(() => { if (!res.writableEnded) res.write(": keep-alive\n\n"); }, deps.heartbeatMs ?? 15_000);
    res.on("close", () => {
      unsubscribe();
      clearInterval(poll);
      clearInterval(beat);
      open.delete(res);
    });
  });
}
```

Modify `src/server.ts` — find:
```ts
import { registerCampaignRoutes } from "./web/campaigns.js";
```
replace with:
```ts
import { registerCampaignRoutes } from "./web/campaigns.js";
import { registerCampaignStream } from "./web/sse.js";
```

Modify `src/server.ts` — find:
```ts
  /** The process's one event store (the campaign coordinator must emit through this same instance). */
  events?: EventStore;
}
```
replace with:
```ts
  /** The process's one event store (the campaign coordinator must emit through this same instance). */
  events?: EventStore;
  /** The clock the Board measures against (snapshot `serverNow`); the e2e server passes its SIM clock. */
  now?: () => Date;
  /** Test hook: faster heartbeats and catch-up polls. */
  streamTiming?: { heartbeatMs?: number; pollMs?: number };
}
```

Modify `src/server.ts` — find:
```ts
    registerCampaignRoutes(app, { repo, events: deps.events, sandboxId: config.DEMO_SANDBOX_ID });
```
replace with:
```ts
    registerCampaignRoutes(app, { repo, events: deps.events, sandboxId: config.DEMO_SANDBOX_ID });
    registerCampaignStream(app, { events: deps.events, now: deps.now, canApprove: () => false, ...deps.streamTiming });
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run --project server test/web/sse.test.ts`
Expected: PASS (10 tests).

Run: `npm test && npm run typecheck`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/web/sse.ts src/server.ts test/web/sse-client.ts test/web/sse.test.ts
git commit -m "feat(web): campaign stream with snapshot, deltas, Last-Event-ID resume and catch-up poll

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 6: Serve the built app from Fastify — files, page fallback, security headers, one build

**Files:**
- Create: `src/web/static.ts`
- Modify: `src/server.ts` (dep `webRoot`, register), `package.json` (`build` also builds the web app), `Dockerfile` (copy `web/`)
- Test: `test/web/static.test.ts`

**Interfaces:**
- Consumes: `matchPage` (Task 1), `rig` (Task 4), the `dist/web` layout Vite writes (Task 1): `index.html`, `assets/*` (hashed), public files at the root.
- Produces:
  - `src/web/static.ts`: `SECURITY_HEADERS: Record<string, string>` (CSP `default-src 'self'` with no third-party origin, `nosniff`, `no-referrer`, a closed `permissions-policy`, `frame-ancestors 'none'`), `resolveInside(dir: string, relPath: string): string | null`, `registerWebApp(app, { root: string })`.
  - Behaviour: `GET /assets/*` and `/fonts/*` from `dist/web` with `cache-control: public, max-age=31536000, immutable` for hashed assets; `/favicon.svg`, `/robots.txt`; page routes (`matchPage`) answer `index.html` for `/` and `app.html` for the others (Task 15 creates `app.html`; until then `index.html` stands in), unknown page paths answer `app.html` with status 404 (the app draws the not-found page), unknown `/api/*` answers JSON 404, a missing build answers 503 with how to build it. Every response carries `x-content-type-options: nosniff` and `referrer-policy: no-referrer`.
  - `WebDeps.webRoot?: string | null` — default `dist/web` under the working directory; `null` serves no web files.
  - `npm run build` = server `tsc` + schema copy + `npm run web:build`; the container image builds and ships `dist/web`.

- [ ] **Step 1: Write the failing test**

`test/web/static.test.ts`:
```ts
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveInside } from "../../src/web/static.js";
import { rig } from "./rig.js";

function fakeBuild(o: { withApp?: boolean } = {}) {
  const parent = mkdtempSync(join(tmpdir(), "covered-web-"));
  writeFileSync(join(parent, "secret.txt"), "TOP SECRET");
  const root = join(parent, "web");
  mkdirSync(join(root, "assets"), { recursive: true });
  mkdirSync(join(root, "fonts"), { recursive: true });
  writeFileSync(join(root, "index.html"), "<!doctype html><title>landing</title>");
  if (o.withApp !== false) writeFileSync(join(root, "app.html"), "<!doctype html><title>app</title>");
  writeFileSync(join(root, "assets", "index-AbC123.js"), "console.log(1)");
  writeFileSync(join(root, "assets", "geist-latin-600-normal-XyZ.woff2"), "wOF2");
  writeFileSync(join(root, "fonts", "OFL-geist.txt"), "SIL Open Font License");
  writeFileSync(join(root, "favicon.svg"), "<svg/>");
  writeFileSync(join(root, "robots.txt"), "User-agent: *");
  return root;
}

describe("resolveInside", () => {
  it("keeps paths inside the folder and refuses escapes, NUL bytes and broken escapes", () => {
    const dir = join(tmpdir(), "x");
    expect(resolveInside(dir, "a/b.js")).toBe(join(dir, "a", "b.js"));
    for (const bad of ["../secret.txt", "%2e%2e/secret.txt", "a/../../secret.txt", "a%00.js", "%E0%A4%A", "", "/"]) expect(resolveInside(dir, bad), bad).toBeNull();
  });
});

describe("the web app", () => {
  it("serves the prerendered landing at / and app.html for the other pages, never cached, with a strict CSP", async () => {
    const { app } = await rig({ webRoot: fakeBuild() });
    const home = await app.inject({ method: "GET", url: "/" });
    expect([home.statusCode, home.body]).toEqual([200, "<!doctype html><title>landing</title>"]);
    expect(home.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(home.headers["cache-control"]).toBe("no-cache");
    expect(home.headers["content-security-policy"]).toContain("default-src 'self'");
    expect(home.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(home.headers["content-security-policy"]).not.toMatch(/https?:/);
    for (const url of ["/board/cmp_1", "/campaigns/cmp_1/replay", "/status", "/status/"]) {
      const res = await app.inject({ method: "GET", url });
      expect([url, res.statusCode, res.body]).toEqual([url, 200, "<!doctype html><title>app</title>"]);
    }
    expect((await app.inject({ method: "HEAD", url: "/" })).statusCode).toBe(200);
  });

  it("answers unknown pages with the app shell and status 404, and unknown API routes with JSON", async () => {
    const { app } = await rig({ webRoot: fakeBuild() });
    for (const url of ["/nope", "/board/a/b", "/board/..%2F..%2Fsecret.txt", `/board/${"x".repeat(500)}`]) {
      const res = await app.inject({ method: "GET", url });
      expect([url, res.statusCode, res.body]).toEqual([url, 404, "<!doctype html><title>app</title>"]);
    }
    const api = await app.inject({ method: "GET", url: "/api/nope" });
    expect([api.statusCode, api.json()]).toEqual([404, { error: "not_found", message: "No such API route." }]);
    expect((await app.inject({ method: "POST", url: "/nope" })).statusCode).toBe(404);
  });

  it("serves hashed assets for a year and refuses to leave the build folder", async () => {
    const { app } = await rig({ webRoot: fakeBuild() });
    const js = await app.inject({ method: "GET", url: "/assets/index-AbC123.js" });
    expect([js.statusCode, js.body]).toEqual([200, "console.log(1)"]);
    expect(js.headers["content-type"]).toBe("text/javascript; charset=utf-8");
    expect(js.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    expect((await app.inject({ method: "GET", url: "/assets/geist-latin-600-normal-XyZ.woff2" })).headers["content-type"]).toBe("font/woff2");
    expect((await app.inject({ method: "GET", url: "/fonts/OFL-geist.txt" })).body).toContain("Open Font License");
    expect((await app.inject({ method: "GET", url: "/favicon.svg" })).headers["content-type"]).toBe("image/svg+xml");
    expect((await app.inject({ method: "GET", url: "/robots.txt" })).statusCode).toBe(200);
    for (const url of ["/assets/missing.js", "/assets/../../secret.txt", "/assets/%2e%2e/%2e%2e/secret.txt", "/fonts/..%2F..%2Fsecret.txt", "/assets/"]) {
      const res = await app.inject({ method: "GET", url });
      expect(res.statusCode, url).toBe(404);
      expect(res.body, url).not.toContain("TOP SECRET");
    }
  });

  it("falls back to index.html before app.html exists, and says how to build when nothing exists", async () => {
    const { app } = await rig({ webRoot: fakeBuild({ withApp: false }) });
    expect((await app.inject({ method: "GET", url: "/status" })).body).toBe("<!doctype html><title>landing</title>");
    const empty = mkdtempSync(join(tmpdir(), "covered-empty-"));
    const { app: bare } = await rig({ webRoot: empty });
    const res = await bare.inject({ method: "GET", url: "/" });
    expect(res.statusCode).toBe(503);
    expect(res.body).toBe("The web app is not built yet. Run: npm run web:build");
  });

  it("adds nosniff and no-referrer to every response, the API included", async () => {
    const { app } = await rig({ webRoot: fakeBuild() });
    const res = await app.inject({ method: "GET", url: "/api/status" });
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
  });

  it("serves nothing when webRoot is null", async () => {
    const { app } = await rig({ webRoot: null });
    expect((await app.inject({ method: "GET", url: "/" })).statusCode).toBe(404);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run --project server test/web/static.test.ts`
Expected: FAIL — `Cannot find module '../../src/web/static.js'`.

- [ ] **Step 3: Write the handler and wire it**

`src/web/static.ts`:
```ts
import type { FastifyInstance, FastifyReply } from "fastify";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import type { ApiError } from "../shared/api.js";
import { matchPage } from "../shared/routes.js";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

/** No third-party origin anywhere: fonts, scripts, styles and the API are all ours (privacy: no trackers, no CDN). */
export const SECURITY_HEADERS: Record<string, string> = {
  "content-security-policy": [
    "default-src 'self'", "script-src 'self'", "style-src 'self'", "style-src-attr 'unsafe-inline'", "img-src 'self' data:",
    "font-src 'self'", "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join("; "),
  "cross-origin-opener-policy": "same-origin",
  "permissions-policy": "camera=(), geolocation=(), payment=(), usb=(), microphone=()",
};

/** The file `relPath` names inside `dir`, or null when it is malformed or would leave `dir`. */
export function resolveInside(dir: string, relPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(relPath);
  } catch {
    return null;
  }
  if (decoded === "" || decoded === "/" || decoded.includes("\0")) return null;
  const base = resolve(dir);
  const target = resolve(base, `.${sep}${decoded}`);
  return target.startsWith(base + sep) ? target : null;
}

const NOT_BUILT = "The web app is not built yet. Run: npm run web:build";

export function registerWebApp(app: FastifyInstance, o: { root: string }): void {
  const root = resolve(o.root);

  app.addHook("onSend", async (_req, reply) => {
    reply.header("x-content-type-options", "nosniff");
    reply.header("referrer-policy", "no-referrer");
  });

  const sendFile = (reply: FastifyReply, file: string | null, cache: string) => {
    if (!file || !existsSync(file) || !statSync(file).isFile()) return reply.code(404).type("text/plain; charset=utf-8").send("Not found");
    return reply.type(TYPES[extname(file)] ?? "application/octet-stream").header("cache-control", cache).send(readFileSync(file));
  };

  const sendPage = (reply: FastifyReply, name: "index.html" | "app.html", status: number) => {
    const file = [join(root, name), join(root, "index.html")].find((f) => existsSync(f));
    if (!file) return reply.code(503).type("text/plain; charset=utf-8").send(NOT_BUILT);
    return reply.code(status).headers({ ...SECURITY_HEADERS, "cache-control": "no-cache" }).type(TYPES[".html"]!).send(readFileSync(file));
  };

  const year = "public, max-age=31536000, immutable";
  app.get("/assets/*", async (req, reply) => sendFile(reply, resolveInside(join(root, "assets"), (req.params as { "*": string })["*"]), year));
  app.get("/fonts/*", async (req, reply) => sendFile(reply, resolveInside(join(root, "fonts"), (req.params as { "*": string })["*"]), "public, max-age=86400"));
  for (const name of ["favicon.svg", "robots.txt"]) {
    app.get(`/${name}`, async (_req, reply) => sendFile(reply, join(root, name), "public, max-age=86400"));
  }

  app.setNotFoundHandler(async (req, reply) => {
    const path = req.url.split("?")[0]!;
    if (path.startsWith("/api/") || (req.method !== "GET" && req.method !== "HEAD")) {
      const body: ApiError = { error: "not_found", message: path.startsWith("/api/") ? "No such API route." : "Not found." };
      return reply.code(404).send(body);
    }
    const route = matchPage(path);
    if (route?.name === "landing") return sendPage(reply, "index.html", 200);
    return sendPage(reply, "app.html", route ? 200 : 404);
  });
}
```

Modify `src/server.ts` — find:
```ts
import { registerCampaignStream } from "./web/sse.js";
```
replace with:
```ts
import { registerCampaignStream } from "./web/sse.js";
import { registerWebApp } from "./web/static.js";
```

Modify `src/server.ts` — find:
```ts
  /** Test hook: faster heartbeats and catch-up polls. */
  streamTiming?: { heartbeatMs?: number; pollMs?: number };
}
```
replace with:
```ts
  /** Test hook: faster heartbeats and catch-up polls. */
  streamTiming?: { heartbeatMs?: number; pollMs?: number };
  /** The built web app (default dist/web under the working directory); null serves no web files. */
  webRoot?: string | null;
}
```

Modify `src/server.ts` — find:
```ts
    registerCampaignStream(app, { events: deps.events, now: deps.now, canApprove: () => false, ...deps.streamTiming });
  }
```
replace with:
```ts
    registerCampaignStream(app, { events: deps.events, now: deps.now, canApprove: () => false, ...deps.streamTiming });
  }
  const webRoot = deps.webRoot === undefined ? join(process.cwd(), "dist", "web") : deps.webRoot;
  if (webRoot !== null) registerWebApp(app, { root: webRoot });
```

Modify `src/server.ts` — find:
```ts
import formbody from "@fastify/formbody";
```
replace with:
```ts
import formbody from "@fastify/formbody";
import { join } from "node:path";
```

Modify `package.json` — find:
```json
    "build": "tsc -p tsconfig.build.json && node -e \"require('node:fs').cpSync('db/schema.sql','dist/db/schema.sql')\"",
```
replace with:
```json
    "build": "tsc -p tsconfig.build.json && node -e \"require('node:fs').cpSync('db/schema.sql','dist/db/schema.sql')\" && npm run web:build",
```

Modify `Dockerfile` — find:
```dockerfile
COPY src ./src
COPY db ./db
```
replace with:
```dockerfile
COPY src ./src
COPY db ./db
COPY web ./web
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run --project server test/web/static.test.ts test/ops/deploy-files.test.ts`
Expected: PASS (static 6, and the engine's deploy-files tests still pass: the Dockerfile keeps `RUN npm run build && npm prune --omit=dev`).

Run: `npm test && npm run typecheck && npm run build`
Expected: all pass; `dist/src/main.js` and `dist/web/index.html` exist.

Run: `npm start` (in a second terminal; uses `./data/covered.db`), then open `http://localhost:8080/nope`.
Expected: the "Nothing here" page; `curl -sI http://localhost:8080/` shows `content-security-policy`. Stop the server.

- [ ] **Step 5: Commit**

```bash
git add src/web/static.ts src/server.ts package.json Dockerfile test/web/static.test.ts
git commit -m "feat(web): serve the built app with page fallback, immutable assets and security headers

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 7: The recorded run — one SIM campaign exported as the landing's fixture, never typed by hand

**Files:**
- Create: `src/shared/recorded-run.ts`, `src/sim/demo-run.ts`, `scripts/record-run.ts`, `web/src/runs/demo-run.ts`; generated and committed: `web/src/runs/demo-run.json`
- Modify: `package.json` (script `web:record-run`)
- Test: `test/sim/demo-run.test.ts`, `web/test/demo-run.test.ts`

**Interfaces:**
- Consumes: `runCampaignSim`, `SimOptions` (engine Task 17), `PersonaGoal` (engine Task 17), `foldEvents` (engine Task 10).
- Produces:
  - `src/shared/recorded-run.ts`: `interface RecordedRun { format: 1; source: "sim" | "live"; label: string; recordedWith: string; tz: string; campaignId: string; events: CampaignEvent[] }`, `DEMO_RUN_ID = "cmp_demo_run"`, `normalizeRunIds(events, campaignId?): CampaignEvent[]` (ruling W7).
  - `src/sim/demo-run.ts`: `DEMO_RUN_INPUT` (the SIM inputs, ruling W8), `recordDemoRun(): Promise<RecordedRun>`, `serializeRun(run): string`.
  - `npm run web:record-run` writes `web/src/runs/demo-run.json`.
  - `web/src/runs/demo-run.ts`: `demoRun: RecordedRun` (the web's typed import of the fixture).

- [ ] **Step 1: Write the failing tests**

`test/sim/demo-run.test.ts`:
```ts
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { foldEvents } from "../../src/shared/board-reducer.js";
import { DEMO_RUN_ID, normalizeRunIds } from "../../src/shared/recorded-run.js";
import type { CampaignEvent } from "../../src/shared/events.js";
import { recordDemoRun, serializeRun } from "../../src/sim/demo-run.js";

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
const A = "att_0b6f8f43-6b38-4f1e-9a54-5d3c2b1a0f9e";
const B = "att_9c1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f";
const CMP = "cmp_11111111-2222-4333-8444-555555555555";

describe("normalizeRunIds", () => {
  it("renames uuid ids by kind in order of first appearance, renumbers event ids and changes nothing else", () => {
    const events = [
      { id: 40, sandboxId: "demo", campaignId: CMP, at: "2026-12-10T10:02:01.000Z", type: "attempt.ringing", attemptId: B },
      { id: 12, sandboxId: "demo", campaignId: CMP, at: "2026-12-10T10:02:00.000Z", type: "attempt.dialing", attemptId: A, caregiverId: "cg_minh", firstName: "Minh", wave: 1, rank: 1, playedByAi: true, ringTimeoutAt: "2026-12-10T10:02:25.000Z" },
      { id: 41, sandboxId: "demo", campaignId: CMP, at: "2026-12-10T10:02:09.000Z", type: "shift.filled", caregiverId: "cg_minh", firstName: "Minh", attemptId: A, bookingId: "bk_aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", via: "auto" },
    ] as CampaignEvent[];
    const out = normalizeRunIds(events);
    expect(out.map((e) => e.id)).toEqual([1, 2, 3]);
    expect(out.map((e) => e.campaignId)).toEqual([DEMO_RUN_ID, DEMO_RUN_ID, DEMO_RUN_ID]);
    expect(out[0]).toMatchObject({ type: "attempt.dialing", attemptId: "att_1", caregiverId: "cg_minh" });
    expect(out[1]).toMatchObject({ type: "attempt.ringing", attemptId: "att_2" });
    expect(out[2]).toMatchObject({ attemptId: "att_1", bookingId: "bk_1" });
    expect(JSON.stringify(out)).not.toMatch(UUID);
    expect(foldEvents(out).status).toBe(foldEvents(events).status);
  });
});

describe("the recorded demo run", () => {
  it("is deterministic: two SIM runs give the same file", async () => {
    expect(serializeRun(await recordDemoRun())).toBe(serializeRun(await recordDemoRun()));
  });

  it("is exactly what the SIM produces (regenerate with npm run web:record-run, never edit by hand)", async () => {
    const committed = readFileSync(new URL("../../web/src/runs/demo-run.json", import.meta.url), "utf8").replace(/\r\n/g, "\n");
    expect(committed).toBe(serializeRun(await recordDemoRun()));
  });

  it("tells spec §3.0's story and says it is simulated", async () => {
    const run = await recordDemoRun();
    expect(run).toMatchObject({ format: 1, source: "sim", campaignId: DEMO_RUN_ID, tz: "America/New_York" });
    expect(run.label).toMatch(/^Simulated run/);
    const board = foldEvents(run.events);
    expect(board.status).toBe("FILLED");
    expect(board.receipt?.firstName).toBe("Minh");
    expect(Object.fromEntries(board.lanes.map((l) => [l.firstName, l.state]))).toEqual({ Minh: "won", Grace: "voicemail", Rosa: "declined" });
    expect(board.lanes.every((l) => l.playedByAi)).toBe(true);
    expect(board.lastEventId).toBe(run.events.length);
    expect(JSON.stringify(run)).not.toMatch(UUID);
  });
});
```

`web/test/demo-run.test.ts`:
```ts
import { foldEvents } from "@shared/board-reducer";
import { describe, expect, it } from "vitest";
import { demoRun } from "../src/runs/demo-run";

describe("the web's copy of the recorded run", () => {
  it("folds with the shared reducer into a covered shift", () => {
    const board = foldEvents(demoRun.events);
    expect(board.status).toBe("FILLED");
    expect(board.campaignId).toBe(demoRun.campaignId);
    expect(board.receipt?.timeToFillMs).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run test/sim/demo-run.test.ts web/test/demo-run.test.ts`
Expected: FAIL — `Cannot find module '../../src/shared/recorded-run.js'` and `../src/runs/demo-run`.

- [ ] **Step 3: Write the type, the recorder and the script**

`src/shared/recorded-run.ts`:
```ts
import type { CampaignEvent } from "./events.js";

/** One campaign's events, saved for the landing hero and replays that need no server. */
export interface RecordedRun {
  format: 1;
  /** "sim": scripted personas and a fake dialer, no phones. "live": real calls (recorded by a later plan). */
  source: "sim" | "live";
  /** Shown wherever the run is shown. */
  label: string;
  /** How to regenerate the file. */
  recordedWith: string;
  tz: string;
  campaignId: string;
  events: CampaignEvent[];
}

export const DEMO_RUN_ID = "cmp_demo_run";

const UUID_ID = /^([a-z]+)_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Makes a recorded run stable across regenerations: `cmp_<uuid>` becomes `campaignId`, every other `<kind>_<uuid>`
 * becomes `<kind>_1`, `<kind>_2`… in order of first appearance, and event ids are renumbered from 1 in id order.
 * Nothing else changes (ruling W7).
 */
export function normalizeRunIds(events: readonly CampaignEvent[], campaignId: string = DEMO_RUN_ID): CampaignEvent[] {
  const names = new Map<string, string>();
  const counts = new Map<string, number>();
  const rename = (value: string): string => {
    const m = UUID_ID.exec(value);
    if (!m) return value;
    if (m[1] === "cmp") return campaignId;
    let name = names.get(value);
    if (!name) {
      const n = (counts.get(m[1]!) ?? 0) + 1;
      counts.set(m[1]!, n);
      name = `${m[1]}_${n}`;
      names.set(value, name);
    }
    return name;
  };
  const walk = (x: unknown): unknown => {
    if (typeof x === "string") return rename(x);
    if (Array.isArray(x)) return x.map(walk);
    if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, walk(v)]));
    return x;
  };
  return [...events].sort((a, b) => a.id - b.id).map((e, i) => ({ ...(walk(e) as CampaignEvent), id: i + 1 }));
}
```

`src/sim/demo-run.ts`:
```ts
import { DEMO_RUN_ID, normalizeRunIds, type RecordedRun } from "../shared/recorded-run.js";
import { runCampaignSim, type SimOptions } from "./campaign-sim.js";

/**
 * The landing's story (spec §3.0): Lan calls out at 5:02 a.m.; Rosa answers first and says no, Grace's voicemail
 * picks up, Minh says yes. Goals and ring times are SIM inputs (ruling W8); everything else is the engine's output.
 */
export const DEMO_RUN_INPUT: SimOptions = {
  now: new Date("2026-12-10T10:02:00Z"),
  tz: "America/New_York",
  followupPreference: "callback",
  turnMs: 3500,
  goals: {
    cg_rosa: { kind: "decline", reason: "I can't do mornings now", availabilityChange: { windows: [{ start: "06:00", end: "12:00" }], until: "2027-03-01" } },
    cg_grace: { kind: "voicemail" },
    cg_minh: { kind: "accept" },
  },
  ringMs: { cg_rosa: 7000, cg_minh: 11000, cg_grace: 15000 },
};

export async function recordDemoRun(): Promise<RecordedRun> {
  const r = await runCampaignSim(DEMO_RUN_INPUT);
  r.db.close();
  return {
    format: 1,
    source: "sim",
    label: "Simulated run: the caregivers are scripted AI personas and no phone rang.",
    recordedWith: "npm run web:record-run (the engine's runCampaignSim with scripted personas and a fake dialer)",
    tz: DEMO_RUN_INPUT.tz ?? "America/New_York",
    campaignId: DEMO_RUN_ID,
    events: normalizeRunIds(r.events),
  };
}

export function serializeRun(run: RecordedRun): string {
  return `${JSON.stringify(run, null, 2)}\n`;
}
```

`scripts/record-run.ts`:
```ts
import { writeFileSync } from "node:fs";
import { foldEvents } from "../src/shared/board-reducer.js";
import { recordDemoRun, serializeRun } from "../src/sim/demo-run.js";

// npm run web:record-run — regenerates web/src/runs/demo-run.json from the engine's SIM (no network, no keys).
const run = await recordDemoRun();
writeFileSync(new URL("../web/src/runs/demo-run.json", import.meta.url), serializeRun(run));
const board = foldEvents(run.events);
console.log(`demo run: ${run.events.length} events, ${board.status}, filled in ${Math.round((board.receipt?.timeToFillMs ?? 0) / 1000)} s (simulated)`);
```

`web/src/runs/demo-run.ts`:
```ts
import type { RecordedRun } from "@shared/recorded-run";
import data from "./demo-run.json";

/** The landing's recorded run. Generated by npm run web:record-run from the engine's SIM; never edited by hand. */
export const demoRun: RecordedRun = data as unknown as RecordedRun;
```

Modify `package.json` — find:
```json
    "web:fonts": "tsx web/scripts/fonts.ts",
```
replace with:
```json
    "web:fonts": "tsx web/scripts/fonts.ts",
    "web:record-run": "tsx scripts/record-run.ts",
```

- [ ] **Step 4: Generate the fixture**

Run: `npm run web:record-run`
Expected: `demo run: 34 events, FILLED, filled in 18 s (simulated)` (the exact counts are whatever the engine produces; the test compares against a fresh run, so they are never typed anywhere). `web/src/runs/demo-run.json` exists and contains no uuid.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run test/sim/demo-run.test.ts web/test/demo-run.test.ts web/test/fonts.test.ts`
Expected: PASS (demo-run 4, web demo-run 1; the font coverage test now also scans the fixture's text).

Run: `npm test && npm run typecheck`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add src/shared/recorded-run.ts src/sim/demo-run.ts scripts/record-run.ts web/src/runs/demo-run.ts web/src/runs/demo-run.json package.json test/sim/demo-run.test.ts web/test/demo-run.test.ts
git commit -m "feat(web): recorded SIM run for the landing, regenerated and checked by a drift test

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 8: UI primitives — glyphs and state words, untrusted text, proof line, page frame, pills, status chip, mono timer, designed states

**Files:**
- Create: `web/src/lib/format.ts`, `web/src/ui/glyph.tsx`, `web/src/ui/state-words.ts`, `web/src/ui/untrusted-text.tsx`, `web/src/ui/proof-line.tsx`, `web/src/ui/proof-line.module.css`, `web/src/ui/site-header.tsx`, `web/src/ui/site-header.module.css`, `web/src/ui/site-footer.tsx`, `web/src/ui/site-footer.module.css`, `web/src/ui/page-frame.tsx`, `web/src/ui/pill.tsx`, `web/src/ui/pill.module.css`, `web/src/ui/status-chip.tsx`, `web/src/ui/status-chip.module.css`, `web/src/ui/mono-timer.tsx`, `web/src/ui/mono-timer.module.css`, `web/src/ui/states.tsx`, `web/src/ui/states.module.css`, `web/src/css-modules.d.ts`
- Modify: `web/src/pages/not-found.tsx` (full replacement: framed, designed empty state)
- Test: `web/test/format.test.ts`, `web/test/ui.test.tsx`

**Interfaces:**
- Consumes: tokens and global classes (Task 2), `Link`, `paths` (Task 1), `DEMO_RUN_ID` (Task 7), engine `BoardState`, `LaneState`, `timeOpenMs` (engine Task 10), `CampaignStatus`, `ReasonCategory` (engine Task 2 / events).
- Produces:
  - `web/src/lib/format.ts`: `formatDuration(ms): string` ("0:38", "12:05", "1:02:03"), `isoDuration(ms): string` ("PT38S"), `clockTime(iso, tz, { seconds? }): string` ("5:02 a.m." with a no-break space), `cx(...names): string`.
  - `web/src/ui/glyph.tsx`: `type GlyphName`, `Glyph({ name, size?, title? })` (16-px stroke icons, `aria-hidden` unless titled), `Mark({ size? })` (the brand mark).
  - `web/src/ui/state-words.ts`: `type Tone = "live" | "good" | "bad" | "wait" | "quiet"`, `interface StateLook { word; glyph; tone }`, `LANE_STATE: Record<LaneState, StateLook>`, `CAMPAIGN_STATUS: Record<CampaignStatus, StateLook>`, `REASON_WORD: Record<ReasonCategory, string>`.
  - `web/src/ui/untrusted-text.tsx`: `cleanUntrusted(text, max = 280): string`, `UntrustedText({ text, max?, voice?: "human" | "machine" | "product", className? })` — a `<bdi>` with one text node.
  - `ProofLine()`, `SiteHeader({ tone? })`, `SiteFooter()`, `PageFrame({ children, tone? })` (skip link → proof line → header → `<main id="main">` → footer).
  - `PillLink({ href, children, variant?, glyph? })`, `PillButton({ children, variant?, glyph?, ...button props })`, `DisabledPill({ children, reason })`.
  - `StatusChip({ status })`, `timerReading(board, now): { label; ms; frozen }`, `MonoTimer({ board, now, size? })`.
  - `Skeleton({ lines?, label })`, `EmptyState({ title, children, action?, level? })`, `ErrorBox({ title, hint, code, onRetry? })`.

- [ ] **Step 1: Write the failing tests**

`web/test/format.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { clockTime, cx, formatDuration, isoDuration } from "../src/lib/format";

describe("format", () => {
  it("formats durations as m:ss, then h:mm:ss, never negative", () => {
    expect([0, 999, 1000, 38_400, 61_000, 725_000, 3_723_000, -5_000].map(formatDuration)).toEqual(["0:00", "0:00", "0:01", "0:38", "1:01", "12:05", "1:02:03", "0:00"]);
    expect(isoDuration(38_400)).toBe("PT38S");
    expect(isoDuration(-1)).toBe("PT0S");
  });

  it("writes clock times the way the copy speaks them, in the campaign's time zone", () => {
    expect(clockTime("2026-12-10T10:02:18.000Z", "America/New_York")).toBe("5:02 a.m.");
    expect(clockTime("2026-12-10T10:02:18.000Z", "America/New_York", { seconds: true })).toBe("5:02:18 a.m.");
    expect(clockTime("2026-12-10T17:00:00.000Z", "America/New_York")).toBe("12:00 p.m.");
    expect(clockTime("2026-12-10T05:00:00.000Z", "America/New_York")).toBe("12:00 a.m.");
  });

  it("joins class names and drops the falsy ones", () => {
    expect(cx("a", false, undefined, "b", null, "")).toBe("a b");
  });
});
```

`web/test/ui.test.tsx`:
```tsx
import { foldEvents, type BoardState } from "@shared/board-reducer";
import type { CampaignStatus } from "@shared/events";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { demoRun } from "../src/runs/demo-run";
import { MonoTimer, timerReading } from "../src/ui/mono-timer";
import { PageFrame } from "../src/ui/page-frame";
import { DisabledPill, PillLink } from "../src/ui/pill";
import { ProofLine } from "../src/ui/proof-line";
import { CAMPAIGN_STATUS, LANE_STATE } from "../src/ui/state-words";
import { EmptyState, ErrorBox, Skeleton } from "../src/ui/states";
import { StatusChip } from "../src/ui/status-chip";
import { cleanUntrusted, UntrustedText } from "../src/ui/untrusted-text";

const filled = foldEvents(demoRun.events);
const opened = (b: BoardState) => Date.parse(b.openedAt!);

describe("cleanUntrusted", () => {
  it("removes controls, bidi overrides and invisible characters, and collapses whitespace", () => {
    expect(cleanUntrusted("  Yes,\tI\u0000 can\n\ndo it  ")).toBe("Yes, I can do it");
    expect(cleanUntrusted("abc‮def⁦x⁩​z﻿")).toBe("abcdefxz");
    expect(cleanUntrusted("é")).toBe("é");
  });

  it("truncates on grapheme boundaries with an ellipsis", () => {
    const family = "\u{1F468}‍\u{1F469}‍\u{1F467}";
    expect(cleanUntrusted(`${family}${family}${family}`, 2)).toBe(`${family}…`);
    const cut = cleanUntrusted("x".repeat(5000), 160);
    expect([...cut].length).toBe(160);
    expect(cut.endsWith("…")).toBe(true);
    expect(cleanUntrusted("short", 160)).toBe("short");
  });
});

describe("UntrustedText", () => {
  it("renders hostile text as one isolated text node in its voice, never as markup or a link", () => {
    const { container } = render(<UntrustedText voice="human" text={'<img src=x onerror="alert(1)"> <a href="https://evil.example">call me</a>'} />);
    const bdi = container.querySelector("bdi")!;
    expect(bdi.className).toBe("voice-human");
    expect(bdi.childNodes).toHaveLength(1);
    expect(bdi.firstChild!.nodeType).toBe(Node.TEXT_NODE);
    expect(container.querySelector("img, a")).toBeNull();
    expect(bdi.textContent).toContain("<img src=x");
  });
});

describe("ProofLine", () => {
  it("states the proof in both widths and links to how it works, with the arrow drawn as an icon", () => {
    const { container } = render(<ProofLine />);
    expect(container.textContent).toContain("Every call, rule and booking here is recorded");
    expect(container.textContent).toContain("Everything here is recorded");
    const link = screen.getByRole("link", { name: "how it works" });
    expect(link.getAttribute("href")).toBe("/#how-it-works");
    expect(link.querySelector("svg")).not.toBeNull();
    expect(container.textContent).not.toMatch(/[←-⇿]/);
  });
});

describe("PageFrame", () => {
  it("puts a skip link, the proof line, the header, one main and the footer in that order", () => {
    const { container } = render(<PageFrame><h1>Page</h1></PageFrame>);
    expect(screen.getByRole("link", { name: "Skip to content" }).getAttribute("href")).toBe("#main");
    expect(container.querySelectorAll("main#main")).toHaveLength(1);
    const order = [...container.querySelectorAll("a.skip-link, p[data-proof], header, main, footer")].map((e) => e.tagName.toLowerCase());
    expect(order).toEqual(["a", "p", "header", "main", "footer"]);
    const footer = container.querySelector("footer")!;
    expect(footer.textContent).toContain("Built on Twilio ConversationRelay");
    expect(footer.textContent).toContain("No trackers");
    expect(footer.querySelector("img")).toBeNull(); // no third-party logos
  });
});

describe("state words", () => {
  it("gives every lane state and campaign status a word, a glyph and a tone (colour is never the only signal)", () => {
    const laneWords = Object.values(LANE_STATE).map((s) => s.word);
    expect(Object.keys(LANE_STATE)).toHaveLength(19);
    expect(new Set(laneWords).size).toBe(laneWords.length);
    expect(Object.keys(CAMPAIGN_STATUS)).toHaveLength(10);
    for (const [status, look] of Object.entries(CAMPAIGN_STATUS)) {
      const { container, unmount } = render(<StatusChip status={status as CampaignStatus} />);
      const chip = container.querySelector("[data-tone]")!;
      expect(chip.textContent).toBe(look.word);
      expect(chip.getAttribute("data-tone")).toBe(look.tone);
      expect(chip.querySelector("svg")).not.toBeNull();
      unmount();
    }
    expect(LANE_STATE.won).toEqual({ word: "Booked", glyph: "check", tone: "good" });
  });
});

describe("the mono timer", () => {
  it("counts the time open, then freezes into 'Covered in' with the receipt's time to fill", () => {
    const open = foldEvents(demoRun.events.filter((e) => e.type !== "shift.filled"));
    expect(timerReading(open, new Date(opened(open) + 38_000))).toEqual({ label: "Time open", ms: 38_000, frozen: false });
    const fill = filled.receipt!.timeToFillMs!;
    expect(timerReading(filled, new Date(opened(filled) + 999_000))).toEqual({ label: "Covered in", ms: fill, frozen: true });
    render(<MonoTimer board={filled} now={new Date()} />);
    const time = document.querySelector("time")!;
    expect(time.className).toContain("voice-machine");
    expect(time.textContent).toBe(`0:${String(Math.floor(fill / 1000)).padStart(2, "0")}`);
    expect(time.getAttribute("datetime")).toBe(`PT${Math.floor(fill / 1000)}S`);
    expect(screen.getByText("Covered in")).toBeTruthy();
  });

  it("names how a closed campaign ended", () => {
    const base = foldEvents(demoRun.events.slice(0, 3));
    const at = new Date(opened(base) + 5_000).toISOString();
    expect(timerReading({ ...base, status: "CANCELLED", closedAt: at }, new Date(opened(base) + 60_000))).toEqual({ label: "Cancelled after", ms: 5_000, frozen: true });
    expect(timerReading({ ...base, status: "UNFILLED", closedAt: at }, new Date())).toMatchObject({ label: "Not covered after", frozen: true });
    expect(timerReading({ ...base, status: "HANDED_OFF", closedAt: at }, new Date())).toMatchObject({ label: "Handed off after", frozen: true });
  });
});

describe("designed states", () => {
  it("draws loading, empty and error states with their words", () => {
    const retry = vi.fn();
    const { container } = render(
      <>
        <Skeleton label="Loading the Board" lines={3} />
        <EmptyState title="No campaign here" action={<a href="/">Start</a>}>Nothing has happened yet.</EmptyState>
        <ErrorBox title="Couldn't load the Board" hint="Check your connection, then try again." code="stream_failed" onRetry={retry} />
      </>,
    );
    expect(container.querySelector("[aria-busy='true']")!.getAttribute("aria-label")).toBe("Loading the Board");
    expect(screen.getByRole("heading", { name: "No campaign here" })).toBeTruthy();
    const alert = screen.getByRole("alert");
    expect(within(alert).getByText("stream_failed")).toBeTruthy();
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it("says why a disabled action is disabled", () => {
    render(<><DisabledPill reason="Opens when the phone line is live.">Take the call yourself</DisabledPill><PillLink href="/status">Status</PillLink></>);
    const off = screen.getByRole("button", { name: /Take the call yourself/ });
    expect(off.getAttribute("aria-disabled")).toBe("true");
    expect(document.getElementById(off.getAttribute("aria-describedby")!)!.textContent).toBe("Opens when the phone line is live.");
    expect(screen.getByRole("link", { name: "Status" }).querySelector("svg")).not.toBeNull();
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project web web/test/format.test.ts web/test/ui.test.tsx`
Expected: FAIL — `Cannot find module '../src/lib/format'` and `../src/ui/mono-timer`.

- [ ] **Step 3: Write the formatting helpers, glyphs and state words**

`web/src/css-modules.d.ts`:
```ts
// Vite's client types declare *.module.css as Record<string, string>; this narrows it so a missing class reads as undefined.
declare module "*.module.css" {
  const classes: { readonly [name: string]: string };
  export default classes;
}
```

`web/src/lib/format.ts`:
```ts
/** "0:38", "12:05", "1:02:03": whole seconds, never negative. Mono, tabular (machine voice). */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** For <time dateTime>. */
export function isoDuration(ms: number): string {
  return `PT${Math.max(0, Math.floor(ms / 1000))}S`;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/** "5:02 a.m." (or "5:02:18 a.m.") in the given time zone; the space before a.m. never breaks. */
export function clockTime(iso: string, tz: string, o: { seconds?: boolean } = {}): string {
  const key = `${tz}|${o.seconds ? 1 : 0}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit", second: o.seconds ? "2-digit" : undefined, hour12: true });
    formatters.set(key, f);
  }
  const parts = Object.fromEntries(f.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  const time = `${parts.hour}:${parts.minute}${o.seconds ? `:${parts.second}` : ""}`;
  return `${time} ${parts.dayPeriod?.toUpperCase() === "PM" ? "p.m." : "a.m."}`;
}

export function cx(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(" ");
}
```

`web/src/ui/glyph.tsx`:
```tsx
import type { ReactElement } from "react";

export type GlyphName =
  | "block" | "gap" | "lines" | "hatch" | "hold" | "check" | "person" | "strike"
  | "phone" | "ring" | "talk" | "voicemail" | "cross" | "dash" | "clock" | "hourglass"
  | "arrow" | "scissors" | "play" | "pause" | "dot";

// One stroke language (1.5 px on a 16 px grid, round caps) for every state glyph and icon.
const PATHS: Record<GlyphName, ReactElement> = {
  block: <rect x="2" y="5" width="12" height="6" rx="1.5" fill="currentColor" stroke="none" />,
  gap: <rect x="2" y="5" width="12" height="6" rx="1.5" strokeDasharray="2 2" />,
  lines: <path d="M2 8 14 3M2 8h12M2 8l12 5" />,
  hatch: <><rect x="2" y="5" width="12" height="6" rx="1.5" /><path d="M3 10.5 6.5 5.5M6 10.5l3.5-5" /></>,
  hold: <><rect x="2" y="5" width="12" height="6" rx="1.5" /><circle cx="8" cy="8" r="1" fill="currentColor" /></>,
  check: <path d="M3 8.5 6.5 12 13 4.5" />,
  person: <><circle cx="8" cy="5" r="2.5" /><path d="M3.5 14c0-2.5 2-4.2 4.5-4.2s4.5 1.7 4.5 4.2" /></>,
  strike: <><rect x="2" y="5" width="12" height="6" rx="1.5" /><path d="M1 13 15 3" /></>,
  phone: <><rect x="5" y="2" width="6" height="12" rx="1.5" /><path d="M7.25 11.75h1.5" /></>,
  ring: <><rect x="6" y="3.5" width="4" height="9" rx="1" /><path d="M3.5 5.5a4.5 4.5 0 0 0 0 5M12.5 5.5a4.5 4.5 0 0 1 0 5" /></>,
  talk: <path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z" />,
  voicemail: <><circle cx="4.5" cy="9" r="2.5" /><circle cx="11.5" cy="9" r="2.5" /><path d="M4.5 11.5h7" /></>,
  cross: <path d="M4 4l8 8M12 4l-8 8" />,
  dash: <path d="M3.5 8h9" />,
  clock: <><circle cx="8" cy="8" r="6" /><path d="M8 4.5V8l2.5 1.5" /></>,
  hourglass: <path d="M4 2.5h8M4 13.5h8M5 2.5c0 3 6 3 6 5.5s-6 2.5-6 5.5M11 2.5c0 3-6 3-6 5.5s6 2.5 6 5.5" />,
  arrow: <path d="M2.5 8h10.5M9 4l4 4-4 4" />,
  scissors: <><circle cx="4" cy="4.5" r="2" /><circle cx="4" cy="11.5" r="2" /><path d="M5.6 5.7 14 12M5.6 10.3 14 4" /></>,
  play: <path d="M5 3l8 5-8 5z" fill="currentColor" />,
  pause: <path d="M4.5 3h2.5v10H4.5zM9 3h2.5v10H9z" fill="currentColor" stroke="none" />,
  dot: <circle cx="8" cy="8" r="3" fill="currentColor" stroke="none" />,
};

export function Glyph({ name, size = 16, title }: { name: GlyphName; size?: number; title?: string }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden={title ? undefined : true} role={title ? "img" : undefined}
      aria-label={title} focusable="false" data-glyph={name}
    >
      {PATHS[name]}
    </svg>
  );
}

/** The brand mark: a roster block whose gap is filled (spec §2.4). */
export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect x="2" y="9" width="28" height="14" rx="3" fill="var(--ink)" />
      <rect x="12" y="11" width="10" height="10" rx="2" fill="var(--covered)" />
    </svg>
  );
}
```

`web/src/ui/state-words.ts`:
```ts
import type { LaneState } from "@shared/board-reducer";
import type { CampaignStatus, ReasonCategory } from "@shared/events";
import type { GlyphName } from "./glyph";

/** live = on a call now (dawn), good = covered (green), bad = escalated or failed (alert), wait = needs someone, quiet = ended. */
export type Tone = "live" | "good" | "bad" | "wait" | "quiet";
export interface StateLook { word: string; glyph: GlyphName; tone: Tone }

// Every state has a glyph and a word (spec §2.4); colour only repeats what they already say.
export const LANE_STATE: Record<LaneState, StateLook> = {
  dialing: { word: "Dialing", glyph: "phone", tone: "live" },
  ringing: { word: "Ringing", glyph: "ring", tone: "live" },
  talking: { word: "On the call", glyph: "talk", tone: "live" },
  machine: { word: "Voicemail answered", glyph: "voicemail", tone: "live" },
  won: { word: "Booked", glyph: "check", tone: "good" },
  held: { word: "Held for approval", glyph: "hourglass", tone: "wait" },
  released: { word: "Hold released", glyph: "dash", tone: "quiet" },
  declined: { word: "Declined", glyph: "cross", tone: "quiet" },
  partial: { word: "Offered part", glyph: "hatch", tone: "wait" },
  opted_out: { word: "Asked not to be called", glyph: "strike", tone: "quiet" },
  lost_race: { word: "Too late, thanked", glyph: "dash", tone: "quiet" },
  ineligible: { word: "No longer eligible", glyph: "cross", tone: "quiet" },
  no_answer: { word: "No answer", glyph: "dash", tone: "quiet" },
  busy: { word: "Line busy", glyph: "dash", tone: "quiet" },
  voicemail: { word: "Left a voicemail", glyph: "voicemail", tone: "quiet" },
  hung_up: { word: "Hung up", glyph: "cross", tone: "quiet" },
  cancelled: { word: "Call stopped", glyph: "dash", tone: "quiet" },
  failed: { word: "Call failed", glyph: "cross", tone: "bad" },
  no_response: { word: "No response", glyph: "dash", tone: "quiet" },
};

export const CAMPAIGN_STATUS: Record<CampaignStatus, StateLook> = {
  CREATED: { word: "Starting", glyph: "dot", tone: "live" },
  RANKING: { word: "Checking the rules", glyph: "clock", tone: "live" },
  DIALING: { word: "Calling", glyph: "ring", tone: "live" },
  PENDING_APPROVAL: { word: "Waiting for approval", glyph: "hourglass", tone: "wait" },
  PARTIAL_PENDING: { word: "Partly offered", glyph: "hatch", tone: "wait" },
  FILLED: { word: "Covered", glyph: "check", tone: "good" },
  ESCALATED: { word: "Escalated", glyph: "person", tone: "bad" },
  HANDED_OFF: { word: "Handed off", glyph: "person", tone: "quiet" },
  CANCELLED: { word: "Cancelled", glyph: "strike", tone: "quiet" },
  UNFILLED: { word: "Not covered", glyph: "cross", tone: "bad" },
};

/** The scheduler sees the call-out reason; the family never does (spec §4.2 commitment 6). */
export const REASON_WORD: Record<ReasonCategory, string> = {
  sick: "Called in sick",
  family: "Family matter",
  transport: "No transport",
  other: "Can't make it",
};
```

- [ ] **Step 4: Write the untrusted text, proof line, header, footer, frame and pills**

`web/src/ui/untrusted-text.tsx`:
```tsx
import { cx } from "../lib/format";

const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
// Direction overrides and isolates, zero-width space, marks, word joiners and BOM. ZWJ and ZWNJ stay: emoji and scripts need them.
const INVISIBLE = /[​‎‏‪-‮⁠-⁤⁦-⁩﻿]/g;
const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });

/** Text from outside the product (what people said, model output): cleaned, flattened, truncated on a grapheme boundary. */
export function cleanUntrusted(text: string, max = 280): string {
  const flat = text.normalize("NFC").replace(CONTROL, " ").replace(INVISIBLE, "").replace(/\s+/g, " ").trim();
  const parts = Array.from(graphemes.segment(flat), (s) => s.segment);
  return parts.length <= max ? flat : `${parts.slice(0, max - 1).join("").trimEnd()}…`;
}

const VOICE = { human: "voice-human", machine: "voice-machine", product: undefined } as const;

/** The only way outside text reaches the screen: one text node, direction-isolated, never HTML, never a link. */
export function UntrustedText({ text, max, voice = "product", className }: {
  text: string; max?: number; voice?: keyof typeof VOICE; className?: string;
}) {
  return <bdi className={cx(VOICE[voice], className) || undefined}>{cleanUntrusted(text, max)}</bdi>;
}
```

`web/src/ui/proof-line.module.css`:
```css
.proof {
  margin: 0;
  min-height: 1.75rem;
  padding: var(--space-1) var(--space-4);
  display: flex;
  justify-content: center;
  align-items: center;
  gap: var(--space-2);
  font-family: var(--font-mono);
  font-size: var(--step-caption);
  line-height: 1.4;
  background: var(--sunken);
  color: var(--ink);
  border-bottom: 1px solid var(--line);
}
.proof a {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
}
.narrow {
  display: none;
}
@media (max-width: 30rem) {
  .wide {
    display: none;
  }
  .narrow {
    display: inline;
  }
}
```

`web/src/ui/proof-line.tsx`:
```tsx
import { Glyph } from "./glyph";
import s from "./proof-line.module.css";

/** Not dismissible, on every page (spec §2.4). The narrow variant fits 390 px phones. */
export function ProofLine() {
  return (
    <p className={s.proof} data-proof="">
      <span className={s.wide}>Every call, rule and booking here is recorded</span>
      <span className={s.narrow}>Everything here is recorded</span>
      <span aria-hidden="true">·</span>
      <a href="/#how-it-works">how it works<Glyph name="arrow" size={12} /></a>
    </p>
  );
}
```

`web/src/ui/site-header.module.css`:
```css
.header {
  border-bottom: 1px solid var(--line);
  background: var(--paper);
}
.night {
  border-bottom-color: var(--night-line);
}
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  min-height: 3.5rem;
}
.brand {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  font-weight: 600;
  font-size: var(--step-lead);
  letter-spacing: -0.03em;
  text-decoration: none;
}
.nav ul {
  display: flex;
  gap: var(--space-4);
  list-style: none;
  font-size: var(--step-small);
}
.nav a {
  display: inline-block;
  text-decoration: none;
  padding-block: var(--space-3);
}
.nav a:hover {
  text-decoration: underline;
}
@media (max-width: 30rem) {
  .nav ul {
    gap: var(--space-3);
  }
  .hideNarrow {
    display: none;
  }
}
```

`web/src/ui/site-header.tsx`:
```tsx
import { DEMO_RUN_ID } from "@shared/recorded-run";
import { paths } from "@shared/routes";
import { cx } from "../lib/format";
import { Link } from "../router";
import { Mark } from "./glyph";
import s from "./site-header.module.css";

export function SiteHeader({ tone = "paper" }: { tone?: "paper" | "night" }) {
  return (
    <header className={cx(s.header, tone === "night" && "night", tone === "night" && s.night)}>
      <div className={cx("frame", s.row)}>
        <Link href="/" className={s.brand} aria-label="Covered, home">
          <Mark />
          <span aria-hidden="true">Covered</span>
        </Link>
        <nav className={s.nav} aria-label="Main">
          <ul>
            <li className={s.hideNarrow}><a href="/#how-it-works">How it works</a></li>
            <li><Link href={paths.replay(DEMO_RUN_ID)}>Simulated run</Link></li>
            <li><Link href={paths.status()}>Status</Link></li>
          </ul>
        </nav>
      </div>
    </header>
  );
}
```

`web/src/ui/site-footer.module.css`:
```css
.footer {
  padding-block: var(--space-10) var(--space-8);
}
.grid {
  display: grid;
  gap: var(--space-8);
}
@media (min-width: 48rem) {
  .grid {
    grid-template-columns: 2fr 1fr 1fr;
  }
}
.brand {
  display: grid;
  gap: var(--space-3);
  max-width: 28rem;
}
.brand p {
  color: var(--on-night-muted);
}
.col {
  display: grid;
  align-content: start;
  gap: var(--space-3);
}
.col h2 {
  font-family: var(--font-mono);
  font-size: var(--step-caption);
  font-weight: 400;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--on-night-muted);
}
.col ul {
  list-style: none;
  display: grid;
  gap: var(--space-2);
}
.col a {
  display: inline-block;
  padding-block: var(--space-1);
}
.facts {
  grid-column: 1 / -1;
  padding-top: var(--space-6);
  border-top: 1px solid var(--night-line);
  font-family: var(--font-mono);
  font-size: var(--step-caption);
  color: var(--on-night-muted);
}
```

`web/src/ui/site-footer.tsx`:
```tsx
import { DEMO_RUN_ID } from "@shared/recorded-run";
import { paths } from "@shared/routes";
import { cx } from "../lib/format";
import { Link } from "../router";
import { Mark } from "./glyph";
import s from "./site-footer.module.css";

/** Navy footer with mono column heads; the credit is text only (no third-party logo, spec §2.4). */
export function SiteFooter() {
  return (
    <footer className={cx("night", s.footer)}>
      <div className={cx("frame", s.grid)}>
        <div className={s.brand}>
          <Mark />
          <p>Covered is a phone line for home-care agencies. A caregiver calls in sick; Covered phones the right replacements at once and books the first yes.</p>
        </div>
        <nav className={s.col} aria-label="Product">
          <h2>Product</h2>
          <ul>
            <li><a href="/#how-it-works">How it works</a></li>
            <li><Link href={paths.replay(DEMO_RUN_ID)}>Simulated run</Link></li>
          </ul>
        </nav>
        <nav className={s.col} aria-label="Proof">
          <h2>Proof</h2>
          <ul>
            <li><Link href={paths.status()}>Status</Link></li>
            <li><a href="/fonts/OFL-geist.txt">Font licences (SIL OFL)</a></li>
          </ul>
        </nav>
        <p className={s.facts}>Built on Twilio ConversationRelay · No trackers · No cookies</p>
      </div>
    </footer>
  );
}
```

`web/src/ui/page-frame.tsx`:
```tsx
import type { ReactNode } from "react";
import { ProofLine } from "./proof-line";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";

/** Every page: skip link, proof line, header, one main, footer. */
export function PageFrame({ children, tone = "paper" }: { children: ReactNode; tone?: "paper" | "night" }) {
  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <ProofLine />
      <SiteHeader tone={tone} />
      <main id="main" tabIndex={-1}>{children}</main>
      <SiteFooter />
    </>
  );
}
```

`web/src/ui/pill.module.css`:
```css
.pill {
  display: inline-flex;
  align-items: center;
  gap: var(--space-3);
  min-height: 2.75rem;
  padding: var(--space-1) var(--space-1) var(--space-1) var(--space-5);
  border: 1px solid var(--ink);
  border-radius: var(--radius-pill);
  background: var(--ink);
  color: var(--on-ink);
  font: inherit;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
}
.round {
  display: grid;
  place-items: center;
  width: 2.25rem;
  height: 2.25rem;
  border-radius: var(--radius-pill);
  background: var(--paper);
  color: var(--ink);
}
.secondary {
  background: transparent;
  color: var(--ink);
  border-color: var(--line-strong);
}
.secondary .round {
  background: var(--ink);
  color: var(--on-ink);
}
:global(.night) .pill {
  background: var(--paper);
  border-color: var(--paper);
  color: var(--ink);
}
:global(.night) .pill .round {
  background: var(--ink);
  color: var(--on-ink);
}
:global(.night) .secondary {
  background: transparent;
  color: var(--on-night);
  border-color: var(--night-line-strong);
}
:global(.night) .secondary .round {
  background: var(--paper);
  color: var(--ink);
}
.disabled,
:global(.night) .disabled {
  cursor: not-allowed;
  padding-inline: var(--space-5);
  background: transparent;
  color: var(--muted);
  border: 1px dashed var(--line-strong);
}
:global(.night) .disabled {
  color: var(--on-night-muted);
  border-color: var(--night-line-strong);
}
.reason {
  display: block;
  margin-top: var(--space-2);
  font-size: var(--step-small);
  color: var(--muted);
}
:global(.night) .reason {
  color: var(--on-night-muted);
}
@media (prefers-reduced-motion: no-preference) {
  .pill .round {
    transition: transform var(--dur-quick) var(--ease-out-expo);
  }
  .pill:hover .round {
    transform: translateX(2px);
  }
  .pill:active {
    transform: scale(0.98);
  }
}
```

`web/src/ui/pill.tsx`:
```tsx
import { useId, type ButtonHTMLAttributes, type ReactNode } from "react";
import { cx } from "../lib/format";
import { Link } from "../router";
import { Glyph, type GlyphName } from "./glyph";
import s from "./pill.module.css";

type Variant = "primary" | "secondary";

export function PillLink({ href, children, variant = "primary", glyph = "arrow" }: { href: string; children: ReactNode; variant?: Variant; glyph?: GlyphName }) {
  return (
    <Link href={href} className={cx(s.pill, variant === "secondary" && s.secondary)}>
      {children}
      <span className={s.round}><Glyph name={glyph} /></span>
    </Link>
  );
}

export function PillButton({ children, variant = "primary", glyph = "arrow", className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; glyph?: GlyphName }) {
  return (
    <button type="button" {...rest} className={cx(s.pill, variant === "secondary" && s.secondary, className)}>
      {children}
      <span className={s.round}><Glyph name={glyph} /></span>
    </button>
  );
}

/** A disabled action says why, and what unlocks it (premium-product-ui §6.1). It stays focusable so the reason is read. */
export function DisabledPill({ children, reason }: { children: ReactNode; reason: string }) {
  const id = useId();
  return (
    <span>
      <button type="button" className={cx(s.pill, s.disabled)} aria-disabled="true" aria-describedby={id} onClick={(e) => e.preventDefault()}>
        {children}
      </button>
      <span id={id} className={s.reason}>{reason}</span>
    </span>
  );
}
```

- [ ] **Step 5: Write the status chip, the mono timer and the designed states**

`web/src/ui/status-chip.module.css`:
```css
.chip {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-1) var(--space-3);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-pill);
  font-size: var(--step-small);
  font-weight: 600;
  background: var(--surface);
  color: var(--ink);
}
.chip[data-tone="live"] {
  color: var(--dawn-ink);
  border-color: var(--dawn);
}
.chip[data-tone="good"] {
  color: var(--covered);
  border-color: var(--covered);
}
.chip[data-tone="bad"] {
  color: var(--alert);
  border-color: var(--alert);
}
.chip[data-tone="quiet"] {
  color: var(--muted);
}
```

`web/src/ui/status-chip.tsx`:
```tsx
import type { CampaignStatus } from "@shared/events";
import { Glyph } from "./glyph";
import { CAMPAIGN_STATUS } from "./state-words";
import s from "./status-chip.module.css";

export function StatusChip({ status }: { status: CampaignStatus }) {
  const look = CAMPAIGN_STATUS[status];
  return (
    <span className={s.chip} data-tone={look.tone} data-status={status}>
      <Glyph name={look.glyph} />
      {look.word}
    </span>
  );
}
```

`web/src/ui/mono-timer.module.css`:
```css
.timer {
  display: inline-flex;
  align-items: baseline;
  gap: var(--space-2);
  margin: 0;
}
.label {
  font-size: var(--step-small);
  color: var(--muted);
}
.value {
  font-size: var(--step-h2);
  line-height: 1;
  letter-spacing: -0.02em;
}
.compact .value {
  font-size: var(--step-title);
}
.timer[data-frozen="true"][data-status="FILLED"] .value {
  color: var(--covered);
}
/* The landing hero sits on night: covered green needs its night tint there (axe, Task 17). */
:global(.night) .timer[data-frozen="true"][data-status="FILLED"] .value {
  color: var(--covered-on-night);
}
:global(.night) .label {
  color: var(--on-night-muted);
}
```

`web/src/ui/mono-timer.tsx`:
```tsx
import { timeOpenMs, type BoardState } from "@shared/board-reducer";
import { cx, formatDuration, isoDuration } from "../lib/format";
import s from "./mono-timer.module.css";

export interface TimerReading { label: string; ms: number; frozen: boolean }

/** "Time open 0:38" while the shift is open; it freezes into "Covered in 0:41" (spec §3.1) or names how it ended. */
export function timerReading(b: BoardState, now: Date): TimerReading {
  const ms = timeOpenMs(b, now);
  switch (b.status) {
    case "FILLED": return { label: "Covered in", ms: b.receipt?.timeToFillMs ?? ms, frozen: true };
    case "CANCELLED": return { label: "Cancelled after", ms, frozen: true };
    case "UNFILLED": return { label: "Not covered after", ms, frozen: true };
    case "HANDED_OFF": return { label: "Handed off after", ms, frozen: true };
    default: return { label: "Time open", ms, frozen: false };
  }
}

export function MonoTimer({ board, now, size = "hero" }: { board: BoardState; now: Date; size?: "hero" | "compact" }) {
  const r = timerReading(board, now);
  return (
    <p className={cx(s.timer, size === "compact" && s.compact)} data-frozen={r.frozen} data-status={board.status}>
      <span className={s.label}>{r.label}</span>
      <time className={cx("voice-machine", s.value)} dateTime={isoDuration(r.ms)}>{formatDuration(r.ms)}</time>
    </p>
  );
}
```

`web/src/ui/states.module.css`:
```css
.skeleton {
  display: grid;
  gap: var(--space-3);
}
.bar {
  height: 1rem;
  border-radius: var(--radius-chip);
  background: var(--sunken);
}
.bar:nth-child(3n + 2) {
  width: 80%;
}
.bar:nth-child(3n) {
  width: 55%;
}
@media (prefers-reduced-motion: no-preference) {
  .bar {
    animation: breathe 1.6s var(--ease-in-out-sine) infinite alternate;
  }
}
@keyframes breathe {
  to {
    opacity: 0.55;
  }
}
.empty,
.error {
  display: grid;
  gap: var(--space-3);
  justify-items: start;
  padding: var(--space-7);
  border-radius: var(--radius-card);
}
.empty {
  border: 1.5px dashed var(--line-strong);
}
.empty > svg {
  color: var(--dawn-ink);
}
.error {
  border: 1.5px solid var(--alert);
  background: var(--surface);
}
.error h2 {
  font-size: var(--step-title);
}
.code {
  font-size: var(--step-small);
  color: var(--muted);
}
```

`web/src/ui/states.tsx`:
```tsx
import type { ReactNode } from "react";
import { cx } from "../lib/format";
import { Glyph } from "./glyph";
import { PillButton } from "./pill";
import s from "./states.module.css";

/** Shaped like the content it stands in for; silent for screen readers except its label. */
export function Skeleton({ lines = 3, label }: { lines?: number; label: string }) {
  return (
    <div className={s.skeleton} role="status" aria-busy="true" aria-label={label}>
      {Array.from({ length: lines }, (_, i) => <span key={i} className={s.bar} aria-hidden="true" />)}
    </div>
  );
}

export function EmptyState({ title, children, action, level = 2 }: { title: string; children: ReactNode; action?: ReactNode; level?: 1 | 2 | 3 }) {
  const Heading = `h${level}` as "h1" | "h2" | "h3";
  return (
    <section className={s.empty}>
      <Glyph name="gap" size={28} />
      <Heading>{title}</Heading>
      <p>{children}</p>
      {action}
    </section>
  );
}

/** Title = what happened; hint = what to do; the code is chosen by us, never copied from an untrusted message. */
export function ErrorBox({ title, hint, code, onRetry }: { title: string; hint: string; code: string; onRetry?: () => void }) {
  return (
    <section className={s.error} role="alert">
      <h2>{title}</h2>
      <p>{hint}</p>
      <p className={cx("voice-machine", s.code)}>Code <span>{code}</span></p>
      {onRetry ? <PillButton variant="secondary" onClick={onRetry}>Try again</PillButton> : null}
    </section>
  );
}
```

`web/src/pages/not-found.tsx`:
```tsx
import { PageFrame } from "../ui/page-frame";
import { PillLink } from "../ui/pill";
import { EmptyState } from "../ui/states";

export function NotFoundPage() {
  return (
    <PageFrame>
      <div className="page-narrow">
        <EmptyState level={1} title="Nothing here" action={<PillLink href="/">Go to the start</PillLink>}>
          This address doesn't match a page. Board links look like /board/ followed by a campaign id.
        </EmptyState>
      </div>
    </PageFrame>
  );
}
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npx vitest run --project web`
Expected: PASS — format 3, ui 10, and Task 1's router tests still pass against the framed not-found page (its heading and "Go to the start" link keep their names).

Run: `npm test && npm run typecheck && npm run web:build`
Expected: all pass. Task 2's token test still passes: every new colour is a token and every text colour a text token. Task 3's glyph-coverage test passes: arrows, dots and checks are drawn as SVG, never typed.

- [ ] **Step 7: Commit**

```bash
git add web/src/css-modules.d.ts web/src/lib/format.ts web/src/ui web/src/pages/not-found.tsx web/test/format.test.ts web/test/ui.test.tsx
git commit -m "feat(web): primitives - state glyphs and words, untrusted text, proof line, frame, pills, timer, states

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 9: The roster strip — the gap in the roster, eight drawn states with glyph and word

**Files:**
- Create: `web/src/board/roster.ts`, `web/src/board/roster-strip.tsx`, `web/src/board/roster-strip.module.css`
- Test: `web/test/roster.test.tsx`

**Interfaces:**
- Consumes: `BoardState`, `LIVE_LANE_STATES` (engine Task 10), `Glyph`, `clockTime`, `cx` (Task 8), the recorded run (Task 7).
- Produces:
  - `web/src/board/roster.ts`: `type RosterState = "scheduled" | "open" | "dialing" | "partial" | "pending" | "covered" | "escalated" | "cancelled"` (spec §2.1, in that order), `ROSTER_STATES: readonly RosterState[]`, `ROSTER_LOOK: Record<RosterState, { word; glyph }>`, `rosterState(board): RosterState`, `rosterGeometry(board): RosterGeometry | null` with `{ ticks: { leftPct; label }[]; block: { leftPct; widthPct }; partial: { leftPct; widthPct }[] }` (axis = shift start − 2 h to shift end + 2 h, ticks on whole hours), `rosterLabel(board): string` (the sentence a screen reader hears).
  - `RosterStrip({ board, compact? })` — one row: the hour axis and the shift block drawn in its state, with the state's glyph and word always visible beside it (never colour alone); `RosterLegend()` — the eight states, each a small block, glyph and word.
  - Data hooks for tests and the Snap: the block carries `data-roster-state`; the strip's figure carries `role="img"` and `aria-label={rosterLabel(board)}`.

The strip draws only this campaign's shift: the Board has no other shifts of the day, and the strip never invents them (W10).

- [ ] **Step 1: Write the failing test**

`web/test/roster.test.tsx`:
```tsx
import { foldEvents, type BoardState } from "@shared/board-reducer";
import type { CampaignStatus } from "@shared/events";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ROSTER_LOOK, ROSTER_STATES, rosterGeometry, rosterLabel, rosterState } from "../src/board/roster";
import { RosterLegend, RosterStrip } from "../src/board/roster-strip";
import { demoRun } from "../src/runs/demo-run";

const events = demoRun.events;
const filled = foldEvents(events);
const upTo = (type: string) => foldEvents(events.slice(0, events.findIndex((e) => e.type === type) + 1));
const as = (b: BoardState, status: CampaignStatus, extra: Partial<BoardState> = {}): BoardState => ({ ...b, status, ...extra });

describe("rosterState", () => {
  it("maps every campaign moment to one of the eight drawn states", () => {
    expect(rosterState(foldEvents([]))).toBe("scheduled");
    expect(rosterState(upTo("campaign.created"))).toBe("open");
    expect(rosterState(upTo("attempt.dialing"))).toBe("dialing");
    expect(rosterState(filled)).toBe("covered");
    const dialingNoLive = as(upTo("campaign.ranked"), "DIALING");
    expect(rosterState(dialingNoLive)).toBe("open");
    expect(rosterState(as(filled, "PARTIAL_PENDING", { receipt: null }))).toBe("partial");
    expect(rosterState(as(filled, "PENDING_APPROVAL", { receipt: null }))).toBe("pending");
    expect(rosterState(as(filled, "ESCALATED", { receipt: null }))).toBe("escalated");
    expect(rosterState(as(filled, "UNFILLED", { receipt: null }))).toBe("escalated");
    expect(rosterState(as(filled, "HANDED_OFF", { receipt: null }))).toBe("escalated");
    expect(rosterState(as(filled, "CANCELLED", { receipt: null }))).toBe("cancelled");
  });

  it("has a word and a glyph for each state", () => {
    expect(ROSTER_STATES).toEqual(["scheduled", "open", "dialing", "partial", "pending", "covered", "escalated", "cancelled"]);
    const words = ROSTER_STATES.map((s) => ROSTER_LOOK[s].word);
    expect(new Set(words).size).toBe(8);
  });
});

describe("rosterGeometry", () => {
  it("places the shift on an hour axis from two hours before to two hours after", () => {
    const g = rosterGeometry(filled)!;
    // 8:00–12:00 on a 6:00–14:00 axis.
    expect(g.block).toEqual({ leftPct: 25, widthPct: 50 });
    expect(g.ticks.map((t) => t.label)).toEqual(["6 a.m.", "7 a.m.", "8 a.m.", "9 a.m.", "10 a.m.", "11 a.m.", "12 p.m.", "1 p.m.", "2 p.m."]);
    expect(g.ticks[0]!.leftPct).toBe(0);
    expect(g.ticks.at(-1)!.leftPct).toBe(100);
    expect(rosterGeometry(foldEvents([]))).toBeNull();
  });

  it("draws a partial offer over the window it covers", () => {
    const shift = filled.shift!;
    const start = new Date(Date.parse(shift.startAt) + 3_600_000).toISOString();
    const g = rosterGeometry({ ...filled, partialOffers: [{ offerId: "po_1", attemptId: "att_1", caregiverId: "cg_minh", firstName: "Minh", startAt: start, endAt: shift.endAt }] })!;
    expect(g.partial).toEqual([{ leftPct: 37.5, widthPct: 37.5 }]);
  });
});

describe("RosterStrip", () => {
  it("shows the state's glyph and word next to the block, and the winner's name in a covered gap", () => {
    const { container } = render(<RosterStrip board={filled} />);
    const figure = screen.getByRole("img");
    expect(figure.getAttribute("aria-label")).toBe(rosterLabel(filled));
    expect(rosterLabel(filled)).toBe("Mrs. Alvarez, 8:00 a.m. to 12:00 p.m.: Covered by Minh.");
    const block = container.querySelector("[data-roster-state]")!;
    expect(block.getAttribute("data-roster-state")).toBe("covered");
    expect(block.textContent).toContain("Minh");
    expect(container.textContent).toContain("Covered");
    expect(container.querySelector("[data-glyph='check']")).not.toBeNull();
  });

  it("says the gap is open, and who is being called, while dialing", () => {
    const dialing = foldEvents(events.slice(0, events.findIndex((e) => e.type === "attempt.ringing")));
    render(<RosterStrip board={dialing} />);
    expect(rosterLabel(dialing)).toMatch(/^Mrs\. Alvarez, .*: Calling 3 people\.$/);
    expect(screen.getByText("Calling 3")).toBeTruthy();
  });

  it("renders nothing before the campaign has a shift", () => {
    const { container } = render(<RosterStrip board={foldEvents([])} />);
    expect(container.textContent).toBe("");
  });
});

describe("RosterLegend", () => {
  it("lists the eight states, each with a drawn block, a glyph and its word", () => {
    const { container } = render(<RosterLegend />);
    const items = container.querySelectorAll("li");
    expect(items).toHaveLength(8);
    items.forEach((li, i) => {
      expect(li.textContent).toBe(ROSTER_LOOK[ROSTER_STATES[i]!].word);
      expect(li.querySelector("[data-roster-state]")!.getAttribute("data-roster-state")).toBe(ROSTER_STATES[i]);
      expect(li.querySelector("svg")).not.toBeNull();
    });
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run --project web web/test/roster.test.tsx`
Expected: FAIL — `Cannot find module '../src/board/roster'`.

- [ ] **Step 3: Write the mapping and the geometry**

`web/src/board/roster.ts`:
```ts
import { LIVE_LANE_STATES, type BoardState } from "@shared/board-reducer";
import { clockTime } from "../lib/format";
import type { GlyphName } from "../ui/glyph";

/** The eight drawn states of a shift (spec §2.1), in the spec's order. */
export type RosterState = "scheduled" | "open" | "dialing" | "partial" | "pending" | "covered" | "escalated" | "cancelled";
export const ROSTER_STATES: readonly RosterState[] = ["scheduled", "open", "dialing", "partial", "pending", "covered", "escalated", "cancelled"];

export const ROSTER_LOOK: Record<RosterState, { word: string; glyph: GlyphName }> = {
  scheduled: { word: "Scheduled", glyph: "block" },
  open: { word: "Open", glyph: "gap" },
  dialing: { word: "Calling", glyph: "lines" },
  partial: { word: "Part offered", glyph: "hatch" },
  pending: { word: "Waiting for approval", glyph: "hold" },
  covered: { word: "Covered", glyph: "check" },
  escalated: { word: "Escalated", glyph: "person" },
  cancelled: { word: "Cancelled", glyph: "strike" },
};

export function rosterState(b: BoardState): RosterState {
  if (!b.shift) return "scheduled";
  switch (b.status) {
    case "FILLED": return "covered";
    case "ESCALATED":
    case "UNFILLED":
    case "HANDED_OFF": return "escalated";
    case "CANCELLED": return "cancelled";
    case "PENDING_APPROVAL": return "pending";
    case "PARTIAL_PENDING": return "partial";
    default: return b.lanes.some((l) => LIVE_LANE_STATES.includes(l.state)) ? "dialing" : "open";
  }
}

export interface Span { leftPct: number; widthPct: number }
export interface RosterGeometry { ticks: { leftPct: number; label: string }[]; block: Span; partial: Span[] }

const HOUR = 3_600_000;
const round = (n: number) => Math.round(n * 100) / 100;

export function rosterGeometry(b: BoardState): RosterGeometry | null {
  if (!b.shift) return null;
  const start = Date.parse(b.shift.startAt);
  const end = Date.parse(b.shift.endAt);
  const from = Math.floor((start - 2 * HOUR) / HOUR) * HOUR;
  const to = Math.ceil((end + 2 * HOUR) / HOUR) * HOUR;
  const pct = (t: number) => round(((t - from) / (to - from)) * 100);
  const span = (a: number, z: number): Span => ({ leftPct: pct(a), widthPct: round(pct(z) - pct(a)) });
  const ticks = [];
  for (let t = from; t <= to; t += HOUR) {
    ticks.push({ leftPct: pct(t), label: clockTime(new Date(t).toISOString(), b.tz).replace(":00", "").replace(" ", " ") });
  }
  return {
    ticks,
    block: span(start, end),
    partial: b.partialOffers.map((o) => span(Math.max(start, Date.parse(o.startAt)), Math.min(end, Date.parse(o.endAt)))),
  };
}

/** What the strip says when it cannot be seen. */
export function rosterLabel(b: BoardState): string {
  if (!b.shift) return "No shift yet.";
  const when = `${clockTime(b.shift.startAt, b.tz)} to ${clockTime(b.shift.endAt, b.tz)}`;
  const state = rosterState(b);
  const live = b.lanes.filter((l) => LIVE_LANE_STATES.includes(l.state)).length;
  const detail: Record<RosterState, string> = {
    scheduled: "Scheduled",
    open: "Open, nobody booked yet",
    dialing: `Calling ${live} ${live === 1 ? "person" : "people"}`,
    partial: `Part of the shift offered by ${b.partialOffers.map((o) => o.firstName).join(" and ") || "a caregiver"}`,
    pending: `${b.pending?.firstName ?? "A caregiver"} said yes, waiting for approval`,
    covered: `Covered by ${b.receipt?.firstName ?? "a caregiver"}`,
    escalated: "Escalated to the scheduler",
    cancelled: "Cancelled",
  };
  return `${b.shift.clientName}, ${when}: ${detail[state]}.`;
}
```

- [ ] **Step 4: Write the strip and the legend**

`web/src/board/roster-strip.module.css`:
```css
.strip {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-4);
  margin: 0;
}
.track {
  position: relative;
  height: 3.25rem;
  border-bottom: 1px solid var(--line-strong);
  container-type: inline-size;
}
/* Hour labels never collide: every other hour on a narrow strip, every third on a very narrow one (screens, Task 17). */
@container (max-width: 40rem) {
  .tick:nth-child(even) {
    visibility: hidden;
  }
}
@container (max-width: 24rem) {
  .tick:not(:nth-child(3n + 1)) {
    visibility: hidden;
  }
}
.compact .track {
  height: 2.5rem;
}
.tick {
  position: absolute;
  bottom: -1.25rem;
  transform: translateX(-50%);
  font-family: var(--font-mono);
  font-size: var(--step-caption);
  color: var(--muted);
  white-space: nowrap;
}
.tick:first-child {
  transform: none;
}
.tick:last-child {
  transform: translateX(-100%);
}
.block,
.swatch {
  border-radius: var(--radius-chip);
}
.block {
  position: absolute;
  top: var(--space-2);
  bottom: var(--space-2);
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding-inline: var(--space-3);
  overflow: hidden;
  font-weight: 600;
  font-size: var(--step-small);
  white-space: nowrap;
}
.swatch {
  display: inline-block;
  width: 2rem;
  height: 1rem;
  flex: none;
}
[data-roster-state="scheduled"] {
  background: var(--ink);
  color: var(--on-ink);
}
[data-roster-state="open"],
[data-roster-state="dialing"] {
  background: var(--surface);
  border: 2px dashed var(--dawn);
  color: var(--dawn-ink);
}
[data-roster-state="partial"] {
  background: var(--surface);
  border: 2px dashed var(--dawn);
  color: var(--dawn-ink);
}
[data-roster-state="pending"] {
  background: var(--surface);
  border: 2px solid var(--covered);
  color: var(--covered);
}
[data-roster-state="covered"] {
  background: var(--covered);
  color: var(--on-covered);
}
[data-roster-state="escalated"] {
  background: var(--surface);
  border: 2px solid var(--alert);
  color: var(--alert);
}
[data-roster-state="cancelled"] {
  background: var(--sunken);
  border: 1px solid var(--line-strong);
  color: var(--muted);
  text-decoration: line-through;
}
.hatch {
  position: absolute;
  top: var(--space-2);
  bottom: var(--space-2);
  border-radius: var(--radius-chip);
  background: repeating-linear-gradient(135deg, var(--dawn) 0 2px, transparent 2px 7px);
  opacity: 0.6;
  pointer-events: none;
}
.word {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  font-weight: 600;
}
.word[data-tone="covered"] {
  color: var(--covered);
}
.word[data-tone="open"] {
  color: var(--dawn-ink);
}
.word[data-tone="escalated"] {
  color: var(--alert);
}
.legend {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3) var(--space-5);
  list-style: none;
  font-size: var(--step-small);
}
.legend li {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
}
.legend svg {
  color: var(--muted);
}
@media (prefers-reduced-motion: no-preference) {
  .track [data-roster-state="open"],
  .track [data-roster-state="dialing"] {
    animation: gap-pulse 2.4s var(--ease-in-out-sine) infinite alternate;
  }
}
@keyframes gap-pulse {
  to {
    border-color: var(--line-strong);
  }
}
```

`web/src/board/roster-strip.tsx`:
```tsx
import { LIVE_LANE_STATES, type BoardState } from "@shared/board-reducer";
import { cx } from "../lib/format";
import { Glyph } from "../ui/glyph";
import { ROSTER_LOOK, ROSTER_STATES, rosterGeometry, rosterLabel, rosterState, type RosterState } from "./roster";
import s from "./roster-strip.module.css";

const TONE: Partial<Record<RosterState, string>> = { covered: "covered", open: "open", dialing: "open", partial: "open", escalated: "escalated" };

/** The gap in the roster (spec §2.1): this shift on its hour axis, drawn in its state, with glyph and word beside it. */
export function RosterStrip({ board, compact = false }: { board: BoardState; compact?: boolean }) {
  const g = rosterGeometry(board);
  if (!g) return null;
  const state = rosterState(board);
  const look = ROSTER_LOOK[state];
  const live = board.lanes.filter((l) => LIVE_LANE_STATES.includes(l.state)).length;
  const inBlock = state === "covered" ? board.receipt?.firstName : state === "dialing" ? `Calling ${live}` : board.shift?.clientName;
  return (
    <figure className={cx(s.strip, compact && s.compact)} role="img" aria-label={rosterLabel(board)} data-snap-target="roster">
      <div className={s.track} aria-hidden="true">
        {g.ticks.map((t) => <span key={t.leftPct} className={s.tick} style={{ left: `${t.leftPct}%` }}>{t.label}</span>)}
        <span className={s.block} data-roster-state={state} style={{ left: `${g.block.leftPct}%`, width: `${g.block.widthPct}%` }}>
          {state === "covered" ? <Glyph name="check" /> : null}
          {inBlock}
        </span>
        {g.partial.map((p, i) => <span key={i} className={s.hatch} style={{ left: `${p.leftPct}%`, width: `${p.widthPct}%` }} />)}
      </div>
      <span className={s.word} data-tone={TONE[state]} aria-hidden="true">
        <Glyph name={look.glyph} />
        {look.word}
      </span>
    </figure>
  );
}

export function RosterLegend() {
  return (
    <ul className={s.legend} aria-label="Roster states">
      {ROSTER_STATES.map((state) => (
        <li key={state}>
          <span className={s.swatch} data-roster-state={state} aria-hidden="true" />
          <Glyph name={ROSTER_LOOK[state].glyph} />
          {ROSTER_LOOK[state].word}
        </li>
      ))}
    </ul>
  );
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run --project web web/test/roster.test.tsx`
Expected: PASS (8 tests).

Run: `npm test && npm run typecheck`
Expected: all pass (the inline `style` attributes carry only positions; CSP allows them through `style-src-attr 'unsafe-inline'`, Task 6).

- [ ] **Step 6: Commit**

```bash
git add web/src/board/roster.ts web/src/board/roster-strip.tsx web/src/board/roster-strip.module.css web/test/roster.test.tsx
git commit -m "feat(web): roster strip with the eight drawn shift states and a legend

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 10: Lane card, "Why these people", "What happened", "Lan hears", escalation countdown and the receipt card

**Files:**
- Create: `web/src/board/lane-card.tsx`, `web/src/board/lane-card.module.css`, `web/src/board/why-panel.tsx`, `web/src/board/timeline.tsx`, `web/src/board/caller-hears.tsx`, `web/src/board/escalation.tsx`, `web/src/board/receipt-card.tsx`, `web/src/board/panels.module.css`
- Test: `web/test/lane-card.test.tsx`, `web/test/panels.test.tsx`

**Interfaces:**
- Consumes: `Lane`, `BoardState`, `laneElapsedMs`, `escalationCountdownMs`, `isTerminal` (engine Task 10), `LANE_STATE`, `UntrustedText`, `Glyph`, `formatDuration`, `isoDuration`, `clockTime`, `cx` (Task 8), the recorded run (Task 7).
- Produces:
  - `LaneCard({ lane, now, variant?: "full" | "won" | "collapsed" })` — fixed-height card (no layout shift as turns arrive): state glyph + word + mono elapsed, "played by AI" label when `lane.playedByAi`, the last three turns (person = human voice, agent = product voice, interruptions marked with the scissors glyph and the word), tool chips `name → summary · N ms` (arrow drawn); `collapsed` shows only the wrap-up line; `won` adds the green rim. The root carries `data-lane-state` and `data-variant`.
  - `wrapUpLine(lane): string` — "Rosa: declined, I can't do mornings now", "Rosa: shift taken, thanked and ended" (spec §3.1), one per state.
  - `RULE_LABEL: Record<string, string>` — words for every rule type and fixed constraint that can exclude someone.
  - `WhyPanel({ board })` — counts sentence, ranked candidates with one-line reasons (first six, the rest behind "Show all N"), caregivers who need approval, excluded caregivers with the rule.
  - `Timeline({ board })` — "What happened": one sentence per entry with a mono clock time.
  - `CallerHears({ board })` — "{first name} hears" ticker with the latest line, or "Nothing yet".
  - `Escalation({ board, now })` — countdown to the fixed deadline, "Escalated at …", or "Covered before the deadline"; plus the mode line.
  - `ReceiptCard({ board, headingRef? })` — `<h2 tabIndex={-1}>` "Booked: Minh for Mrs. Alvarez", booking id, booked-at in the campaign's zone and in UTC, time to fill, how it was booked, the follow-ups. Renders nothing before `shift.filled`.

- [ ] **Step 1: Write the failing tests**

`web/test/lane-card.test.tsx`:
```tsx
import { foldEvents, laneElapsedMs, type Lane, type LaneState } from "@shared/board-reducer";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LaneCard, wrapUpLine } from "../src/board/lane-card";
import { formatDuration } from "../src/lib/format";
import { demoRun } from "../src/runs/demo-run";
import { LANE_STATE } from "../src/ui/state-words";

const board = foldEvents(demoRun.events);
const lane = (name: string) => board.lanes.find((l) => l.firstName === name)!;
const NOW = new Date(Date.parse(board.openedAt!) + 60_000);

describe("LaneCard", () => {
  it("shows the state's glyph, word and elapsed time, and says the caregiver was played by AI", () => {
    const { container } = render(<LaneCard lane={lane("Minh")} now={NOW} />);
    const card = container.firstElementChild!;
    expect(card.getAttribute("data-lane-state")).toBe("won");
    expect(within(card as HTMLElement).getByText("Booked")).toBeTruthy();
    expect(card.querySelector("[data-glyph='check']")).not.toBeNull();
    expect(card.querySelector("time")!.textContent).toBe(formatDuration(laneElapsedMs(lane("Minh"), NOW)));
    expect(screen.getByText("played by AI")).toBeTruthy();
  });

  it("shows the last three turns in two voices and the tool chips in the machine voice", () => {
    const minh = lane("Minh");
    const { container } = render(<LaneCard lane={minh} now={NOW} />);
    const turns = container.querySelectorAll("[data-turn]");
    expect(turns).toHaveLength(minh.turns.length);
    expect(minh.turns.length).toBeLessThanOrEqual(3);
    turns.forEach((t, i) => {
      const voice = minh.turns[i]!.speaker === "person" ? "voice-human" : null;
      expect(t.querySelector("bdi")!.className || null).toBe(voice);
    });
    const chip = container.querySelector("[data-tool]")!;
    expect(chip.className).toContain("voice-machine");
    expect(chip.textContent).toBe(`accept_shift${minh.tools[0]!.summary} · ${minh.tools[0]!.ms} ms`);
    expect(chip.querySelector("[data-glyph='arrow']")).not.toBeNull();
  });

  it("keeps hostile transcript text inert and marks interruptions with a glyph and a word", () => {
    const hostile: Lane = {
      ...lane("Rosa"),
      turns: [
        { speaker: "person", text: "<script>alert(1)</script>‮gnp.exe", interrupted: false, at: board.openedAt! },
        { speaker: "agent", text: "Minh's on the phone now, and he", interrupted: true, at: board.openedAt! },
      ],
    };
    const { container } = render(<LaneCard lane={hostile} now={NOW} />);
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain("<script>alert(1)</script>gnp.exe");
    const cut = container.querySelectorAll("[data-turn]")[1]!;
    expect(cut.getAttribute("data-interrupted")).toBe("true");
    expect(cut.querySelector("[data-glyph='scissors']")).not.toBeNull();
    expect(cut.textContent).toContain("interrupted");
  });

  it("collapses into its wrap-up line, and the winner gets the rim", () => {
    const { container, rerender } = render(<LaneCard lane={lane("Rosa")} now={NOW} variant="collapsed" />);
    expect(container.firstElementChild!.getAttribute("data-variant")).toBe("collapsed");
    expect(container.textContent).toBe("Rosa: declined, I can't do mornings now");
    rerender(<LaneCard lane={lane("Minh")} now={NOW} variant="won" />);
    expect(container.firstElementChild!.getAttribute("data-variant")).toBe("won");
  });
});

describe("wrapUpLine", () => {
  it("has a line for every way a lane can end", () => {
    const base = lane("Rosa");
    const line = (state: LaneState, reason: string | null = null) => wrapUpLine({ ...base, state, reason });
    expect(line("lost_race")).toBe("Rosa: shift taken, thanked and ended");
    expect(line("declined")).toBe("Rosa: declined");
    expect(line("declined", "  I can't do mornings now ")).toBe("Rosa: declined, I can't do mornings now");
    expect(line("voicemail")).toBe("Rosa: left a voicemail");
    expect(line("won")).toBe("Rosa: booked");
    for (const state of Object.keys(LANE_STATE) as LaneState[]) expect(line(state)).toMatch(/^Rosa: \S/);
  });
});
```

`web/test/panels.test.tsx`:
```tsx
import { foldEvents, type BoardState } from "@shared/board-reducer";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CallerHears } from "../src/board/caller-hears";
import { Escalation } from "../src/board/escalation";
import { ReceiptCard } from "../src/board/receipt-card";
import { Timeline } from "../src/board/timeline";
import { RULE_LABEL, WhyPanel } from "../src/board/why-panel";
import { demoRun } from "../src/runs/demo-run";

const events = demoRun.events;
const filled = foldEvents(events);
const before = (type: string) => foldEvents(events.slice(0, events.findIndex((e) => e.type === type)));
const at = (b: BoardState, s: number) => new Date(Date.parse(b.openedAt!) + s * 1000);

describe("WhyPanel", () => {
  it("summarizes the ranking, lists six candidates with reasons and the rest on request", () => {
    render(<WhyPanel board={filled} />);
    expect(screen.getByRole("heading", { name: "Why these people" })).toBeTruthy();
    expect(screen.getByText("16 can be called · 8 excluded by rules · 1 needs approval")).toBeTruthy();
    const ranked = screen.getByRole("list", { name: "Ranked candidates" });
    expect(within(ranked).getAllByRole("listitem")).toHaveLength(6);
    expect(within(ranked).getAllByRole("listitem")[0]!.textContent).toBe("1Minhworked with Mrs. Alvarez 6× · 2 min away");
    fireEvent.click(screen.getByText("Show all 16"));
    expect(within(screen.getByRole("list", { name: "More candidates" })).getAllByRole("listitem")).toHaveLength(10);
  });

  it("names the rule that excluded each caregiver, and who needs approval", () => {
    render(<WhyPanel board={filled} />);
    const excluded = within(screen.getByRole("list", { name: "Excluded by rules" })).getAllByRole("listitem");
    expect(excluded).toHaveLength(8);
    expect(excluded[0]!.textContent).toBe("AmaraHazard rulecan't be around dog");
    expect(within(screen.getByRole("list", { name: "Needs approval" })).getByRole("listitem").textContent).toBe("Tuanwould reach 42 h");
    for (const e of filled.excluded) expect(RULE_LABEL[e.rule], e.rule).toBeTruthy();
  });

  it("has a designed state before the ranking arrives", () => {
    render(<WhyPanel board={before("campaign.ranked")} />);
    expect(screen.getByText("Checking the rules for everyone on the roster.")).toBeTruthy();
  });
});

describe("Timeline", () => {
  it("tells what happened in order, each line with its time", () => {
    render(<Timeline board={filled} />);
    const items = within(screen.getByRole("list", { name: "What happened" })).getAllByRole("listitem");
    expect(items).toHaveLength(filled.timeline.length);
    expect(items[0]!.querySelector("time")!.textContent).toBe("5:02:00 a.m.");
    expect(items[0]!.textContent).toContain("Lan called out of Mrs. Alvarez's 8:00–12:00 shift.");
  });
});

describe("CallerHears", () => {
  it("shows the latest line the caller hears, or that there is nothing yet", () => {
    const { rerender } = render(<CallerHears board={before("shift.filled")} />);
    expect(screen.getByRole("heading", { name: "Lan hears" })).toBeTruthy();
    expect(screen.getByText("Nothing yet.")).toBeTruthy();
    rerender(<CallerHears board={filled} />);
    expect(screen.getByText(filled.callerHears!.text)).toBeTruthy();
  });
});

describe("Escalation", () => {
  it("counts down to the fixed deadline while open and says when it was not needed", () => {
    const open = before("shift.filled");
    const { rerender } = render(<Escalation board={open} now={at(open, 60)} />);
    const left = (Date.parse(open.escalateAt!) - at(open, 60).getTime()) / 1000;
    expect(screen.getByText("Escalates to the scheduler in")).toBeTruthy();
    expect(document.querySelector("time")!.textContent).toBe(`${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`);
    expect(screen.getByText("Auto-book the first yes")).toBeTruthy();
    rerender(<Escalation board={filled} now={at(filled, 60)} />);
    expect(screen.getByText("Covered before the deadline.")).toBeTruthy();
    rerender(<Escalation board={{ ...open, status: "ESCALATED", escalation: { reason: "timer", at: open.escalateAt! } }} now={at(open, 900)} />);
    expect(screen.getByText(/^Escalated at /)).toBeTruthy();
    rerender(<Escalation board={{ ...open, mode: "ask_first" }} now={at(open, 1000)} />);
    expect(screen.getByText("Escalating now")).toBeTruthy();
    expect(screen.getByText("Ask the scheduler first")).toBeTruthy();
  });
});

describe("ReceiptCard", () => {
  it("shows the booking id and the time in the campaign's zone and in UTC, and its heading takes focus", () => {
    const { container } = render(<ReceiptCard board={filled} />);
    const heading = screen.getByRole("heading", { name: "Booked: Minh for Mrs. Alvarez" });
    expect(heading.getAttribute("tabindex")).toBe("-1");
    expect(screen.getByText(filled.receipt!.bookingId).className).toContain("voice-machine");
    expect(container.textContent).toContain("5:02:18 a.m.");
    expect(container.textContent).toContain("2026-12-10T10:02:18.000Z");
    expect(container.textContent).toContain("Booked automatically on the first yes");
    expect(container.textContent).toContain("Call Lan back");
  });

  it("renders nothing before the booking exists", () => {
    const { container } = render(<ReceiptCard board={before("shift.filled")} />);
    expect(container.textContent).toBe("");
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project web web/test/lane-card.test.tsx web/test/panels.test.tsx`
Expected: FAIL — `Cannot find module '../src/board/lane-card'`.

- [ ] **Step 3: Write the lane card**

`web/src/board/lane-card.module.css`:
```css
.lane {
  display: grid;
  grid-template-rows: auto 1fr auto;
  gap: var(--space-3);
  /* Tall enough for three two-line turns: cards in a row line up and a new turn never moves the page. */
  min-height: 18.5rem;
  padding: var(--space-4);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-card);
  background: var(--surface);
  overflow: hidden;
}
.lane[data-variant="won"] {
  border: 2px solid var(--covered);
  box-shadow: 0 0 0 4px var(--sunken);
}
.lane[data-variant="collapsed"] {
  min-height: 0;
  grid-template-rows: auto;
  padding-block: var(--space-3);
  background: var(--sunken);
  border-color: var(--line);
  color: var(--muted);
  font-size: var(--step-small);
}
/* Two rows at every width: name and timer, then the state word and "played by AI" (never wrapped mid-phrase). */
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  column-gap: var(--space-3);
  row-gap: var(--space-1);
  min-width: 0;
}
.head::after {
  content: "";
  order: 2;
  flex-basis: 100%;
}
.name {
  font-weight: 600;
  font-size: var(--step-lead);
}
.state {
  order: 3;
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  font-size: var(--step-small);
  font-weight: 600;
  white-space: nowrap;
}
.lane[data-tone="live"] .state {
  color: var(--dawn-ink);
}
.lane[data-tone="good"] .state {
  color: var(--covered);
}
.lane[data-tone="bad"] .state {
  color: var(--alert);
}
.lane[data-tone="quiet"] .state {
  color: var(--muted);
}
.elapsed {
  order: 1;
  margin-left: auto;
  font-size: var(--step-small);
}
.ai {
  order: 4;
  white-space: nowrap;
  font-family: var(--font-mono);
  font-size: var(--step-caption);
  color: var(--muted);
  border: 1px solid var(--line);
  border-radius: var(--radius-pill);
  padding: 0 var(--space-2);
}
.turns {
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  gap: var(--space-2);
  list-style: none;
  font-size: var(--step-small);
  line-height: 1.4;
}
.turns li {
  flex: none;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.speaker {
  font-family: var(--font-mono);
  font-size: var(--step-caption);
  color: var(--muted);
  margin-right: var(--space-2);
}
.cut {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  margin-left: var(--space-1);
  color: var(--alert);
  font-family: var(--font-mono);
  font-size: var(--step-caption);
}
.tools {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  list-style: none;
  min-height: 1.75rem;
}
.tool {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  padding: var(--space-1) var(--space-2);
  border-radius: var(--radius-chip);
  background: var(--sunken);
  font-size: var(--step-caption);
}
.tool[data-ok="false"] {
  color: var(--alert);
  border: 1px solid var(--alert);
}
```

`web/src/board/lane-card.tsx`:
```tsx
import { laneElapsedMs, type Lane, type LaneState } from "@shared/board-reducer";
import { cx, formatDuration, isoDuration } from "../lib/format";
import { Glyph } from "../ui/glyph";
import { LANE_STATE } from "../ui/state-words";
import { cleanUntrusted, UntrustedText } from "../ui/untrusted-text";
import s from "./lane-card.module.css";

const WRAP_UP: Record<LaneState, string> = {
  dialing: "still dialing", ringing: "still ringing", talking: "still on the call", machine: "voicemail answered",
  won: "booked", held: "held for approval", released: "hold released", declined: "declined", partial: "offered part of the shift",
  opted_out: "asked not to be called again", lost_race: "shift taken, thanked and ended", ineligible: "no longer eligible",
  no_answer: "no answer", busy: "line busy", voicemail: "left a voicemail", hung_up: "hung up", cancelled: "call stopped, shift taken",
  failed: "call failed", no_response: "no response",
};

/** The line a lane collapses into during the Snap (spec §3.1). The reason is what the person said: cleaned like any outside text. */
export function wrapUpLine(lane: Lane): string {
  const reason = lane.state === "declined" && lane.reason ? `, ${cleanUntrusted(lane.reason, 80)}` : "";
  return `${lane.firstName}: ${WRAP_UP[lane.state]}${reason}`;
}

export function LaneCard({ lane, now, variant = "full" }: { lane: Lane; now: Date; variant?: "full" | "won" | "collapsed" }) {
  const look = LANE_STATE[lane.state];
  if (variant === "collapsed") {
    return (
      <article className={s.lane} data-lane-state={lane.state} data-variant="collapsed" data-tone={look.tone}>
        <UntrustedText text={wrapUpLine(lane)} max={120} />
      </article>
    );
  }
  const elapsed = laneElapsedMs(lane, now);
  return (
    <article className={s.lane} data-lane-state={lane.state} data-variant={variant} data-tone={look.tone} aria-label={`${lane.firstName}: ${look.word}`}>
      <header className={s.head}>
        <span className={s.name}>{lane.firstName}</span>
        <span className={s.state}><Glyph name={look.glyph} />{look.word}</span>
        {lane.playedByAi ? <span className={s.ai}>played by AI</span> : null}
        <time className={cx("voice-machine", s.elapsed)} dateTime={isoDuration(elapsed)}>{formatDuration(elapsed)}</time>
      </header>
      <ol className={s.turns} aria-label={`Last words with ${lane.firstName}`}>
        {lane.turns.map((t, i) => (
          <li key={`${t.at}-${i}`} data-turn={t.speaker} data-interrupted={t.interrupted}>
            <span className={s.speaker}>{t.speaker === "agent" ? "Covered" : lane.firstName}</span>
            <UntrustedText text={t.text} max={160} voice={t.speaker === "person" ? "human" : "product"} />
            {t.interrupted ? <span className={s.cut}><Glyph name="scissors" size={12} />interrupted</span> : null}
          </li>
        ))}
      </ol>
      <ul className={s.tools} aria-label="Tool calls">
        {lane.tools.map((t, i) => (
          <li key={`${t.at}-${i}`} className={cx("voice-machine", s.tool)} data-tool={t.name} data-ok={t.ok}>
            {t.name}<Glyph name="arrow" size={12} />{cleanUntrusted(t.summary, 40)} · {t.ms} ms
          </li>
        ))}
      </ul>
    </article>
  );
}
```

- [ ] **Step 4: Write the side panels and the receipt**

`web/src/board/panels.module.css`:
```css
.panel {
  display: grid;
  align-content: start;
  gap: var(--space-4);
}
.panel h2 {
  font-size: var(--step-title);
}
.panel h3 {
  font-family: var(--font-mono);
  font-size: var(--step-caption);
  font-weight: 400;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--muted);
}
.sub {
  font-size: var(--step-small);
  color: var(--muted);
}
.list {
  display: grid;
  gap: var(--space-2);
  list-style: none;
  font-size: var(--step-small);
}
.list li {
  display: grid;
  grid-template-columns: 1.5rem auto 1fr;
  gap: var(--space-2);
  align-items: baseline;
}
.rank {
  font-family: var(--font-mono);
  color: var(--muted);
}
.who {
  font-weight: 600;
}
.why {
  color: var(--muted);
}
.rule {
  font-family: var(--font-mono);
  font-size: var(--step-caption);
  padding: 0 var(--space-2);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-pill);
  color: var(--ink);
}
.list.plain li {
  grid-template-columns: auto auto 1fr;
}
.more summary {
  cursor: pointer;
  font-size: var(--step-small);
  font-weight: 600;
  padding-block: var(--space-2);
}
.timeline {
  display: grid;
  gap: var(--space-3);
  list-style: none;
  font-size: var(--step-small);
}
.timeline li {
  display: grid;
  grid-template-columns: 6.5rem 1fr;
  gap: var(--space-3);
}
.timeline time {
  color: var(--muted);
}
.ticker {
  display: grid;
  gap: var(--space-2);
  min-height: 6rem;
  padding: var(--space-4);
  border-radius: var(--radius-card);
  background: var(--sunken);
}
.ticker p {
  font-size: var(--step-lead);
}
.countdown {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--space-2);
}
.countdown time {
  font-size: var(--step-title);
}
.countdown[data-tone="bad"] {
  color: var(--alert);
}
.countdown[data-tone="good"] {
  color: var(--covered);
}
.mode {
  display: flex;
  gap: var(--space-2);
  font-size: var(--step-small);
}
.receipt {
  display: grid;
  gap: var(--space-4);
  padding: var(--space-6);
  border: 2px solid var(--covered);
  border-radius: var(--radius-card);
  background: var(--surface);
}
.receipt h2 {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--step-title);
  color: var(--covered);
}
.facts {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: var(--space-2) var(--space-5);
  font-size: var(--step-small);
}
.facts dt {
  color: var(--muted);
}
.facts dd {
  margin: 0;
  overflow-wrap: anywhere;
}
```

`web/src/board/why-panel.tsx`:
```tsx
import type { BoardState } from "@shared/board-reducer";
import type { CandidateView } from "@shared/events";
import { cx } from "../lib/format";
import { UntrustedText } from "../ui/untrusted-text";
import s from "./panels.module.css";

/** Words for every rule type (src/rules/catalog.ts) and fixed constraint (src/rules/evaluate.ts) that can exclude someone. */
export const RULE_LABEL: Record<string, string> = {
  quiet_hours: "Quiet hours", overtime_policy: "Overtime rule", credential_required: "Credential rule", caregiver_gender: "Client preference",
  language_required: "Language rule", hazard_exclusion: "Hazard rule", caregiver_unavailable: "Unavailable", approval_mode: "Approval rule",
  wave_policy: "Calling rule", family_notification: "Family rule", callout_caregiver: "Called out", inactive: "Inactive",
  no_calls_opt_in: "No calls", overlapping_shift: "Already booked", missing_skill: "Missing skill",
};

const SHOWN = 6;

function Ranked({ list, label }: { list: CandidateView[]; label: string }) {
  return (
    <ol className={s.list} aria-label={label}>
      {list.map((c) => (
        <li key={c.caregiverId}>
          <span className={s.rank}>{c.rank}</span>
          <span className={s.who}>{c.firstName}</span>
          <span className={s.why}>{c.reasons.join(" · ")}</span>
        </li>
      ))}
    </ol>
  );
}

export function WhyPanel({ board }: { board: BoardState }) {
  const ranked = [...board.candidates].sort((a, b) => a.rank - b.rank);
  const ready = board.status !== "CREATED" || ranked.length > 0 || board.excluded.length > 0;
  return (
    <section className={s.panel} aria-labelledby="why-heading">
      <h2 id="why-heading">Why these people</h2>
      {!ready ? <p className={s.sub}>Checking the rules for everyone on the roster.</p> : (
        <>
          <p className={s.sub}>
            {ranked.length} can be called · {board.excluded.length} excluded by rules · {board.needsApproval.length} needs approval
          </p>
          <Ranked list={ranked.slice(0, SHOWN)} label="Ranked candidates" />
          {ranked.length > SHOWN ? (
            <details className={s.more}>
              <summary>Show all {ranked.length}</summary>
              <Ranked list={ranked.slice(SHOWN)} label="More candidates" />
            </details>
          ) : null}
          {board.needsApproval.length > 0 ? (
            <>
              <h3>Needs approval</h3>
              <ul className={cx(s.list, s.plain)} aria-label="Needs approval">
                {board.needsApproval.map((n) => (
                  <li key={n.caregiverId}><span className={s.who}>{n.firstName}</span><span className={s.why}>{n.reasons.join(" · ")}</span></li>
                ))}
              </ul>
            </>
          ) : null}
          {board.excluded.length > 0 ? (
            <>
              <h3>Excluded by rules</h3>
              <ul className={cx(s.list, s.plain)} aria-label="Excluded by rules">
                {board.excluded.map((e) => (
                  <li key={e.caregiverId}>
                    <span className={s.who}>{e.firstName}</span>
                    <span className={s.rule}>{RULE_LABEL[e.rule] ?? "Rule"}</span>
                    <UntrustedText className={s.why} text={e.reason} max={80} />
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </>
      )}
    </section>
  );
}
```

`web/src/board/timeline.tsx`:
```tsx
import type { BoardState } from "@shared/board-reducer";
import { clockTime } from "../lib/format";
import { UntrustedText } from "../ui/untrusted-text";
import s from "./panels.module.css";

/** "What happened": the reducer's plain sentences (they quote what people said, so they render as outside text). */
export function Timeline({ board }: { board: BoardState }) {
  return (
    <section className={s.panel} aria-labelledby="timeline-heading">
      <h2 id="timeline-heading">What happened</h2>
      {board.timeline.length === 0 ? <p className={s.sub}>Nothing yet.</p> : (
        <ol className={s.timeline} aria-label="What happened">
          {board.timeline.map((t) => (
            <li key={t.eventId}>
              <time className="voice-machine" dateTime={t.at}>{clockTime(t.at, board.tz, { seconds: true })}</time>
              <UntrustedText text={t.text} max={240} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
```

`web/src/board/caller-hears.tsx`:
```tsx
import type { BoardState } from "@shared/board-reducer";
import { clockTime } from "../lib/format";
import { UntrustedText } from "../ui/untrusted-text";
import s from "./panels.module.css";

/** The "Lan hears" ticker: the latest line the caller hears (spec §3.1). Fixed height, so the column never jumps. */
export function CallerHears({ board }: { board: BoardState }) {
  const who = board.callout?.firstName ?? "The caller";
  return (
    <section className={s.ticker} aria-labelledby="hears-heading">
      <h2 id="hears-heading" className={s.sub}>{who} hears</h2>
      {board.callerHears ? (
        <>
          <p><UntrustedText text={board.callerHears.text} max={200} /></p>
          <time className="voice-machine" dateTime={board.callerHears.at}>{clockTime(board.callerHears.at, board.tz, { seconds: true })}</time>
        </>
      ) : <p>Nothing yet.</p>}
    </section>
  );
}
```

`web/src/board/escalation.tsx`:
```tsx
import { escalationCountdownMs, isTerminal, type BoardState } from "@shared/board-reducer";
import { clockTime, formatDuration, isoDuration } from "../lib/format";
import { Glyph } from "../ui/glyph";
import s from "./panels.module.css";

const MODE = { auto: "Auto-book the first yes", ask_first: "Ask the scheduler first" } as const;

/** The fixed escalation deadline (engine ruling R8) and the approval mode. */
export function Escalation({ board, now }: { board: BoardState; now: Date }) {
  const left = escalationCountdownMs(board, now);
  let body;
  if (board.escalation) {
    body = (
      <p className={s.countdown} data-tone="bad">
        <Glyph name="person" />Escalated at {clockTime(board.escalation.at, board.tz)}
      </p>
    );
  } else if (left !== null && left > 0) {
    body = (
      <p className={s.countdown}>
        <span>Escalates to the scheduler in</span>
        <time className="voice-machine" dateTime={isoDuration(left)}>{formatDuration(left)}</time>
      </p>
    );
  } else if (left !== null) {
    body = <p className={s.countdown} data-tone="bad"><Glyph name="person" />Escalating now</p>;
  } else if (board.status === "FILLED") {
    body = <p className={s.countdown} data-tone="good"><Glyph name="check" />Covered before the deadline.</p>;
  } else {
    body = <p className={s.countdown}>{isTerminal(board.status) ? "Closed." : "No deadline yet."}</p>;
  }
  return (
    <section className={s.panel} aria-label="Escalation">
      {body}
      <p className={s.mode}><span className={s.sub}>Mode</span><span>{MODE[board.mode]}</span></p>
    </section>
  );
}
```

`web/src/board/receipt-card.tsx`:
```tsx
import type { BoardState } from "@shared/board-reducer";
import type { Ref } from "react";
import { clockTime, cx, formatDuration } from "../lib/format";
import { Glyph } from "../ui/glyph";
import { UntrustedText } from "../ui/untrusted-text";
import s from "./panels.module.css";

const VIA = { auto: "Booked automatically on the first yes", approval: "Approved by the scheduler", timeout: "Booked when the approval window ran out" } as const;
const FOLLOWUP = { family: "Let", callback: "Call" } as const;

/** Appears only once shift.filled is stored: the booking row exists (spec §2.2 "done"). */
export function ReceiptCard({ board, headingRef }: { board: BoardState; headingRef?: Ref<HTMLHeadingElement> }) {
  const r = board.receipt;
  if (!r || !board.shift) return null;
  return (
    <section className={s.receipt} aria-labelledby="receipt-heading" data-receipt="">
      <h2 id="receipt-heading" tabIndex={-1} ref={headingRef}>
        <Glyph name="check" />Booked: {r.firstName} for {board.shift.clientName}
      </h2>
      <dl className={s.facts}>
        <dt>Booking id</dt>
        <dd><span className="voice-machine">{r.bookingId}</span></dd>
        <dt>Booked at</dt>
        <dd><time className="voice-machine" dateTime={r.bookedAt}>{clockTime(r.bookedAt, board.tz, { seconds: true })}</time> ({board.tz})</dd>
        <dt>Server time</dt>
        <dd className="voice-machine">{r.bookedAt}</dd>
        {r.timeToFillMs !== null ? (<><dt>Covered in</dt><dd className="voice-machine">{formatDuration(r.timeToFillMs)}</dd></>) : null}
        <dt>How</dt>
        <dd>{VIA[r.via]}</dd>
      </dl>
      {board.followups.length > 0 ? (
        <ul className={cx(s.list, s.plain)} aria-label="Next">
          {board.followups.map((f) => (
            <li key={f.kind + f.at}>
              <span className={s.who}>{f.kind === "family" ? `${FOLLOWUP.family} ${f.to} know` : `${FOLLOWUP.callback} ${f.to} back`}</span>
              <span />
              <UntrustedText className={s.why} text={f.line} max={200} />
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run --project web web/test/lane-card.test.tsx web/test/panels.test.tsx`
Expected: PASS (lane card 5, panels 8).

Run: `npm test && npm run typecheck`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add web/src/board/lane-card.tsx web/src/board/lane-card.module.css web/src/board/why-panel.tsx web/src/board/timeline.tsx web/src/board/caller-hears.tsx web/src/board/escalation.tsx web/src/board/receipt-card.tsx web/src/board/panels.module.css web/test/lane-card.test.tsx web/test/panels.test.tsx
git commit -m "feat(web): lane card, why these people, what happened, caller ticker, escalation and receipt

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 11: The Board — live from the stream, same state on reload, four layouts, the Snap

**Files:**
- Create: `web/src/board/stream.ts`, `web/src/board/use-campaign-stream.ts`, `web/src/lib/use-server-now.ts`, `web/src/board/use-snap.ts`, `web/src/board/board-view.tsx`, `web/src/board/board.module.css`, `web/src/pages/board-page.tsx`, `web/test/fake-event-source.ts`
- Modify: `web/src/app.tsx` (route `board`)
- Test: `web/test/stream.test.ts`, `web/test/board-page.test.tsx`

**Interfaces:**
- Consumes: `StreamSnapshot` (Task 4), the stream protocol (Task 5: event `snapshot` then `delta`, `retry: 2000`, resume by `Last-Event-ID`, which the browser's `EventSource` sends by itself), `reduceBoard`, `foldEvents`, `isTerminal` (engine Task 10), `DURATION` (Task 2), Tasks 8–10 components.
- Produces:
  - `web/src/board/stream.ts`: `type StreamStatus = "connecting" | "live" | "reconnecting" | "missing" | "error"`, `interface StreamView { status; board: BoardState | null; clockOffsetMs: number; canApprove: boolean; lastLive: CampaignEvent | null }`, `INITIAL_VIEW`, `type StreamMessage`, `parseStreamMessage(type, data): StreamMessage | null` (malformed data → null), `applyStreamMessage(view, msg, receivedAtMs): StreamView` (pure; a delta at or below `board.lastEventId` is ignored; the clock offset is `serverNow − receivedAt`).
  - `interface EventSourceLike`, `interface StreamDeps { EventSource: new (url: string) => EventSourceLike; fetch: typeof fetch }`, `useCampaignStream(campaignId, deps?) → StreamView & { retry(): void }`. A closed connection is checked once against `GET /api/campaigns/:id`: 404 → `missing`, anything else → `error`.
  - `useServerNow(offsetMs, tickMs = 1000): Date` — the device clock corrected to the server's (Review Focus 5).
  - `useSnap(lastLive): boolean` — true for `DURATION.snap` ms after a `shift.filled` that arrived live (never after a snapshot that is already filled).
  - `statusSentence(board): string` — what the polite live region says ("Covered. Minh booked for Mrs. Alvarez.").
  - `BoardView({ board, now, snapping, approval?, connection? })` — grid areas `hero`, `roster`, `centre` (approval slot, receipt, lanes), `why`, `side` (timeline, caller ticker, escalation); `data-snap="on"` while snapping; one `role="status"` live region. Reused by Replay (Task 13).
  - `BoardPage({ campaignId, deps? })` — skeleton while connecting, the Board when live, the Board plus "Reconnecting" while the browser retries, a designed empty state for an unknown campaign, an error box with "Try again".
  - `web/test/fake-event-source.ts`: `FakeEventSource` (`instances`, `emit(type, data)`, `fail(readyState)`), `fakeDeps(fetchStatus?)`.

Layouts (ruling W14): below 48 rem one column in reading order — hero, roster, centre (approval first, so it is in the first viewport at 390 px), why, side. 48–90 rem: hero and roster full width, centre full width with two lane columns, why and side side by side. From 90 rem (1440 px): three columns, why ~25 % | centre ~50 % | side ~25 % (spec §3.1); the Board's frame widens to 120 rem for 1920 × 1080.

- [ ] **Step 1: Write the fake event source and the failing tests**

`web/test/fake-event-source.ts`:
```ts
import type { EventSourceLike, StreamDeps } from "../src/board/use-campaign-stream";

/** Stands in for the browser's EventSource: tests decide what the server says, so nothing touches the network. */
export class FakeEventSource implements EventSourceLike {
  static instances: FakeEventSource[] = [];
  readyState = 0;
  onerror: ((e: Event) => void) | null = null;
  private listeners = new Map<string, ((e: MessageEvent) => void)[]>();

  constructor(public url: string) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, fn: (e: MessageEvent) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }

  close(): void {
    this.readyState = 2;
  }

  emit(type: string, data: unknown): void {
    this.readyState = 1;
    const e = new MessageEvent(type, { data: typeof data === "string" ? data : JSON.stringify(data) });
    for (const fn of this.listeners.get(type) ?? []) fn(e);
  }

  /** readyState 0 = the browser is retrying; 2 = it gave up (non-200 answer). */
  fail(readyState: 0 | 2): void {
    this.readyState = readyState;
    this.onerror?.(new Event("error"));
  }

  static latest(): FakeEventSource {
    return FakeEventSource.instances.at(-1)!;
  }
}

export function fakeDeps(fetchStatus = 200): StreamDeps & { fetched: string[] } {
  const fetched: string[] = [];
  return {
    fetched,
    EventSource: FakeEventSource,
    fetch: (async (url: string) => {
      fetched.push(url);
      return new Response("{}", { status: fetchStatus });
    }) as typeof fetch,
  };
}
```

`web/test/stream.test.ts`:
```ts
import { foldEvents } from "@shared/board-reducer";
import type { StreamSnapshot } from "@shared/api";
import { describe, expect, it } from "vitest";
import { applyStreamMessage, INITIAL_VIEW, parseStreamMessage } from "../src/board/stream";
import { demoRun } from "../src/runs/demo-run";

const events = demoRun.events;
const snap = (n: number, serverNow = "2026-12-10T10:02:05.000Z"): StreamSnapshot => ({ board: foldEvents(events.slice(0, n)), serverNow, canApprove: false });

describe("applyStreamMessage", () => {
  it("starts from the snapshot and measures the clock offset against the server", () => {
    const v = applyStreamMessage(INITIAL_VIEW, { kind: "snapshot", snapshot: snap(10) }, Date.parse("2026-12-10T10:02:00.000Z"));
    expect(v.status).toBe("live");
    expect(v.board).toEqual(foldEvents(events.slice(0, 10)));
    expect(v.clockOffsetMs).toBe(5_000);
    expect(v.lastLive).toBeNull();
  });

  it("applies each delta once, ignores repeats and stale ids, and ends equal to a fold of everything", () => {
    let v = applyStreamMessage(INITIAL_VIEW, { kind: "snapshot", snapshot: snap(10) }, 0);
    for (const e of events.slice(10)) {
      v = applyStreamMessage(v, { kind: "delta", event: e }, 0);
      v = applyStreamMessage(v, { kind: "delta", event: e }, 0); // the poll and the listener can both deliver it
    }
    v = applyStreamMessage(v, { kind: "delta", event: events[3]! }, 0);
    expect(v.board).toEqual(foldEvents(events));
    expect(v.lastLive?.id).toBe(events.at(-1)!.id);
  });

  it("ignores a delta that arrives before any snapshot", () => {
    expect(applyStreamMessage(INITIAL_VIEW, { kind: "delta", event: events[0]! }, 0)).toEqual(INITIAL_VIEW);
  });
});

describe("parseStreamMessage", () => {
  it("parses snapshots and deltas, and drops anything malformed", () => {
    expect(parseStreamMessage("snapshot", JSON.stringify(snap(3)))).toEqual({ kind: "snapshot", snapshot: snap(3) });
    expect(parseStreamMessage("delta", JSON.stringify(events[0]))).toEqual({ kind: "delta", event: events[0] });
    for (const [type, data] of [["delta", "{not json"], ["delta", "null"], ["delta", '{"id":"7"}'], ["snapshot", '{"board":null}'], ["other", "{}"]]) {
      expect(parseStreamMessage(type!, data!), `${type} ${data}`).toBeNull();
    }
  });
});
```

`web/test/board-page.test.tsx`:
```tsx
import type { StreamSnapshot } from "@shared/api";
import { foldEvents } from "@shared/board-reducer";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { statusSentence } from "../src/board/board-view";
import { BoardPage } from "../src/pages/board-page";
import { demoRun } from "../src/runs/demo-run";
import { FakeEventSource, fakeDeps } from "./fake-event-source";

const events = demoRun.events;
const filledAt = events.findIndex((e) => e.type === "shift.filled");
const opened = Date.parse(foldEvents(events).openedAt!);
const snapshot = (n: number, serverNowMs = opened + 38_000): StreamSnapshot => ({ board: foldEvents(events.slice(0, n)), serverNow: new Date(serverNowMs).toISOString(), canApprove: false });

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.useFakeTimers({ now: new Date("2031-01-01T00:00:00Z") }); // the device clock is years off: the Board must not care
});
afterEach(() => vi.useRealTimers());

describe("BoardPage", () => {
  it("shows a skeleton, then the Board from the snapshot, then each delta", () => {
    const { container } = render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    expect(FakeEventSource.latest().url).toBe("/api/campaigns/cmp_demo_run/stream");
    expect(screen.getByRole("status", { name: "Loading the Board" })).toBeTruthy();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(filledAt - 3)));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Mrs. Alvarez, 8:00 a.m.–12:00 p.m.");
    expect(container.querySelector("[data-status]")!.getAttribute("data-status")).not.toBe("FILLED");
    act(() => { for (const e of events.slice(filledAt - 3)) FakeEventSource.latest().emit("delta", e); });
    expect(screen.getByRole("heading", { name: "Booked: Minh for Mrs. Alvarez" })).toBeTruthy();
    expect(document.querySelector("p[data-frozen='true'] span")!.textContent).toBe("Covered in");
  });

  it("measures time with the server's clock, not the device's", () => {
    render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(12)));
    expect(document.querySelector("[data-status] time, p[data-frozen] time")!.textContent).toBe("0:38");
    act(() => vi.advanceTimersByTime(2_000));
    expect(document.querySelector("p[data-frozen] time")!.textContent).toBe("0:40");
  });

  it("draws the same Board after a reload as it drew live", () => {
    const live = render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(5, opened + 60_000)));
    act(() => { for (const e of events.slice(5)) FakeEventSource.latest().emit("delta", e); });
    act(() => vi.advanceTimersByTime(1_200)); // let the Snap finish
    const reloaded = render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(events.length, opened + 61_200)));
    expect(reloaded.container.innerHTML).toBe(live.container.innerHTML);
  });

  it("plays the Snap once for a live booking, and never for a Board that loads already covered", () => {
    const { container } = render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(filledAt)));
    const board = () => container.querySelector("[data-snap]")!;
    expect(board().getAttribute("data-snap")).toBe("off");
    act(() => FakeEventSource.latest().emit("delta", events[filledAt]));
    expect(board().getAttribute("data-snap")).toBe("on");
    expect(container.querySelector("[data-variant='won']")).not.toBeNull();
    expect(container.querySelectorAll("[data-variant='collapsed']")).toHaveLength(2);
    act(() => vi.advanceTimersByTime(1_199));
    expect(board().getAttribute("data-snap")).toBe("on");
    act(() => vi.advanceTimersByTime(1));
    expect(board().getAttribute("data-snap")).toBe("off");
    act(() => { for (const e of events.slice(filledAt + 1)) FakeEventSource.latest().emit("delta", e); });
    expect(board().getAttribute("data-snap")).toBe("off");

    const covered = render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(events.length)));
    expect(covered.container.querySelector("[data-snap]")!.getAttribute("data-snap")).toBe("off");
  });

  it("announces status changes politely", () => {
    render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(events.length)));
    const region = document.querySelector("[aria-live='polite']")!;
    expect(region.textContent).toBe("Covered. Minh booked for Mrs. Alvarez.");
    expect(statusSentence(foldEvents(events.slice(0, 1)))).toBe("Starting.");
  });

  it("keeps the Board and says so while the browser reconnects", () => {
    render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(12)));
    act(() => FakeEventSource.latest().fail(0));
    expect(screen.getByText("Reconnecting")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
    act(() => FakeEventSource.latest().emit("delta", events[12]));
    expect(screen.queryByText("Reconnecting")).toBeNull();
    expect(screen.getByText("Live")).toBeTruthy();
  });

  it("shows a designed empty state for an unknown campaign", async () => {
    const deps = fakeDeps(404);
    render(<BoardPage campaignId="cmp_nope" deps={deps} />);
    await act(async () => FakeEventSource.latest().fail(2));
    expect(deps.fetched).toEqual(["/api/campaigns/cmp_nope"]);
    expect(screen.getByRole("heading", { name: "No campaign with this id" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Watch the simulated run/ }).getAttribute("href")).toBe("/campaigns/cmp_demo_run/replay");
  });

  it("shows an error with a retry that opens a new stream", async () => {
    render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps(500)} />);
    await act(async () => FakeEventSource.latest().fail(2));
    expect(screen.getByRole("alert").textContent).toContain("stream_closed");
    const first = FakeEventSource.latest();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(first.readyState).toBe(2);
    expect(FakeEventSource.instances).toHaveLength(2);
    expect(screen.getByRole("status", { name: "Loading the Board" })).toBeTruthy();
  });

  it("ignores hostile or malformed stream data", () => {
    render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", "<script>"));
    expect(screen.getByRole("status", { name: "Loading the Board" })).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project web web/test/stream.test.ts web/test/board-page.test.tsx`
Expected: FAIL — `Cannot find module '../src/board/stream'` and `../src/board/use-campaign-stream`.

- [ ] **Step 3: Write the pure stream logic, the hooks and the Snap**

`web/src/board/stream.ts`:
```ts
import type { StreamSnapshot } from "@shared/api";
import { reduceBoard, type BoardState } from "@shared/board-reducer";
import type { CampaignEvent } from "@shared/events";

export type StreamStatus = "connecting" | "live" | "reconnecting" | "missing" | "error";

export interface StreamView {
  status: StreamStatus;
  board: BoardState | null;
  /** serverNow − device clock at the snapshot: every timer on the Board adds this (Review Focus 5). */
  clockOffsetMs: number;
  canApprove: boolean;
  /** The last event that arrived as a live delta (the Snap plays only for these). */
  lastLive: CampaignEvent | null;
}

export type StreamMessage = { kind: "snapshot"; snapshot: StreamSnapshot } | { kind: "delta"; event: CampaignEvent };

export const INITIAL_VIEW: StreamView = { status: "connecting", board: null, clockOffsetMs: 0, canApprove: false, lastLive: null };

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** The stream is outside input: anything that is not the documented shape is dropped. */
export function parseStreamMessage(type: string, data: string): StreamMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return null;
  }
  if (!isObject(value)) return null;
  if (type === "snapshot" && isObject(value.board) && typeof value.serverNow === "string" && typeof value.canApprove === "boolean") {
    return { kind: "snapshot", snapshot: value as unknown as StreamSnapshot };
  }
  if (type === "delta" && Number.isInteger(value.id) && typeof value.type === "string" && typeof value.at === "string") {
    return { kind: "delta", event: value as unknown as CampaignEvent };
  }
  return null;
}

export function applyStreamMessage(v: StreamView, msg: StreamMessage, receivedAtMs: number): StreamView {
  if (msg.kind === "snapshot") {
    return {
      status: "live",
      board: msg.snapshot.board,
      clockOffsetMs: Date.parse(msg.snapshot.serverNow) - receivedAtMs,
      canApprove: msg.snapshot.canApprove,
      lastLive: null,
    };
  }
  if (!v.board) return v;
  if (msg.event.id <= v.board.lastEventId) return v.status === "live" ? v : { ...v, status: "live" };
  return { ...v, status: "live", board: reduceBoard(v.board, msg.event), lastLive: msg.event };
}
```

`web/src/board/use-campaign-stream.ts`:
```ts
import { useEffect, useState } from "react";
import { applyStreamMessage, INITIAL_VIEW, parseStreamMessage, type StreamView } from "./stream";

export interface EventSourceLike {
  readyState: number;
  onerror: ((e: Event) => void) | null;
  addEventListener(type: string, fn: (e: MessageEvent) => void): void;
  close(): void;
}

export interface StreamDeps {
  EventSource: new (url: string) => EventSourceLike;
  fetch: typeof fetch;
}

const CLOSED = 2;
const browserDeps = (): StreamDeps => ({ EventSource: globalThis.EventSource, fetch: (...a) => globalThis.fetch(...a) });

/**
 * One EventSource per Board. The browser reconnects by itself and sends Last-Event-ID, so the server replies
 * with only the missing deltas (Task 5); a fresh snapshot replaces the board when the server cannot resume.
 */
export function useCampaignStream(campaignId: string, deps?: StreamDeps): StreamView & { retry: () => void } {
  const [view, setView] = useState<StreamView>(INITIAL_VIEW);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const d = deps ?? browserDeps();
    const id = encodeURIComponent(campaignId);
    const source = new d.EventSource(`/api/campaigns/${id}/stream`);
    let gone = false;
    for (const type of ["snapshot", "delta"]) {
      source.addEventListener(type, (e) => {
        const msg = parseStreamMessage(type, String(e.data));
        if (msg) setView((v) => applyStreamMessage(v, msg, Date.now()));
      });
    }
    source.onerror = () => {
      if (source.readyState !== CLOSED) {
        setView((v) => ({ ...v, status: v.board ? "reconnecting" : "connecting" }));
        return;
      }
      // The browser gave up (the server answered something other than a stream): ask once whether the campaign exists.
      d.fetch(`/api/campaigns/${id}`).then(
        (r) => { if (!gone) setView((v) => ({ ...v, status: r.status === 404 ? "missing" : "error" })); },
        () => { if (!gone) setView((v) => ({ ...v, status: "error" })); },
      );
    };
    return () => {
      gone = true;
      source.close();
    };
    // deps is a test seam: it never changes during a page's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId, attempt]);

  return {
    ...view,
    retry: () => {
      setView(INITIAL_VIEW);
      setAttempt((a) => a + 1);
    },
  };
}
```

`web/src/lib/use-server-now.ts`:
```ts
import { useEffect, useState } from "react";

/** The device clock corrected by the server's offset, ticking once a second (timers show whole seconds). */
export function useServerNow(offsetMs: number, tickMs = 1000): Date {
  const [now, setNow] = useState(() => new Date(Date.now() + offsetMs));
  useEffect(() => {
    setNow(new Date(Date.now() + offsetMs));
    const t = setInterval(() => setNow(new Date(Date.now() + offsetMs)), tickMs);
    return () => clearInterval(t);
  }, [offsetMs, tickMs]);
  return now;
}
```

`web/src/board/use-snap.ts`:
```ts
import type { CampaignEvent } from "@shared/events";
import { useEffect, useState } from "react";
import { DURATION } from "../motion";

/** The Snap (spec §3.1) plays once, for a booking that arrives while someone is watching. */
export function useSnap(lastLive: CampaignEvent | null): boolean {
  const [snapping, setSnapping] = useState(false);
  const fillId = lastLive?.type === "shift.filled" ? lastLive.id : null;
  useEffect(() => {
    if (fillId === null) return;
    setSnapping(true);
    const t = setTimeout(() => setSnapping(false), DURATION.snap);
    return () => clearTimeout(t);
  }, [fillId]);
  return snapping;
}
```

- [ ] **Step 4: Write the Board view and page**

`web/src/board/board.module.css`:
```css
.board {
  max-width: 120rem;
  margin-inline: auto;
  padding: var(--space-6) var(--space-4) var(--space-10);
  display: grid;
  gap: var(--space-6);
  grid-template-columns: minmax(0, 1fr);
  grid-template-areas: "hero" "roster" "centre" "why" "side";
}
.hero {
  grid-area: hero;
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--space-4) var(--space-8);
}
.hero h1 {
  font-size: var(--step-h2);
}
.meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  margin-top: var(--space-2);
  color: var(--muted);
}
.connection {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  font-family: var(--font-mono);
  font-size: var(--step-caption);
  color: var(--muted);
}
.connection[data-state="reconnecting"] {
  color: var(--dawn-ink);
}
.roster {
  grid-area: roster;
  padding-bottom: var(--space-5);
}
.centre {
  grid-area: centre;
  display: grid;
  align-content: start;
  gap: var(--space-5);
}
.lanes {
  display: grid;
  gap: var(--space-4);
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
}
.why {
  grid-area: why;
}
.side {
  grid-area: side;
  display: grid;
  align-content: start;
  gap: var(--space-6);
}
@media (min-width: 48rem) {
  .board {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    grid-template-areas: "hero hero" "roster roster" "centre centre" "why side";
    padding-inline: var(--space-6);
  }
  .lanes {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (min-width: 90rem) {
  .board {
    grid-template-columns: minmax(16rem, 1fr) minmax(0, 2fr) minmax(16rem, 1fr);
    grid-template-areas: "hero hero hero" "roster roster roster" "why centre side";
    column-gap: var(--space-8);
  }
  .lanes {
    grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr));
  }
}
@media (prefers-reduced-motion: no-preference) {
  .board[data-snap="on"] [data-variant="won"] {
    animation: snap-win var(--dur-snap) var(--ease-out-expo) both;
  }
  .board[data-snap="on"] [data-variant="collapsed"] {
    animation: snap-dim var(--dur-slow) var(--ease-out-expo) both;
  }
  .board[data-snap="on"] [data-roster-state="covered"] {
    transform-origin: left center;
    animation: snap-fill var(--dur-story) var(--ease-out-expo) both;
  }
  .board[data-snap="on"] [data-receipt] {
    animation: snap-rise var(--dur-story) var(--ease-out-expo) 480ms both;
  }
}
@media (prefers-reduced-motion: reduce) {
  .board[data-snap="on"] [data-variant],
  .board[data-snap="on"] [data-roster-state="covered"],
  .board[data-snap="on"] [data-receipt] {
    animation: crossfade var(--dur-reduced) linear both;
  }
}
@keyframes snap-win {
  0% {
    transform: scale(0.98);
    opacity: 0.85;
  }
  35% {
    transform: scale(1.015);
    opacity: 1;
  }
  100% {
    transform: scale(1);
  }
}
@keyframes snap-dim {
  from {
    opacity: 1;
    transform: translateY(-4px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
@keyframes snap-fill {
  from {
    transform: scaleX(0.9);
    opacity: 0.6;
  }
  to {
    transform: none;
    opacity: 1;
  }
}
@keyframes snap-rise {
  from {
    transform: translateY(8px);
    opacity: 0;
  }
  to {
    transform: none;
    opacity: 1;
  }
}
@keyframes crossfade {
  from {
    opacity: 0.4;
  }
  to {
    opacity: 1;
  }
}
```

`web/src/board/board-view.tsx`:
```tsx
import type { BoardState } from "@shared/board-reducer";
import type { ReactNode } from "react";
import { clockTime } from "../lib/format";
import { MonoTimer } from "../ui/mono-timer";
import { CAMPAIGN_STATUS, REASON_WORD } from "../ui/state-words";
import { StatusChip } from "../ui/status-chip";
import s from "./board.module.css";
import { CallerHears } from "./caller-hears";
import { Escalation } from "./escalation";
import { LaneCard } from "./lane-card";
import { ReceiptCard } from "./receipt-card";
import { RosterStrip } from "./roster-strip";
import { Timeline } from "./timeline";
import { WhyPanel } from "./why-panel";

/** One sentence per status for the polite live region: it changes only when the status does, so it never chatters. */
export function statusSentence(b: BoardState): string {
  const word = CAMPAIGN_STATUS[b.status].word;
  if (b.status === "FILLED" && b.receipt && b.shift) return `${word}. ${b.receipt.firstName} booked for ${b.shift.clientName}.`;
  if (b.status === "PENDING_APPROVAL" && b.pending) return `${word}. ${b.pending.firstName} said yes.`;
  return `${word}.`;
}

export function BoardView({ board, now, snapping, approval, connection }: {
  board: BoardState; now: Date; snapping: boolean; approval?: ReactNode; connection?: ReactNode;
}) {
  const filled = board.status === "FILLED" && board.receipt;
  const lanes = [...board.lanes].sort((a, b) => a.wave - b.wave || a.rank - b.rank);
  return (
    <div className={s.board} data-snap={snapping ? "on" : "off"}>
      <p className="sr-only" role="status" aria-live="polite">{statusSentence(board)}</p>
      <section className={s.hero} aria-label="Shift">
        <div>
          <h1>{board.shift ? `${board.shift.clientName}, ${clockTime(board.shift.startAt, board.tz)}–${clockTime(board.shift.endAt, board.tz)}` : "Shift"}</h1>
          <p className={s.meta}>
            <StatusChip status={board.status} />
            {board.callout ? <span>{board.callout.firstName} · {REASON_WORD[board.callout.reason]}</span> : null}
            {connection}
          </p>
        </div>
        <MonoTimer board={board} now={now} />
      </section>
      <div className={s.roster}><RosterStrip board={board} /></div>
      <div className={s.centre}>
        {approval}
        <ReceiptCard board={board} />
        <section aria-label="Calls">
          <div className={s.lanes}>
            {lanes.map((l) => (
              <LaneCard key={l.attemptId} lane={l} now={now} variant={!filled ? "full" : l.attemptId === board.receipt!.attemptId ? "won" : "collapsed"} />
            ))}
          </div>
        </section>
      </div>
      <div className={s.why}><WhyPanel board={board} /></div>
      <div className={s.side}>
        <Timeline board={board} />
        <CallerHears board={board} />
        <Escalation board={board} now={now} />
      </div>
    </div>
  );
}
```

`web/src/pages/board-page.tsx`:
```tsx
import { DEMO_RUN_ID } from "@shared/recorded-run";
import { paths } from "@shared/routes";
import { BoardView } from "../board/board-view";
import s from "../board/board.module.css";
import { useCampaignStream, type StreamDeps } from "../board/use-campaign-stream";
import { useSnap } from "../board/use-snap";
import { useServerNow } from "../lib/use-server-now";
import { Glyph } from "../ui/glyph";
import { PageFrame } from "../ui/page-frame";
import { PillLink } from "../ui/pill";
import { EmptyState, ErrorBox, Skeleton } from "../ui/states";

export function BoardPage({ campaignId, deps }: { campaignId: string; deps?: StreamDeps }) {
  const stream = useCampaignStream(campaignId, deps);
  const now = useServerNow(stream.clockOffsetMs);
  const snapping = useSnap(stream.lastLive);

  let body;
  if (stream.status === "missing") {
    body = (
      <div className="page-narrow">
        <EmptyState level={1} title="No campaign with this id" action={<PillLink href={paths.replay(DEMO_RUN_ID)}>Watch the simulated run</PillLink>}>
          The link may be old, or the campaign was in a sandbox that has expired.
        </EmptyState>
      </div>
    );
  } else if (stream.status === "error") {
    body = (
      <div className="page-narrow">
        <ErrorBox title="The Board lost its connection" hint="The server closed the stream. Check that it is running, then try again." code="stream_closed" onRetry={stream.retry} />
      </div>
    );
  } else if (!stream.board) {
    body = <div className="page-narrow"><Skeleton label="Loading the Board" lines={6} /></div>;
  } else {
    const connection = (
      <span className={s.connection} data-state={stream.status}>
        <Glyph name={stream.status === "live" ? "dot" : "clock"} size={12} />
        {stream.status === "live" ? "Live" : "Reconnecting"}
      </span>
    );
    body = <BoardView board={stream.board} now={now} snapping={snapping} connection={connection} />;
  }
  return <PageFrame>{body}</PageFrame>;
}
```

Modify `web/src/app.tsx` — find:
```tsx
import { NotFoundPage } from "./pages/not-found";
```
replace with:
```tsx
import { BoardPage } from "./pages/board-page";
import { NotFoundPage } from "./pages/not-found";
```

Modify `web/src/app.tsx` — find:
```tsx
    default:
      return <NotFoundPage />;
```
replace with:
```tsx
    case "board":
      return <BoardPage campaignId={route.campaignId} />;
    default:
      return <NotFoundPage />;
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run --project web web/test/stream.test.ts web/test/board-page.test.tsx`
Expected: PASS (stream 4, board page 9).

Run: `npm test && npm run typecheck && npm run web:build`
Expected: all pass. (No database writes a SIM campaign for the dev server yet — `npm run sim:campaign` runs in memory — so the first look at the live Board in a browser is Task 17's e2e server and its screenshot matrix at 1920, 1440, 768 and 390. Replay, Task 13, shows the same view earlier from the recorded run.)

- [ ] **Step 6: Commit**

```bash
git add web/src/board/stream.ts web/src/board/use-campaign-stream.ts web/src/lib/use-server-now.ts web/src/board/use-snap.ts web/src/board/board-view.tsx web/src/board/board.module.css web/src/pages/board-page.tsx web/src/app.tsx web/test/fake-event-source.ts web/test/stream.test.ts web/test/board-page.test.tsx
git commit -m "feat(web): live Board from the campaign stream with server clock, reload parity and the Snap

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 12: Hold to confirm — the signature interaction, wired to `POST /api/campaigns/:id/approve`

**Files:**
- Create: `src/web/approve.ts`, `web/src/approval/use-hold.ts`, `web/src/approval/use-approval.ts`, `web/src/approval/approval-card.tsx`, `web/src/approval/approval.module.css`
- Modify: `src/shared/api.ts` (`ApproveResponse.bookedAt`), `src/server.ts` (dep `approve`, route, `canApprove`), `web/src/pages/board-page.tsx` (approval slot)
- Test: `test/web/approve.test.ts`, `web/test/approval.test.tsx`

**Interfaces:**
- Consumes: `CampaignCoordinator.approve({ campaignId }): Promise<ApproveOutcome>` and `ApproveOutcome` (engine Tasks 13–14, `src/domain/booking.ts`), the engine test harness `test/coordination/harness.ts` (`harness`, `answer`), `isCampaignId`, `notFound`, `ApproveResult`, `ApproveResponse` (Task 4), `rig` (Task 4), `DURATION.hold` (Task 2), `BoardView`'s `approval` slot (Task 11).
- Produces:
  - `src/web/approve.ts`: `type Approver = (campaignId: string) => Promise<ApproveResult>`, `toApproveResult(o: ApproveOutcome): ApproveResult` (drops `alreadyBooked`, `holdUntil` and other internals), `isSameOrigin(req): boolean`, `registerApproveRoute(app, { events, approve? })` → `POST /api/campaigns/:id/approve`: 403 `forbidden` for another site (ruling W6), 404 for an unknown or malformed id, 501 `approval_unavailable` without an approver, else 200 `ApproveResponse` with `bookedAt` read from the stored `shift.filled` event.
  - `WebDeps.approve?: Approver`; the stream's `canApprove` is true exactly when it is set. **Wiring (Plan 2b, and Task 17's e2e server now):** `approve: async (id) => toApproveResult(await coordinator.approve({ campaignId: id }))`, with the coordinator built on the same `EventStore` passed as `events`. `src/main.ts` passes no approver in 2a, so the deployed Board shows the hold control disabled with its reason.
  - `useHold({ onConfirm, holdMs?, disabled? }) → { holding, releasedEarly, props }` — spec §2.2: Enter confirms at once, Space holds, a click with `detail === 0` (assistive technology, keyboard-synthesized) confirms, a plain mouse click does nothing, a pointer held for 600 ms confirms; releasing early cancels and counts `releasedEarly`.
  - `useApproval(campaignId, fetchImpl?) → { phase: "idle" | "booking" | "notifying" | "done" | "failed"; response; message; final; confirm() }` — one request at a time; nothing after a `won` or a final refusal (Review Focus 3); network failures and 5xx can be tried again.
  - `ApprovalCard({ board, campaignId, canApprove, fetchImpl? })` — "Minh said yes", what happens on timeout, the "Hold to confirm Minh" button with phase `holding → booking → notifying → done`, "done" showing the booking id and time, refusals in words; nothing when nobody is held and nothing was pressed.

- [ ] **Step 1: Write the failing server test**

`test/web/approve.test.ts`:
```ts
import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../../src/config.js";
import { Repo } from "../../src/domain/repo.js";
import { FakeLlm } from "../../src/llm/fake.js";
import { createLogger } from "../../src/observability/log.js";
import type { Rule } from "../../src/rules/catalog.js";
import { buildServer } from "../../src/server.js";
import type { ApproveResponse, ApproveResult } from "../../src/shared/api.js";
import { toApproveResult } from "../../src/web/approve.js";
import { answer, harness } from "../coordination/harness.js";
import { demoStory } from "../shared/story.js";
import { addStory, rig } from "./rig.js";

const post = (url: string, headers: Record<string, string> = {}) => ({ method: "POST" as const, url, payload: {}, headers });

describe("toApproveResult", () => {
  it("passes on what the scheduler needs and drops the engine's internals", () => {
    expect(toApproveResult({ kind: "won", bookingId: "bk_1", alreadyBooked: true })).toEqual({ kind: "won", bookingId: "bk_1" });
    expect(toApproveResult({ kind: "pending_approval", holdUntil: "x", onTimeout: "book", alreadyHeld: false, reasons: [] })).toEqual({ kind: "pending_approval" });
    expect(toApproveResult({ kind: "lost", winnerFirstName: "Grace" })).toEqual({ kind: "lost", winnerFirstName: "Grace" });
    expect(toApproveResult({ kind: "ineligible", reasons: ["would reach 42 h"] })).toEqual({ kind: "ineligible", reasons: ["would reach 42 h"] });
    expect(toApproveResult({ kind: "closed", status: "CANCELLED" })).toEqual({ kind: "closed", status: "CANCELLED" });
    expect(toApproveResult({ kind: "no_hold" })).toEqual({ kind: "no_hold" });
  });
});

describe("POST /api/campaigns/:id/approve", () => {
  async function withApprover(result: ApproveResult = { kind: "won", bookingId: "bk_1" }) {
    const approve = vi.fn(async () => result);
    const r = await rig({ approve });
    addStory(r.events, demoStory().events);
    return { ...r, approve };
  }

  it("answers 501 while no coordinator is wired, and 404 for unknown or malformed ids", async () => {
    const r = await rig();
    addStory(r.events, demoStory().events);
    const res = await r.app.inject(post("/api/campaigns/cmp_1/approve"));
    expect([res.statusCode, res.json()]).toEqual([501, { error: "approval_unavailable", message: "This server does not run a campaign coordinator yet." }]);
    for (const id of ["nope", "..%2Fx", "x".repeat(81)]) expect((await r.app.inject(post(`/api/campaigns/${id}/approve`))).statusCode, id).toBe(404);
  });

  it("refuses approvals from another site before touching the campaign", async () => {
    const { app, approve } = await withApprover();
    const foreign: Record<string, string>[] = [{ origin: "https://evil.example" }, { "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-site" }, { origin: "null" }];
    for (const headers of foreign) {
      const res = await app.inject(post("/api/campaigns/cmp_1/approve", headers));
      expect(res.statusCode, JSON.stringify(headers)).toBe(403);
      expect(res.json()).toEqual({ error: "forbidden", message: "Approvals must come from this site." });
    }
    expect(approve).not.toHaveBeenCalled();
  });

  it("returns the approver's result for a same-origin request, with the booking time from the event log", async () => {
    const { app, approve } = await withApprover();
    const res = await app.inject(post("/api/campaigns/cmp_1/approve", { origin: "http://localhost:80", "sec-fetch-site": "same-origin" }));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ result: { kind: "won", bookingId: "bk_1" }, notifying: false, bookedAt: "2026-12-10T10:02:17.000Z" } satisfies ApproveResponse);
    expect(approve).toHaveBeenCalledWith("cmp_1");
  });

  it("books once when the scheduler approves twice at the same moment (real coordinator)", async () => {
    const askFirst: Rule = { id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 10, onTimeout: "keep_waiting" } };
    const h = harness({ scripts: { cg_minh: answer(), cg_rosa: answer() }, rules: [askFirst] });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(4_000);
    expect(await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") })).toMatchObject({ kind: "pending_approval" });
    const app = await buildServer({
      config: loadConfig({}), repo: new Repo(h.db), llm: new FakeLlm([]), log: createLogger("silent"), webRoot: null,
      events: h.events, now: () => h.clock.now(), approve: async (campaignId) => toApproveResult(await h.coord.approve({ campaignId })),
    });
    const [a, b] = await Promise.all([app.inject(post(`/api/campaigns/${id}/approve`)), app.inject(post(`/api/campaigns/${id}/approve`))]);
    const kinds = [a.json(), b.json()].map((r: ApproveResponse) => r.result.kind);
    expect(kinds).toContain("won");
    expect(kinds.every((k) => k === "won" || k === "no_hold" || k === "closed")).toBe(true);
    expect(h.events.forCampaign(id).filter((e) => e.type === "shift.filled")).toHaveLength(1);
    expect(h.status(id)).toBe("FILLED");
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run --project server test/web/approve.test.ts`
Expected: FAIL — `Cannot find module '../../src/web/approve.js'`.

- [ ] **Step 3: Write the route and wire it**

Modify `src/shared/api.ts` — find:
```ts
export interface ApproveResponse {
  result: ApproveResult;
  /** True only when the server started a confirmation call to the replacement (ruling W17); false in 2a. */
  notifying: boolean;
}
```
replace with:
```ts
export interface ApproveResponse {
  result: ApproveResult;
  /** True only when the server started a confirmation call to the replacement (ruling W17); false in 2a. */
  notifying: boolean;
  /** When the booking row was written (the stored shift.filled event), for "done" to show; null unless won. */
  bookedAt: string | null;
}
```

`src/web/approve.ts`:
```ts
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { EventStore } from "../coordination/events.js";
import type { ApproveOutcome } from "../domain/booking.js";
import type { ApiError, ApproveResponse, ApproveResult } from "../shared/api.js";
import { isCampaignId, notFound } from "./campaigns.js";

/** Plan 2b (and the e2e server) pass `async (id) => toApproveResult(await coordinator.approve({ campaignId: id }))`. */
export type Approver = (campaignId: string) => Promise<ApproveResult>;

export function toApproveResult(o: ApproveOutcome): ApproveResult {
  switch (o.kind) {
    case "won": return { kind: "won", bookingId: o.bookingId };
    case "pending_approval": return { kind: "pending_approval" };
    case "lost": return { kind: "lost", winnerFirstName: o.winnerFirstName };
    case "ineligible": return { kind: "ineligible", reasons: o.reasons };
    case "closed": return { kind: "closed", status: o.status };
    case "no_hold": return { kind: "no_hold" };
  }
}

/**
 * Ruling W6: 2a has no accounts, so the only guard is that a browser approval comes from this site. Browsers send
 * Sec-Fetch-Site and Origin on every cross-site POST; requests without them (curl, tests) are not browsers.
 */
export function isSameOrigin(req: FastifyRequest): boolean {
  const site = req.headers["sec-fetch-site"];
  if (site !== undefined && site !== "same-origin") return false;
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  try {
    const o = new URL(origin);
    return o.host === new URL(`${o.protocol}//${req.headers.host ?? ""}`).host;
  } catch {
    return false;
  }
}

const FORBIDDEN: ApiError = { error: "forbidden", message: "Approvals must come from this site." };
const UNAVAILABLE: ApiError = { error: "approval_unavailable", message: "This server does not run a campaign coordinator yet." };

export function registerApproveRoute(app: FastifyInstance, deps: { events: EventStore; approve?: Approver }): void {
  app.post("/api/campaigns/:id/approve", async (req, reply) => {
    if (!isSameOrigin(req)) return reply.code(403).send(FORBIDDEN);
    const { id } = req.params as { id?: string };
    if (!isCampaignId(id) || deps.events.forCampaign(id).length === 0) return reply.code(404).send(notFound());
    if (!deps.approve) return reply.code(501).send(UNAVAILABLE);
    // The engine is the guard against double approval (compare-and-set on the shift row); this route only relays.
    const result = await deps.approve(id);
    const filled = result.kind === "won" ? deps.events.forCampaign(id).find((e) => e.type === "shift.filled") : undefined;
    return { result, notifying: false, bookedAt: filled?.at ?? null } satisfies ApproveResponse;
  });
}
```

Modify `src/server.ts` — find:
```ts
import { registerCampaignRoutes } from "./web/campaigns.js";
```
replace with:
```ts
import { registerApproveRoute, type Approver } from "./web/approve.js";
import { registerCampaignRoutes } from "./web/campaigns.js";
```

Modify `src/server.ts` — find:
```ts
  /** The built web app (default dist/web under the working directory); null serves no web files. */
  webRoot?: string | null;
}
```
replace with:
```ts
  /** The built web app (default dist/web under the working directory); null serves no web files. */
  webRoot?: string | null;
  /** Books the held caregiver; absent until a campaign coordinator runs in this process (Plan 2b). */
  approve?: Approver;
}
```

Modify `src/server.ts` — find:
```ts
    registerCampaignStream(app, { events: deps.events, now: deps.now, canApprove: () => false, ...deps.streamTiming });
```
replace with:
```ts
    registerCampaignStream(app, { events: deps.events, now: deps.now, canApprove: () => deps.approve !== undefined, ...deps.streamTiming });
    registerApproveRoute(app, { events: deps.events, approve: deps.approve });
```

- [ ] **Step 4: Run the server test to verify it passes**

Run: `npx vitest run --project server test/web/approve.test.ts test/web/sse.test.ts`
Expected: PASS (approve 5; the stream tests still see `canApprove: false` because `rig` passes no approver).

- [ ] **Step 5: Write the failing web test**

`web/test/approval.test.tsx`:
```tsx
import type { ApproveResponse } from "@shared/api";
import { foldEvents, type BoardState } from "@shared/board-reducer";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApprovalCard } from "../src/approval/approval-card";
import { BoardView } from "../src/board/board-view";
import { demoRun } from "../src/runs/demo-run";

const events = demoRun.events;
const open = foldEvents(events.slice(0, events.findIndex((e) => e.type === "shift.filled")));
const held: BoardState = {
  ...open, status: "PENDING_APPROVAL", mode: "ask_first",
  pending: { attemptId: open.lanes[0]!.attemptId, caregiverId: "cg_minh", firstName: "Minh", holdUntil: "2026-12-10T10:12:18.000Z", onTimeout: "keep_waiting" },
};
const WON: ApproveResponse = { result: { kind: "won", bookingId: "bk_1" }, notifying: false, bookedAt: "2026-12-10T10:03:41.000Z" };

function respond(status: number, body: unknown) {
  return vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));
}
function setup(fetchImpl = respond(200, WON), o: { canApprove?: boolean; board?: BoardState } = {}) {
  render(<ApprovalCard board={o.board ?? held} campaignId="cmp_1" canApprove={o.canApprove ?? true} fetchImpl={fetchImpl as unknown as typeof fetch} />);
  return { fetchImpl, button: screen.getByRole("button", { name: /Hold to confirm Minh/ }) };
}
const flush = () => act(async () => {});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("ApprovalCard", () => {
  it("says who said yes and what happens if nobody approves", () => {
    setup();
    expect(screen.getByRole("heading", { name: "Minh said yes" })).toBeTruthy();
    expect(screen.getByText(/If nobody approves by 5:12\sa\.m\., Covered keeps waiting\./)).toBeTruthy(); // the matcher folds the no-break space
    expect(screen.getByText("Press and hold, or press Enter.")).toBeTruthy();
  });

  it("does nothing on a plain mouse click", async () => {
    const { fetchImpl, button } = setup();
    fireEvent.click(button, { detail: 1 });
    await flush();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("confirms at once on Enter and on an assistive-technology click, posting to the approve route once", async () => {
    const { fetchImpl, button } = setup();
    fireEvent.keyDown(button, { key: "Enter" });
    fireEvent.keyDown(button, { key: "Enter" }); // a second press while booking
    fireEvent.click(button, { detail: 0 });
    await flush();
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(fetchImpl.mock.calls[0]![0]).toBe("/api/campaigns/cmp_1/approve");
    expect(fetchImpl.mock.calls[0]![1]).toMatchObject({ method: "POST", body: "{}" });
  });

  it("confirms an assistive-technology click on its own", async () => {
    const { fetchImpl, button } = setup();
    fireEvent.click(button, { detail: 0 });
    await flush();
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("needs Space or a pointer held for the full 600 ms; letting go early cancels and says so", async () => {
    const { fetchImpl, button } = setup();
    fireEvent.keyDown(button, { key: " " });
    expect(button.closest("[data-phase]")!.getAttribute("data-phase")).toBe("holding");
    act(() => vi.advanceTimersByTime(599));
    fireEvent.keyUp(button, { key: " " });
    expect(screen.getByText("Hold a little longer to confirm.")).toBeTruthy();
    fireEvent.pointerDown(button, { button: 0 });
    act(() => vi.advanceTimersByTime(300));
    fireEvent.pointerLeave(button);
    act(() => vi.advanceTimersByTime(1000));
    await flush();
    expect(fetchImpl).not.toHaveBeenCalled();
    fireEvent.pointerDown(button, { button: 0 });
    act(() => vi.advanceTimersByTime(600));
    await flush();
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("moves through booking to done, which shows the booking id and time", async () => {
    let release!: (r: Response) => void;
    const fetchImpl = vi.fn(() => new Promise<Response>((r) => { release = r; }));
    const { button } = setup(fetchImpl as never);
    fireEvent.keyDown(button, { key: "Enter" });
    expect(screen.getByText("Booking Minh…")).toBeTruthy();
    await act(async () => release(new Response(JSON.stringify(WON), { status: 200 })));
    const card = document.querySelector("[data-phase]")!;
    expect(card.getAttribute("data-phase")).toBe("done");
    expect(card.textContent).toContain("Booked Minh");
    expect(card.textContent).toContain("bk_1");
    expect(screen.getByRole("status").textContent).toMatch(/^Booked Minh, booking bk_1 at 5:03:41\sa\.m\.$/);
    expect(card.textContent).toContain("5:03:41 a.m.");
    fireEvent.keyDown(button, { key: "Enter" }); // the same button, now labelled "Booked Minh"
    await flush();
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("explains a refusal in words and does not offer the hold again", async () => {
    const { fetchImpl, button } = setup(respond(200, { result: { kind: "lost", winnerFirstName: "Grace" }, notifying: false, bookedAt: null }));
    fireEvent.keyDown(button, { key: "Enter" });
    await flush();
    expect(screen.getByText("Not booked: Grace took the shift first.")).toBeTruthy();
    expect(button.getAttribute("aria-disabled")).toBe("true");
    fireEvent.keyDown(button, { key: "Enter" });
    await flush();
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("lets the scheduler try again after a network failure, and says nothing was confirmed", async () => {
    const fetchImpl = vi.fn().mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce(new Response(JSON.stringify(WON)));
    const { button } = setup(fetchImpl as never);
    fireEvent.keyDown(button, { key: "Enter" });
    await flush();
    expect(screen.getByText("Couldn't reach the server, so the booking isn't confirmed. Check the Board, then try again.")).toBeTruthy();
    fireEvent.keyDown(button, { key: "Enter" });
    await flush();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(document.querySelector("[data-phase]")!.getAttribute("data-phase")).toBe("done");
  });

  it("says why the hold is off when this server cannot approve", async () => {
    const fetchImpl = respond(200, WON);
    render(<ApprovalCard board={held} campaignId="cmp_1" canApprove={false} fetchImpl={fetchImpl as unknown as typeof fetch} />);
    const off = screen.getByRole("button", { name: /Hold to confirm Minh/ });
    expect(off.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText("This server can't book from the Board yet: approvals need the campaign coordinator, which arrives with live calls.")).toBeTruthy();
    fireEvent.keyDown(off, { key: "Enter" });
    await flush();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("renders nothing when nobody is held", () => {
    const { container } = render(<ApprovalCard board={open} campaignId="cmp_1" canApprove fetchImpl={respond(200, WON) as never} />);
    expect(container.textContent).toBe("");
  });

  it("sits first in the Board's centre column, before the receipt and the lanes", () => {
    const { container } = render(<BoardView board={held} now={new Date(held.asOf!)} snapping={false} approval={<div data-testid="approval" />} />);
    const order = [...container.querySelectorAll("[data-testid='approval'], [data-lane-state], #why-heading")].map((e) => e.getAttribute("data-testid") ?? e.tagName);
    expect(order[0]).toBe("approval");
  });
});
```

- [ ] **Step 6: Run it to verify it fails**

Run: `npx vitest run --project web web/test/approval.test.tsx`
Expected: FAIL — `Cannot find module '../src/approval/approval-card'`.

- [ ] **Step 7: Write the hold, the approval state and the card**

`web/src/approval/use-hold.ts`:
```ts
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { DURATION } from "../motion";

/**
 * Spec §2.2: Enter confirms immediately, Space holds, assistive-technology clicks (detail 0) confirm,
 * a plain mouse click does nothing, and a pointer must stay down for the whole hold. The timer decides, not the animation.
 */
export function useHold({ onConfirm, holdMs = DURATION.hold, disabled = false }: { onConfirm: () => void; holdMs?: number; disabled?: boolean }) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const confirm = useRef(onConfirm);
  confirm.current = onConfirm;
  const [holding, setHolding] = useState(false);
  const [releasedEarly, setReleasedEarly] = useState(0);

  const start = () => {
    if (disabled || timer.current) return;
    setHolding(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setHolding(false);
      confirm.current();
    }, holdMs);
  };
  const stop = (early: boolean) => {
    if (!timer.current) return;
    clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
    if (early) setReleasedEarly((n) => n + 1);
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  useEffect(() => { if (disabled) stop(false); }, [disabled]);

  const props = {
    onKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
      if (e.key === "Enter") {
        e.preventDefault(); // no synthetic click afterwards
        if (!disabled && !e.repeat) confirm.current();
      } else if (e.key === " ") {
        e.preventDefault();
        if (!e.repeat) start();
      }
    },
    onKeyUp(e: KeyboardEvent<HTMLButtonElement>) {
      if (e.key === " ") {
        e.preventDefault(); // Space would click on keyup
        stop(true);
      }
    },
    onPointerDown(e: PointerEvent<HTMLButtonElement>) {
      if (e.button === 0) start();
    },
    onPointerUp: () => stop(true),
    onPointerLeave: () => stop(true),
    onPointerCancel: () => stop(false),
    onBlur: () => stop(false),
    onClick(e: MouseEvent<HTMLButtonElement>) {
      if (e.detail === 0 && !disabled) confirm.current();
    },
    onContextMenu(e: MouseEvent<HTMLButtonElement>) {
      e.preventDefault(); // a long press on touch screens is a hold, not a menu
    },
  };
  return { holding, releasedEarly, props };
}
```

`web/src/approval/use-approval.ts`:
```ts
import type { ApproveResponse, ApproveResult } from "@shared/api";
import { useCallback, useRef, useState } from "react";
import { CAMPAIGN_STATUS } from "../ui/state-words";

export type ApprovalPhase = "idle" | "booking" | "notifying" | "done" | "failed";

interface State { phase: ApprovalPhase; response: ApproveResponse | null; message: string | null; final: boolean }
const IDLE: State = { phase: "idle", response: null, message: null, final: false };

function refusal(r: Exclude<ApproveResult, { kind: "won" }>): { message: string; final: boolean } {
  switch (r.kind) {
    case "lost": return { message: `Not booked: ${r.winnerFirstName ?? "someone else"} took the shift first.`, final: true };
    case "ineligible": return { message: `Not booked: ${r.reasons.join("; ") || "the rules no longer allow it"}.`, final: true };
    case "closed": return { message: `Not booked: this campaign is ${CAMPAIGN_STATUS[r.status].word.toLowerCase()}.`, final: true };
    case "no_hold": return { message: "Not booked: nobody is waiting for approval now.", final: true };
    case "pending_approval": return { message: "Not booked yet: the booking still needs approval. Try again.", final: false };
  }
}

const HTTP: Record<number, { message: string; final: boolean }> = {
  403: { message: "Approvals must come from this site.", final: true },
  404: { message: "This campaign no longer exists.", final: true },
  501: { message: "This server can't book from the Board yet.", final: true },
};

/** One request at a time; after a booking or a final refusal nothing more is sent (Review Focus 3). */
export function useApproval(campaignId: string, fetchImpl: typeof fetch = (...a) => fetch(...a)) {
  const [state, setState] = useState<State>(IDLE);
  const busy = useRef(false);

  const confirm = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setState({ ...IDLE, phase: "booking" });
    const fail = (message: string, final: boolean, response: ApproveResponse | null = null) => {
      busy.current = final;
      setState({ phase: "failed", response, message, final });
    };
    try {
      const res = await fetchImpl(`/api/campaigns/${encodeURIComponent(campaignId)}/approve`, {
        method: "POST", headers: { "content-type": "application/json" }, body: "{}",
      });
      if (!res.ok) {
        const known = HTTP[res.status];
        return fail(known?.message ?? "The server couldn't record the approval. Check the Board, then try again.", known?.final ?? false);
      }
      const body = (await res.json()) as ApproveResponse;
      if (body.result.kind === "won") {
        setState({ phase: body.notifying ? "notifying" : "done", response: body, message: null, final: true });
        return;
      }
      const r = refusal(body.result);
      fail(r.message, r.final, body);
    } catch {
      fail("Couldn't reach the server, so the booking isn't confirmed. Check the Board, then try again.", false);
    }
  }, [campaignId, fetchImpl]);

  return { ...state, confirm };
}
```

`web/src/approval/approval.module.css`:
```css
.card {
  display: grid;
  gap: var(--space-4);
  padding: var(--space-6);
  border: 2px solid var(--covered);
  border-radius: var(--radius-card);
  background: var(--surface);
}
.card h2 {
  font-size: var(--step-title);
}
.when {
  color: var(--muted);
  font-size: var(--step-small);
}
.hold {
  position: relative;
  overflow: hidden;
  justify-self: start;
  min-height: 3.5rem;
  padding: 0 var(--space-6);
  border: 2px solid var(--covered);
  border-radius: var(--radius-pill);
  background: var(--surface);
  color: var(--covered);
  font: inherit;
  font-weight: 600;
  font-size: var(--step-lead);
  cursor: pointer;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
}
.hold::before {
  content: "";
  position: absolute;
  inset: 0;
  background: var(--covered);
  transform: scaleX(0);
  transform-origin: left center;
}
.label {
  position: relative;
}
.card[data-phase="holding"] .hold::before,
.card[data-phase="booking"] .hold::before,
.card[data-phase="notifying"] .hold::before,
.card[data-phase="done"] .hold::before {
  transform: scaleX(1);
}
.card[data-phase="holding"] .hold,
.card[data-phase="booking"] .hold,
.card[data-phase="notifying"] .hold,
.card[data-phase="done"] .hold {
  color: var(--on-covered);
}
.hold[aria-disabled="true"] {
  cursor: not-allowed;
}
.card[data-phase="failed"] .hold,
.hold.off {
  border-style: dashed;
  border-color: var(--line-strong);
  color: var(--muted);
}
.hint {
  font-size: var(--step-small);
  color: var(--muted);
}
.status {
  min-height: 1.5rem;
  font-weight: 600;
}
.card[data-phase="failed"] .status {
  color: var(--alert);
}
.card[data-phase="done"] .status {
  color: var(--covered);
}
@media (prefers-reduced-motion: no-preference) {
  .card[data-phase="holding"] .hold::before {
    transition: transform var(--dur-hold) linear;
  }
  .card:not([data-phase="holding"]) .hold::before {
    transition: transform var(--dur-quick) var(--ease-out-expo);
  }
  .hold[data-released="odd"] {
    animation: nudge-a var(--dur-base) var(--ease-out-expo);
  }
  .hold[data-released="even"] {
    animation: nudge-b var(--dur-base) var(--ease-out-expo);
  }
}
@keyframes nudge-a {
  30% {
    transform: translateX(-4px);
  }
  60% {
    transform: translateX(3px);
  }
}
@keyframes nudge-b {
  30% {
    transform: translateX(-4px);
  }
  60% {
    transform: translateX(3px);
  }
}
```

`web/src/approval/approval-card.tsx`:
```tsx
import type { BoardState } from "@shared/board-reducer";
import { clockTime, cx } from "../lib/format";
import { Glyph } from "../ui/glyph";
import s from "./approval.module.css";
import { useApproval } from "./use-approval";
import { useHold } from "./use-hold";

const OFF_REASON = "This server can't book from the Board yet: approvals need the campaign coordinator, which arrives with live calls.";
/** "…at 5:03:41 a.m." already ends the sentence: never print "a.m..". */
const sentence = (t: string) => (t.endsWith(".") ? t : `${t}.`);

/** The signature interaction (spec §2.2), shown while a caregiver is held for approval. */
export function ApprovalCard({ board, campaignId, canApprove, fetchImpl }: {
  board: BoardState; campaignId: string; canApprove: boolean; fetchImpl?: typeof fetch;
}) {
  const approval = useApproval(campaignId, fetchImpl);
  const locked = !canApprove || approval.phase === "booking" || approval.final;
  const hold = useHold({ onConfirm: approval.confirm, disabled: locked });
  const pending = board.pending;
  if (!pending && approval.phase === "idle") return null;

  const name = pending?.firstName ?? board.receipt?.firstName ?? "the caregiver";
  const phase = hold.holding ? "holding" : approval.phase;
  const r = approval.response;
  const bookedAt = r?.bookedAt ? ` at ${clockTime(r.bookedAt, board.tz, { seconds: true })}` : "";
  const bookingId = r?.result.kind === "won" ? r.result.bookingId : "";
  const status: Record<typeof phase, string> = {
    idle: hold.releasedEarly > 0 ? "Hold a little longer to confirm." : "",
    holding: "Keep holding…",
    booking: `Booking ${name}…`,
    notifying: `${sentence(`Booked ${name}, booking ${bookingId}${bookedAt}`)} Calling ${name} to confirm…`,
    done: sentence(`Booked ${name}, booking ${bookingId}${bookedAt}`),
    failed: approval.message ?? "",
  };

  return (
    <section className={s.card} data-phase={phase} aria-labelledby="approval-heading">
      <h2 id="approval-heading">{name} said yes</h2>
      {pending && board.shift ? (
        <p className={s.when}>
          Approve to book {name} for {board.shift.clientName}. If nobody approves by {clockTime(pending.holdUntil, board.tz)},{" "}
          {pending.onTimeout === "book" ? `Covered books ${name}.` : "Covered keeps waiting."}
        </p>
      ) : null}
      <button
        type="button"
        className={cx(s.hold, !canApprove && s.off)}
        aria-disabled={locked ? "true" : undefined}
        aria-describedby="approval-hint"
        data-released={hold.releasedEarly === 0 ? undefined : hold.releasedEarly % 2 ? "odd" : "even"}
        {...hold.props}
      >
        <span className={s.label}>{phase === "done" ? <><Glyph name="check" /> Booked {name}</> : `Hold to confirm ${name}`}</span>
      </button>
      <p id="approval-hint" className={s.hint}>{canApprove ? "Press and hold, or press Enter." : OFF_REASON}</p>
      <p className={s.status} role="status" aria-live="polite">{status[phase]}</p>
    </section>
  );
}
```

Modify `web/src/pages/board-page.tsx` — find:
```tsx
import { BoardView } from "../board/board-view";
```
replace with:
```tsx
import { ApprovalCard } from "../approval/approval-card";
import { BoardView } from "../board/board-view";
```

Modify `web/src/pages/board-page.tsx` — find:
```tsx
    body = <BoardView board={stream.board} now={now} snapping={snapping} connection={connection} />;
```
replace with:
```tsx
    const approval = <ApprovalCard key={campaignId} board={stream.board} campaignId={campaignId} canApprove={stream.canApprove} />;
    body = <BoardView board={stream.board} now={now} snapping={snapping} connection={connection} approval={approval} />;
```

- [ ] **Step 8: Run the tests to verify they pass**

Run: `npx vitest run --project web web/test/approval.test.tsx web/test/board-page.test.tsx`
Expected: PASS (approval 11; the Board page tests are unchanged: the recorded run is auto mode, so no card appears).

Run: `npm test && npm run typecheck`
Expected: all pass.

- [ ] **Step 9: Commit**

```bash
git add src/web/approve.ts src/shared/api.ts src/server.ts web/src/approval web/src/pages/board-page.tsx test/web/approve.test.ts web/test/approval.test.tsx
git commit -m "feat(web): hold to confirm with keyboard and assistive-technology rules, wired to the approve route

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 13: Replay — the same Board at any second, with a scrubber and play/pause

**Files:**
- Create: `web/src/replay/timeline.ts`, `web/src/replay/use-playback.ts`, `web/src/replay/scrubber.tsx`, `web/src/replay/scrubber.module.css`, `web/src/replay/run-source.ts`, `web/src/pages/replay-page.tsx`
- Modify: `web/src/app.tsx` (route `replay`)
- Test: `web/test/playback.test.tsx`, `web/test/replay-page.test.tsx`

**Interfaces:**
- Consumes: `boardAt` (engine Task 10), `CampaignEventsResponse` (Task 4, `GET /api/campaigns/:id/events`), `RecordedRun`, `DEMO_RUN_ID` (Task 7), `BoardView` (Task 11), `DURATION.snap` (Task 2), `formatDuration`, `clockTime`, `Glyph`, states (Task 8).
- Produces:
  - `web/src/replay/timeline.ts`: `interface ReplayTimeline { startMs; durationMs; fillAtMs: number | null; marks: { atMs; label }[] }`, `replayTimeline(events): ReplayTimeline` (duration = first to last event), `replayFrame(events, timeline, positionMs): { board: BoardState; now: Date }` (via `boardAt`), `isSnapping(timeline, positionMs, playing): boolean` (inside the 1.2 s after the booking, while playing).
  - `usePlayback({ durationMs, tickMs?, autoplay?, initialMs? }) → { positionMs, playing, ended, play(), pause(), toggle(), seek(ms) }` — wall-clock driven (a slow tab does not slow the story), stops at the end, `play()` at the end starts over. Reused by the landing hero (Task 14).
  - `Scrubber({ positionMs, durationMs, playing, onToggle, onSeek, marks?, clock? })` — play/pause button (named "Play"/"Pause", glyph drawn), a native range input in whole seconds with `aria-valuetext` "0:12 of 0:28", mono position and the replayed clock time, marks under the track.
  - `web/src/replay/run-source.ts`: `interface ReplayRun { campaignId; events; label: string; source: "sim" | "live" | "log" }`, `loadReplayRun(campaignId, fetchImpl?) → Promise<{ kind: "ready"; run } | { kind: "missing" } | { kind: "error" }>` — `cmp_demo_run` uses the bundled recorded run (no server needed; the landing ships it anyway, Task 14), any other id reads the event list from the API.
  - `ReplayPage({ campaignId, fetchImpl? })` — label line ("Simulated run: …" or "Replay from the event log"), the scrubber bar, then the Board drawn by the same `BoardView` as live; skeleton, empty and error states.

- [ ] **Step 1: Write the failing tests**

`web/test/playback.test.tsx`:
```tsx
import { foldEvents } from "@shared/board-reducer";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Scrubber } from "../src/replay/scrubber";
import { isSnapping, replayFrame, replayTimeline } from "../src/replay/timeline";
import { usePlayback } from "../src/replay/use-playback";
import { demoRun } from "../src/runs/demo-run";

const events = demoRun.events;
const t = replayTimeline(events);

beforeEach(() => vi.useFakeTimers({ now: new Date("2026-01-01T00:00:00Z") }));
afterEach(() => vi.useRealTimers());

describe("replayTimeline and replayFrame", () => {
  it("spans the run from its first to its last event and knows when the shift was filled", () => {
    expect(t.startMs).toBe(Date.parse(events[0]!.at));
    expect(t.durationMs).toBe(Date.parse(events.at(-1)!.at) - Date.parse(events[0]!.at));
    expect(t.fillAtMs).toBe(Date.parse(events.find((e) => e.type === "shift.filled")!.at) - t.startMs);
    expect(t.marks.map((m) => m.label)).toContain("Booked Minh");
  });

  it("draws the Board as it was at each moment, using the shared reducer", () => {
    const first = replayFrame(events, t, 0);
    expect(first.board.status).not.toBe("FILLED");
    expect(first.now.toISOString()).toBe(events[0]!.at);
    expect(replayFrame(events, t, t.durationMs).board).toEqual(foldEvents(events));
    expect(replayFrame(events, t, t.fillAtMs! - 1).board.receipt).toBeNull();
    expect(replayFrame(events, t, t.fillAtMs!).board.receipt?.firstName).toBe("Minh");
  });

  it("snaps only while playing through the 1.2 s after the booking", () => {
    expect(isSnapping(t, t.fillAtMs!, true)).toBe(true);
    expect(isSnapping(t, t.fillAtMs! + 1199, true)).toBe(true);
    expect(isSnapping(t, t.fillAtMs! + 1200, true)).toBe(false);
    expect(isSnapping(t, t.fillAtMs!, false)).toBe(false);
  });
});

describe("usePlayback", () => {
  it("plays in real time, pauses, seeks within bounds, stops at the end and starts over", () => {
    const { result } = renderHook(() => usePlayback({ durationMs: 5_000 }));
    expect([result.current.positionMs, result.current.playing]).toEqual([0, false]);
    act(() => result.current.play());
    act(() => vi.advanceTimersByTime(1_000));
    expect(result.current.positionMs).toBe(1_000);
    act(() => result.current.pause());
    act(() => vi.advanceTimersByTime(1_000));
    expect(result.current.positionMs).toBe(1_000);
    act(() => result.current.seek(99_000));
    expect([result.current.positionMs, result.current.ended]).toEqual([5_000, true]);
    act(() => result.current.seek(-5));
    expect(result.current.positionMs).toBe(0);
    act(() => { result.current.seek(4_500); result.current.play(); });
    act(() => vi.advanceTimersByTime(2_000));
    expect([result.current.positionMs, result.current.playing, result.current.ended]).toEqual([5_000, false, true]);
    act(() => result.current.play());
    expect([result.current.positionMs, result.current.playing]).toEqual([0, true]);
  });

  it("can start playing by itself", () => {
    const { result } = renderHook(() => usePlayback({ durationMs: 5_000, autoplay: true }));
    act(() => vi.advanceTimersByTime(500));
    expect(result.current.positionMs).toBe(500);
  });
});

describe("Scrubber", () => {
  it("is a named button and a native slider that speaks the position in words", () => {
    const onSeek = vi.fn();
    const onToggle = vi.fn();
    const { rerender } = render(<Scrubber positionMs={12_400} durationMs={28_500} playing={false} onToggle={onToggle} onSeek={onSeek} clock="5:02:12 a.m." />);
    const slider = screen.getByRole("slider", { name: "Position in the run" });
    expect(slider.getAttribute("aria-valuetext")).toBe("0:12 of 0:28");
    expect([slider.getAttribute("min"), slider.getAttribute("max"), (slider as HTMLInputElement).value]).toEqual(["0", "29", "12"]); // the last partial second stays reachable
    fireEvent.change(slider, { target: { value: "20" } });
    expect(onSeek).toHaveBeenCalledWith(20_000);
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(onToggle).toHaveBeenCalledOnce();
    rerender(<Scrubber positionMs={0} durationMs={28_500} playing onToggle={onToggle} onSeek={onSeek} />);
    expect(screen.getByRole("button", { name: "Pause" }).querySelector("[data-glyph='pause']")).not.toBeNull();
  });
});
```

`web/test/replay-page.test.tsx`:
```tsx
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReplayPage } from "../src/pages/replay-page";
import { replayTimeline } from "../src/replay/timeline";
import { demoRun } from "../src/runs/demo-run";

const t = replayTimeline(demoRun.events);
const noFetch = vi.fn(async () => { throw new Error("the recorded run needs no network"); }) as unknown as typeof fetch;

beforeEach(() => vi.useFakeTimers({ now: new Date("2026-01-01T00:00:00Z") }));
afterEach(() => vi.useRealTimers());

async function load(ui: React.ReactElement) {
  const r = render(ui);
  await act(async () => { await vi.dynamicImportSettled(); });
  return r;
}

describe("ReplayPage", () => {
  it("replays the recorded run without a server, labelled as simulated", async () => {
    await load(<ReplayPage campaignId="cmp_demo_run" fetchImpl={noFetch} />);
    expect(noFetch).not.toHaveBeenCalled();
    expect(screen.getByText(demoRun.label)).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Mrs. Alvarez, 8:00 a.m.–12:00 p.m.");
    expect(screen.queryByRole("heading", { name: /^Booked:/ })).toBeNull();
    fireEvent.change(screen.getByRole("slider"), { target: { value: String(Math.ceil(t.durationMs / 1000)) } });
    expect(screen.getByRole("heading", { name: "Booked: Minh for Mrs. Alvarez" })).toBeTruthy();
  });

  it("plays through the booking with the Snap, then stops at the end", async () => {
    const { container } = await load(<ReplayPage campaignId="cmp_demo_run" fetchImpl={noFetch} />);
    fireEvent.change(screen.getByRole("slider"), { target: { value: String(Math.floor(t.fillAtMs! / 1000) - 1) } });
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    act(() => vi.advanceTimersByTime(1_100));
    expect(container.querySelector("[data-snap]")!.getAttribute("data-snap")).toBe("on");
    act(() => vi.advanceTimersByTime(t.durationMs));
    expect(container.querySelector("[data-snap]")!.getAttribute("data-snap")).toBe("off");
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
  });

  it("replays a campaign from the server's event log", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ campaignId: "cmp_x", events: demoRun.events })));
    await load(<ReplayPage campaignId="cmp_x" fetchImpl={fetchImpl as unknown as typeof fetch} />);
    expect(fetchImpl).toHaveBeenCalledWith("/api/campaigns/cmp_x/events");
    expect(screen.getByText("Replay from the event log")).toBeTruthy();
    expect(screen.getByRole("slider")).toBeTruthy();
  });

  it("has designed states for an unknown campaign and a failed load", async () => {
    const missing = vi.fn(async () => new Response("{}", { status: 404 }));
    const { unmount } = await load(<ReplayPage campaignId="cmp_nope" fetchImpl={missing as unknown as typeof fetch} />);
    expect(screen.getByRole("heading", { name: "No campaign with this id" })).toBeTruthy();
    unmount();
    const broken = vi.fn().mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce(new Response(JSON.stringify({ campaignId: "cmp_x", events: demoRun.events })));
    await load(<ReplayPage campaignId="cmp_x" fetchImpl={broken as unknown as typeof fetch} />);
    expect(screen.getByRole("alert").textContent).toContain("events_unavailable");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await act(async () => {});
    expect(screen.getByRole("slider")).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project web web/test/playback.test.tsx web/test/replay-page.test.tsx`
Expected: FAIL — `Cannot find module '../src/replay/scrubber'`.

- [ ] **Step 3: Write the timeline, the playback hook and the scrubber**

`web/src/replay/timeline.ts`:
```ts
import { boardAt, type BoardState } from "@shared/board-reducer";
import type { CampaignEvent } from "@shared/events";
import { DURATION } from "../motion";

export interface ReplayTimeline { startMs: number; durationMs: number; fillAtMs: number | null; marks: { atMs: number; label: string }[] }

export function replayTimeline(events: readonly CampaignEvent[]): ReplayTimeline {
  const startMs = events.length ? Date.parse(events[0]!.at) : 0;
  const endMs = events.length ? Date.parse(events.at(-1)!.at) : 0;
  const marks: ReplayTimeline["marks"] = [];
  let fillAtMs: number | null = null;
  for (const e of events) {
    const atMs = Date.parse(e.at) - startMs;
    if (e.type === "shift.filled") {
      fillAtMs = atMs;
      marks.push({ atMs, label: `Booked ${e.firstName}` });
    } else if (e.type === "campaign.escalated") {
      marks.push({ atMs, label: "Escalated" });
    }
  }
  return { startMs, durationMs: Math.max(0, endMs - startMs), fillAtMs, marks };
}

/** The Board at `positionMs` into the run: the same reducer and components as live (spec §3.5). */
export function replayFrame(events: readonly CampaignEvent[], t: ReplayTimeline, positionMs: number): { board: BoardState; now: Date } {
  const now = new Date(t.startMs + positionMs);
  return { board: boardAt(events, now.toISOString()), now };
}

export function isSnapping(t: ReplayTimeline, positionMs: number, playing: boolean): boolean {
  return playing && t.fillAtMs !== null && positionMs >= t.fillAtMs && positionMs < t.fillAtMs + DURATION.snap;
}
```

`web/src/replay/use-playback.ts`:
```ts
import { useCallback, useEffect, useState } from "react";

/** Real-time playback of a recorded run: the wall clock moves the position, so a busy tab skips frames, not seconds. */
export function usePlayback({ durationMs, tickMs = 100, autoplay = false, initialMs = 0 }: { durationMs: number; tickMs?: number; autoplay?: boolean; initialMs?: number }) {
  const [positionMs, setPosition] = useState(initialMs);
  const [playing, setPlaying] = useState(autoplay);

  useEffect(() => {
    if (!playing) return;
    let last = Date.now();
    const t = setInterval(() => {
      const now = Date.now();
      const dt = now - last;
      last = now;
      setPosition((p) => Math.min(durationMs, p + dt));
    }, tickMs);
    return () => clearInterval(t);
  }, [playing, durationMs, tickMs]);

  const ended = positionMs >= durationMs;
  useEffect(() => {
    if (playing && ended) setPlaying(false);
  }, [playing, ended]);

  const play = useCallback(() => {
    setPosition((p) => (p >= durationMs ? 0 : p));
    setPlaying(true);
  }, [durationMs]);
  const pause = useCallback(() => setPlaying(false), []);
  const seek = useCallback((ms: number) => setPosition(Math.min(durationMs, Math.max(0, ms))), [durationMs]);
  const toggle = useCallback(() => (playing ? pause() : play()), [playing, pause, play]);

  return { positionMs, playing, ended, play, pause, toggle, seek };
}
```

`web/src/replay/scrubber.module.css`:
```css
.bar {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-4);
}
.toggle {
  display: grid;
  place-items: center;
  width: 2.75rem;
  height: 2.75rem;
  border-radius: var(--radius-pill);
  border: 1px solid var(--ink);
  background: var(--ink);
  color: var(--on-ink);
  cursor: pointer;
}
:global(.night) .toggle {
  background: var(--paper);
  border-color: var(--paper);
  color: var(--ink);
}
.track {
  position: relative;
  display: grid;
}
.track input {
  width: 100%;
  min-height: 2.75rem;
  margin: 0;
  cursor: pointer;
  accent-color: var(--ink);
}
:global(.night) .track input {
  accent-color: var(--dawn-on-night);
}
.marks {
  position: relative;
  height: 1.25rem;
  list-style: none;
  font-family: var(--font-mono);
  font-size: var(--step-caption);
  color: var(--muted);
}
:global(.night) .marks {
  color: var(--on-night-muted);
}
.marks li {
  position: absolute;
  transform: translateX(-50%);
  white-space: nowrap;
}
.readout {
  display: grid;
  justify-items: end;
  font-size: var(--step-small);
}
.clock {
  color: var(--muted);
}
:global(.night) .clock {
  color: var(--on-night-muted);
}
```

`web/src/replay/scrubber.tsx`:
```tsx
import { cx, formatDuration } from "../lib/format";
import { Glyph } from "../ui/glyph";
import s from "./scrubber.module.css";

export function Scrubber({ positionMs, durationMs, playing, onToggle, onSeek, marks = [], clock, label = "Position in the run" }: {
  positionMs: number; durationMs: number; playing: boolean; onToggle: () => void; onSeek: (ms: number) => void;
  marks?: { atMs: number; label: string }[]; clock?: string; label?: string;
}) {
  const max = Math.ceil(durationMs / 1000);
  const value = Math.floor(positionMs / 1000);
  return (
    <div className={s.bar}>
      <button type="button" className={s.toggle} onClick={onToggle} aria-label={playing ? "Pause" : "Play"}>
        <Glyph name={playing ? "pause" : "play"} />
      </button>
      <div className={s.track}>
        <input
          type="range" min={0} max={max} step={1} value={value} aria-label={label}
          aria-valuetext={`${formatDuration(positionMs)} of ${formatDuration(durationMs)}`}
          onChange={(e) => onSeek(Number(e.currentTarget.value) * 1000)}
        />
        {marks.length ? (
          <ul className={s.marks} aria-hidden="true">
            {marks.map((m) => <li key={m.atMs} style={{ left: `${durationMs ? (m.atMs / durationMs) * 100 : 0}%` }}>{m.label}</li>)}
          </ul>
        ) : null}
      </div>
      <p className={s.readout}>
        <span className="voice-machine">{formatDuration(positionMs)} / {formatDuration(durationMs)}</span>
        {clock ? <span className={cx("voice-machine", s.clock)}>{clock}</span> : null}
      </p>
    </div>
  );
}
```

- [ ] **Step 4: Write the run source and the page**

`web/src/replay/run-source.ts`:
```ts
import type { CampaignEventsResponse } from "@shared/api";
import type { CampaignEvent } from "@shared/events";
import { DEMO_RUN_ID } from "@shared/recorded-run";
import { demoRun } from "../runs/demo-run";

export interface ReplayRun { campaignId: string; events: CampaignEvent[]; label: string; source: "sim" | "live" | "log" }
export type LoadResult = { kind: "ready"; run: ReplayRun } | { kind: "missing" } | { kind: "error" };

/** The recorded run is bundled (no server, no network); any other campaign comes from the event log. */
export async function loadReplayRun(campaignId: string, fetchImpl: typeof fetch = (...a) => fetch(...a)): Promise<LoadResult> {
  if (campaignId === DEMO_RUN_ID) {
    return { kind: "ready", run: { campaignId, events: demoRun.events, label: demoRun.label, source: demoRun.source } };
  }
  try {
    const res = await fetchImpl(`/api/campaigns/${encodeURIComponent(campaignId)}/events`);
    if (res.status === 404) return { kind: "missing" };
    if (!res.ok) return { kind: "error" };
    const body = (await res.json()) as CampaignEventsResponse;
    if (!Array.isArray(body.events) || body.events.length === 0) return { kind: "missing" };
    return { kind: "ready", run: { campaignId, events: body.events, label: "Replay from the event log", source: "log" } };
  } catch {
    return { kind: "error" };
  }
}
```

`web/src/pages/replay-page.tsx`:
```tsx
import { DEMO_RUN_ID } from "@shared/recorded-run";
import { paths } from "@shared/routes";
import { useEffect, useMemo, useState } from "react";
import { BoardView } from "../board/board-view";
import { clockTime } from "../lib/format";
import { loadReplayRun, type LoadResult, type ReplayRun } from "../replay/run-source";
import { Scrubber } from "../replay/scrubber";
import { isSnapping, replayFrame, replayTimeline } from "../replay/timeline";
import { usePlayback } from "../replay/use-playback";
import { PageFrame } from "../ui/page-frame";
import { PillLink } from "../ui/pill";
import { EmptyState, ErrorBox, Skeleton } from "../ui/states";

function Replay({ run }: { run: ReplayRun }) {
  const t = useMemo(() => replayTimeline(run.events), [run]);
  const pb = usePlayback({ durationMs: t.durationMs });
  const { board, now } = useMemo(() => replayFrame(run.events, t, pb.positionMs), [run, t, pb.positionMs]);
  return (
    <>
      <div className="frame" style={{ paddingBlock: "var(--space-5)", display: "grid", gap: "var(--space-3)" }}>
        <p className="eyebrow">{run.label}</p>
        <Scrubber
          positionMs={pb.positionMs} durationMs={t.durationMs} playing={pb.playing} onToggle={pb.toggle} onSeek={pb.seek}
          marks={t.marks} clock={clockTime(now.toISOString(), board.tz, { seconds: true })}
        />
      </div>
      <BoardView board={board} now={now} snapping={isSnapping(t, pb.positionMs, pb.playing)} />
    </>
  );
}

export function ReplayPage({ campaignId, fetchImpl }: { campaignId: string; fetchImpl?: typeof fetch }) {
  const [result, setResult] = useState<LoadResult | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let gone = false;
    setResult(null);
    loadReplayRun(campaignId, fetchImpl).then((r) => { if (!gone) setResult(r); });
    return () => { gone = true; };
    // fetchImpl is a test seam: it never changes during a page's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId, attempt]);

  let body;
  if (!result) body = <div className="page-narrow"><Skeleton label="Loading the replay" lines={6} /></div>;
  else if (result.kind === "missing") {
    body = (
      <div className="page-narrow">
        <EmptyState level={1} title="No campaign with this id" action={<PillLink href={paths.replay(DEMO_RUN_ID)}>Watch the simulated run</PillLink>}>
          Nothing was recorded under this id, or its sandbox has expired.
        </EmptyState>
      </div>
    );
  } else if (result.kind === "error") {
    body = (
      <div className="page-narrow">
        <ErrorBox title="Couldn't load the replay" hint="The event log didn't arrive. Check your connection, then try again." code="events_unavailable" onRetry={() => setAttempt((a) => a + 1)} />
      </div>
    );
  } else body = <Replay run={result.run} />;
  return <PageFrame>{body}</PageFrame>;
}
```

Modify `web/src/app.tsx` — find:
```tsx
import { NotFoundPage } from "./pages/not-found";
```
replace with:
```tsx
import { NotFoundPage } from "./pages/not-found";
import { ReplayPage } from "./pages/replay-page";
```

Modify `web/src/app.tsx` — find:
```tsx
    default:
      return <NotFoundPage />;
```
replace with:
```tsx
    case "replay":
      return <ReplayPage campaignId={route.campaignId} />;
    default:
      return <NotFoundPage />;
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run --project web web/test/playback.test.tsx web/test/replay-page.test.tsx`
Expected: PASS (playback 6, replay page 4).

Run: `npm test && npm run typecheck && npm run web:build`
Expected: all pass.

- [ ] **Step 6: Look at it**

Run: `npm run web:dev`, open `http://localhost:5173/campaigns/cmp_demo_run/replay` (the recorded run needs no API).
Expected: the Board of the simulated run; Play runs it in real time and the Snap plays at the booking; dragging the slider redraws every second; with the OS "reduce motion" setting on, the Snap is a 120 ms crossfade. Check 1440, 768 and 390 widths in the device toolbar: no horizontal scroll, scrubber reachable with the keyboard (Tab, arrow keys).

- [ ] **Step 7: Commit**

```bash
git add web/src/replay web/src/pages/replay-page.tsx web/src/app.tsx web/test/playback.test.tsx web/test/replay-page.test.tsx
git commit -m "feat(web): replay any campaign or the recorded run with a scrubber and play/pause

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 14: The landing hero — the 5 a.m. street, drawn in SVG and driven by the recorded run

**Files:**
- Create: `web/src/landing/street.ts`, `web/src/landing/street-scene.tsx`, `web/src/landing/street.module.css`, `web/src/landing/hero.tsx`, `web/src/landing/hero.module.css`, `web/src/lib/use-media.ts`, `web/src/pages/landing-page.tsx`
- Modify: `web/src/app.tsx` (route `landing`)
- Test: `web/test/street.test.ts`, `web/test/hero.test.tsx`

**Interfaces:**
- Consumes: the recorded run `demoRun` (Task 7), `replayTimeline`, `replayFrame`, `usePlayback`, `Scrubber` (Task 13), `MonoTimer`, `PillLink`, `DisabledPill`, `UntrustedText`, `Glyph`, `PageFrame`, `LANE_STATE`, `clockTime` (Task 8), `--art-*` tokens (Task 2).
- Produces:
  - `web/src/landing/street.ts`: `type WindowState = "dark" | "phone" | "ringing" | "talking" | "voicemail" | "covered"`, `interface StreetCast { callout; client; lanes: { attemptId; firstName }[] }`, `streetCast(finalBoard): StreetCast` (the three first-ranked lanes, in rank order), `interface House { key; name; role: "callout" | "candidate" | "client"; window: WindowState; word: string }`, `interface StreetFrame { dawn: boolean; houses: House[]; caption: string | null }`, `streetFrame(board, cast): StreetFrame`, `streetLabel(frame, clock): string`.
  - `StreetScene({ frame, label })` — one inline SVG (no images, no external references), five houses (Lan, the three called caregivers, the client with the dog), sky that turns from night to dawn at the booking, windows by state, ring arcs while ringing (motion-safe only); `role="img"` with the frame's sentence.
  - `useMedia(query): boolean` (server snapshot `false`), `usePageVisible(): boolean`.
  - `Hero({ run })` — spec §3.0 copy, two CTAs per ruling W9, the scene with a cast list (glyph + word per house), a fixed-height caption, the scrubber and the timer, and "Every event in this run" (open under reduced motion). Plays once in real time after hydration when motion is allowed and the page is visible; pauses when hidden; never loops (W18). Under reduced motion it shows the final frame and the event list. The first render (and the prerendered HTML, Task 15) is the run's first frame.
  - `LandingPage({ liveLine? })` — the page at `/`; Task 15 adds the sections, Task 16 the live status line.

The street is illustration, but every change in it is an event of the run (spec §3.0): `streetFrame` is a pure function of the folded board, and a test checks that frames change only at event times.

- [ ] **Step 1: Write the failing tests**

`web/test/street.test.ts`:
```ts
import { boardAt, foldEvents } from "@shared/board-reducer";
import { describe, expect, it } from "vitest";
import { streetCast, streetFrame, streetLabel } from "../src/landing/street";
import { demoRun } from "../src/runs/demo-run";

const events = demoRun.events;
const final = foldEvents(events);
const cast = streetCast(final);
const frameAt = (iso: string) => streetFrame(boardAt(events, iso), cast);
const windows = (f: ReturnType<typeof streetFrame>) => Object.fromEntries(f.houses.map((h) => [h.name, h.window]));

describe("streetCast", () => {
  it("casts the caller, the three first-ranked caregivers who were called, and the client", () => {
    expect(cast).toEqual({ callout: "Lan", client: "Mrs. Alvarez", lanes: [...final.lanes].sort((a, b) => a.rank - b.rank).slice(0, 3).map((l) => ({ attemptId: l.attemptId, firstName: l.firstName })) });
    expect(cast.lanes.map((l) => l.firstName)).toEqual(["Minh", "Grace", "Rosa"]);
  });
});

describe("streetFrame", () => {
  it("starts at night with Lan's phone lit and the others ringing", () => {
    const f = streetFrame(boardAt(events, events[0]!.at), cast);
    expect(f.dawn).toBe(false);
    expect(windows(f)).toEqual({ Lan: "phone", Minh: "ringing", Grace: "ringing", Rosa: "ringing", "Mrs. Alvarez": "dark" });
  });

  it("ends at dawn: Minh's window covered, Rosa's dark, Grace's voicemail, the client told", () => {
    const f = streetFrame(final, cast);
    expect(f.dawn).toBe(true);
    expect(windows(f)).toEqual({ Lan: "dark", Minh: "covered", Grace: "voicemail", Rosa: "dark", "Mrs. Alvarez": "covered" });
    expect(f.houses.map((h) => h.word)).toEqual(["Heard it's covered", "Booked", "Left a voicemail", "Declined", "Minh is coming"]);
    expect(f.caption).toBe(final.timeline.at(-1)!.text);
  });

  it("turns the sky at the booking event, not before", () => {
    const filled = events.find((e) => e.type === "shift.filled")!;
    expect(frameAt(new Date(Date.parse(filled.at) - 1).toISOString()).dawn).toBe(false);
    expect(frameAt(filled.at).dawn).toBe(true);
  });

  it("changes only when an event happens", () => {
    const times = [...new Set(events.map((e) => Date.parse(e.at)))];
    for (let i = 1; i < times.length; i++) {
      const between = new Date(Math.floor((times[i - 1]! + times[i]!) / 2)).toISOString();
      expect(frameAt(between), between).toEqual(frameAt(new Date(times[i - 1]!).toISOString()));
    }
  });

  it("describes the frame in one sentence for screen readers", () => {
    expect(streetLabel(streetFrame(final, cast), "5:02:28 a.m.")).toBe(
      "The street at 5:02:28 a.m., dawn. Lan: Heard it's covered. Minh: Booked. Grace: Left a voicemail. Rosa: Declined. Mrs. Alvarez: Minh is coming.",
    );
  });
});
```

`web/test/hero.test.tsx`:
```tsx
import { foldEvents } from "@shared/board-reducer";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hero } from "../src/landing/hero";
import { replayTimeline } from "../src/replay/timeline";
import { demoRun } from "../src/runs/demo-run";

const t = replayTimeline(demoRun.events);
let reduced = false;
let hidden = false;

beforeEach(() => {
  reduced = false;
  hidden = false;
  vi.useFakeTimers({ now: new Date("2026-01-01T00:00:00Z") });
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce") ? reduced : false, media: q, addEventListener() {}, removeEventListener() {} }));
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const sky = () => document.querySelector("[data-sky]")!.getAttribute("data-sky");

describe("Hero", () => {
  it("says what Covered does, with an honest primary action and a way to watch the run", () => {
    render(<Hero run={demoRun} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Call in sick. Go back to bed.");
    expect(screen.getByText("Covered phones the right replacements at once, under your agency's rules, and calls you back when the shift is filled.")).toBeTruthy();
    const primary = screen.getByRole("button", { name: /Take the call yourself/ });
    expect(primary.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText("Opens when the phone line is live.")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Watch the simulated run/ }).getAttribute("href")).toBe("/campaigns/cmp_demo_run/replay");
    expect(screen.getByText(demoRun.label)).toBeTruthy();
  });

  it("plays the run once in real time, from night to dawn, and stops on the last frame", () => {
    render(<Hero run={demoRun} />);
    act(() => {});
    expect(sky()).toBe("night");
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
    act(() => vi.advanceTimersByTime(t.fillAtMs! + 100));
    expect(sky()).toBe("dawn");
    expect(screen.getByText("Covered in")).toBeTruthy();
    act(() => vi.advanceTimersByTime(t.durationMs * 3));
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    expect(sky()).toBe("dawn");
  });

  it("pauses while the page is hidden", () => {
    render(<Hero run={demoRun} />);
    act(() => {});
    hidden = true;
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
  });

  it("does not start in a hidden tab", () => {
    hidden = true;
    render(<Hero run={demoRun} />);
    act(() => vi.advanceTimersByTime(5_000));
    expect(sky()).toBe("night");
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
  });

  it("shows the final frame and every event under reduced motion", () => {
    reduced = true;
    render(<Hero run={demoRun} />);
    act(() => {});
    expect(sky()).toBe("dawn");
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    const details = screen.getByText("Every event in this run").closest("details")!;
    expect(details.open).toBe(true);
    expect(details.querySelectorAll("li")).toHaveLength(foldEvents(demoRun.events).timeline.length);
  });

  it("lets the scrubber move the street to any second", () => {
    render(<Hero run={demoRun} />);
    act(() => {});
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    fireEvent.change(screen.getByRole("slider"), { target: { value: "0" } });
    expect(sky()).toBe("night");
    fireEvent.change(screen.getByRole("slider"), { target: { value: String(Math.ceil(t.durationMs / 1000)) } });
    expect(sky()).toBe("dawn");
  });

  it("draws the street as one inline SVG with no images or outside references, and names each window's state", () => {
    const { container } = render(<Hero run={demoRun} />);
    const svg = container.querySelector("svg[role='img']")!;
    expect(svg.getAttribute("aria-label")).toMatch(/^The street at 5:02:00 a\.m\., night\. Lan: Called out\./);
    expect(svg.querySelectorAll("image, use[href], a, foreignObject")).toHaveLength(0);
    expect(svg.querySelectorAll("[data-window]")).toHaveLength(5);
    const cast = screen.getByRole("list", { name: "Who is in the story" });
    expect(cast.querySelectorAll("li")).toHaveLength(5);
    cast.querySelectorAll("li").forEach((li) => expect(li.querySelector("svg")).not.toBeNull());
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project web web/test/street.test.ts web/test/hero.test.tsx`
Expected: FAIL — `Cannot find module '../src/landing/street'`.

- [ ] **Step 3: Write the frame logic**

`web/src/landing/street.ts`:
```ts
import type { BoardState, LaneState } from "@shared/board-reducer";
import { LANE_STATE } from "../ui/state-words";

export type WindowState = "dark" | "phone" | "ringing" | "talking" | "voicemail" | "covered";
export interface StreetCast { callout: string; client: string; lanes: { attemptId: string; firstName: string }[] }
export interface House { key: string; name: string; role: "callout" | "candidate" | "client"; window: WindowState; word: string }
export interface StreetFrame { dawn: boolean; houses: House[]; caption: string | null }

export function streetCast(final: BoardState): StreetCast {
  const lanes = [...final.lanes].sort((a, b) => a.rank - b.rank).slice(0, 3);
  return {
    callout: final.callout?.firstName ?? "The caller",
    client: final.shift?.clientName ?? "The client",
    lanes: lanes.map((l) => ({ attemptId: l.attemptId, firstName: l.firstName })),
  };
}

const LANE_WINDOW: Partial<Record<LaneState, WindowState>> = {
  dialing: "ringing", ringing: "ringing", talking: "talking", machine: "voicemail", voicemail: "voicemail", won: "covered", held: "covered",
};

/** One frame of the street, a pure function of the board at that moment: nothing moves that the run did not do. */
export function streetFrame(b: BoardState, cast: StreetCast): StreetFrame {
  const covered = b.status === "FILLED" && b.receipt !== null;
  const callout: House = {
    key: "callout", name: cast.callout, role: "callout",
    window: b.callerHears ? "dark" : "phone",
    word: b.callerHears ? "Heard it's covered" : "Called out",
  };
  const candidates = cast.lanes.map((c): House => {
    const lane = b.lanes.find((l) => l.attemptId === c.attemptId);
    if (!lane) return { key: c.attemptId, name: c.firstName, role: "candidate", window: "dark", word: "Not called yet" };
    return { key: c.attemptId, name: c.firstName, role: "candidate", window: LANE_WINDOW[lane.state] ?? "dark", word: LANE_STATE[lane.state].word };
  });
  const client: House = {
    key: "client", name: cast.client, role: "client",
    window: covered ? "covered" : "dark",
    word: covered ? `${b.receipt!.firstName} is coming` : "Shift starts at 8",
  };
  return { dawn: covered, houses: [callout, ...candidates, client], caption: b.timeline.at(-1)?.text ?? null };
}

export function streetLabel(f: StreetFrame, clock: string): string {
  return `The street at ${clock}, ${f.dawn ? "dawn" : "night"}. ${f.houses.map((h) => `${h.name}: ${h.word}.`).join(" ")}`;
}
```

- [ ] **Step 4: Write the scene**

`web/src/landing/street.module.css`:
```css
.scene {
  display: block;
  width: 100%;
  height: auto;
  border-radius: var(--radius-card);
}
.nightTop {
  stop-color: var(--art-sky-night-top);
}
.nightLow {
  stop-color: var(--art-sky-night-low);
}
.dawnTop {
  stop-color: var(--art-sky-dawn-top);
}
.dawnLow {
  stop-color: var(--art-sky-dawn-low);
}
.dawnSky {
  opacity: 0;
}
.scene[data-sky="dawn"] .dawnSky {
  opacity: 1;
}
.stars {
  fill: var(--art-star);
}
.scene[data-sky="dawn"] .stars {
  opacity: 0;
}
.street {
  fill: var(--art-street);
}
.curb {
  fill: var(--art-curb);
}
.house {
  fill: var(--art-house);
}
.scene[data-sky="dawn"] .house {
  fill: var(--art-house-dawn);
}
.roof {
  fill: var(--art-roof);
}
.door {
  fill: var(--art-trim);
}
.dog {
  fill: var(--art-dog);
}
.window {
  fill: var(--art-window-dark);
  stroke: var(--art-trim);
  stroke-width: 3;
}
[data-window="phone"] .window {
  fill: var(--art-window-lamp);
}
[data-window="ringing"] .window,
[data-window="talking"] .window,
[data-window="voicemail"] .window {
  fill: var(--art-window-phone);
}
[data-window="covered"] .window {
  fill: var(--art-window-covered);
}
.glow {
  fill: var(--art-window-phone);
  opacity: 0;
}
[data-window="phone"] .glow {
  opacity: 1;
}
.rings {
  fill: none;
  stroke: var(--art-window-phone);
  stroke-width: 3;
  stroke-linecap: round;
  opacity: 0;
}
[data-window="ringing"] .rings {
  opacity: 1;
}
.tape {
  fill: var(--art-window-dark);
  opacity: 0;
}
[data-window="voicemail"] .tape {
  opacity: 1;
}
@media (prefers-reduced-motion: no-preference) {
  .dawnSky,
  .stars,
  .house,
  .window,
  .glow,
  .rings,
  .tape {
    transition: opacity var(--dur-story) var(--ease-in-out-sine), fill var(--dur-slow) var(--ease-in-out-sine);
  }
  .scene[data-sky="dawn"] .dawnSky {
    transition-duration: 2400ms;
  }
  [data-window="ringing"] .rings {
    animation: ring 1.2s var(--ease-in-out-sine) infinite alternate;
  }
}
@keyframes ring {
  from {
    opacity: 0.25;
  }
  to {
    opacity: 1;
  }
}
```

`web/src/landing/street-scene.tsx`:
```tsx
import { useId } from "react";
import type { House, StreetFrame } from "./street";
import s from "./street.module.css";

const X = [40, 270, 500, 730, 960];
const STARS: [number, number, number][] = [[80, 40, 2], [190, 90, 1.5], [320, 30, 2], [430, 70, 1.5], [560, 45, 2], [690, 95, 1.5], [810, 35, 2], [920, 80, 1.5], [1050, 50, 2], [1150, 100, 1.5], [140, 150, 1.5], [620, 140, 1.5], [1000, 150, 1.5]];

function HouseShape({ house, x }: { house: House; x: number }) {
  const client = house.role === "client";
  return (
    <g data-window={house.window} data-house={house.role} transform={`translate(${x} 0)`}>
      <polygon className={s.roof} points="0,250 100,180 200,250" />
      <rect className={s.house} x="10" y="248" width="180" height="192" />
      <rect className={s.window} x="40" y="282" width="56" height="56" rx="4" />
      <rect className={s.glow} x="60" y="300" width="16" height="26" rx="3" />
      <rect className={s.tape} x="52" y="318" width="32" height="8" rx="2" />
      <path className={s.rings} d="M106 300a20 20 0 0 1 0 22M114 292a32 32 0 0 1 0 38" />
      <rect className={s.door} x="124" y="352" width="42" height="88" rx="3" />
      {client ? (
        <path className={s.dog} d="M150 440v-22h-4l6-10h22l4 6h8l-3 8h-5v18h-6v-12h-16v12z" />
      ) : null}
    </g>
  );
}

/** The 5 a.m. street (spec §3.0): all SVG, colours from --art-* tokens, every change an event of the run. */
export function StreetScene({ frame, label }: { frame: StreetFrame; label: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg className={s.scene} viewBox="0 0 1200 520" role="img" aria-label={label} data-sky={frame.dawn ? "dawn" : "night"} preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id={`${id}-night`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className={s.nightTop} />
          <stop offset="1" className={s.nightLow} />
        </linearGradient>
        <linearGradient id={`${id}-dawn`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className={s.dawnTop} />
          <stop offset="1" className={s.dawnLow} />
        </linearGradient>
      </defs>
      <rect width="1200" height="520" fill={`url(#${id}-night)`} />
      <rect className={s.dawnSky} width="1200" height="520" fill={`url(#${id}-dawn)`} />
      <g className={s.stars}>{STARS.map(([cx, cy, r]) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} />)}</g>
      {frame.houses.map((h, i) => <HouseShape key={h.key} house={h} x={X[i] ?? 0} />)}
      <rect className={s.curb} y="440" width="1200" height="10" />
      <rect className={s.street} y="450" width="1200" height="70" />
    </svg>
  );
}
```

- [ ] **Step 5: Write the media hooks, the hero and the page**

`web/src/lib/use-media.ts`:
```ts
import { useSyncExternalStore } from "react";

/** A media query as state. The server (prerender) and the first hydration pass assume false. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

export function usePageVisible(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      document.addEventListener("visibilitychange", onChange);
      return () => document.removeEventListener("visibilitychange", onChange);
    },
    () => !document.hidden,
    () => true,
  );
}
```

`web/src/landing/hero.module.css`:
```css
.hero {
  padding-block: var(--space-10) var(--space-11);
  overflow: hidden;
}
.grid {
  display: grid;
  gap: var(--space-8);
  align-items: center;
}
@media (min-width: 64rem) {
  .grid {
    grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
    gap: var(--space-10);
  }
}
.copy {
  display: grid;
  gap: var(--space-5);
  justify-items: start;
}
.copy h1 {
  font-size: var(--step-display);
  line-height: 0.95;
  max-width: 12ch;
}
.lead {
  font-size: var(--step-lead);
  color: var(--on-night-muted);
  max-width: 34rem;
}
.live {
  min-height: 1.5rem;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: var(--space-4);
}
.stage {
  display: grid;
  gap: var(--space-4);
}
.frame {
  position: relative;
  border: 1px solid var(--night-line);
  border-radius: var(--radius-card);
  overflow: hidden;
}
.timer {
  position: absolute;
  top: var(--space-4);
  right: var(--space-4);
  padding: var(--space-2) var(--space-4);
  border-radius: var(--radius-pill);
  background: var(--night);
  color: var(--on-night);
}
.timer span {
  color: var(--on-night-muted);
}
.timer[data-frozen="true"] time {
  color: var(--covered-on-night);
}
.cast {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-5);
  list-style: none;
  font-size: var(--step-small);
}
.cast li {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
}
.cast strong {
  font-weight: 600;
}
.cast span {
  color: var(--on-night-muted);
}
.cast li[data-window="covered"] svg {
  color: var(--covered-on-night);
}
.cast li[data-window="ringing"] svg,
.cast li[data-window="talking"] svg,
.cast li[data-window="phone"] svg {
  color: var(--dawn-on-night);
}
.caption {
  min-height: 3.2em;
  font-size: var(--step-small);
  line-height: 1.6;
  color: var(--on-night);
}
.events summary {
  cursor: pointer;
  font-size: var(--step-small);
  font-weight: 600;
  padding-block: var(--space-2);
}
.events ol {
  display: grid;
  gap: var(--space-2);
  margin-top: var(--space-3);
  list-style: none;
  font-size: var(--step-small);
}
.events li {
  display: grid;
  grid-template-columns: 7rem 1fr;
  gap: var(--space-3);
}
.events time {
  color: var(--on-night-muted);
}
```

`web/src/landing/hero.tsx`:
```tsx
import { foldEvents } from "@shared/board-reducer";
import type { RecordedRun } from "@shared/recorded-run";
import { paths } from "@shared/routes";
import { useEffect, useMemo, type ReactNode } from "react";
import { clockTime, cx } from "../lib/format";
import { useMedia, usePageVisible } from "../lib/use-media";
import { Scrubber } from "../replay/scrubber";
import { replayFrame, replayTimeline } from "../replay/timeline";
import { usePlayback } from "../replay/use-playback";
import { Glyph, type GlyphName } from "../ui/glyph";
import { MonoTimer } from "../ui/mono-timer";
import { DisabledPill, PillLink } from "../ui/pill";
import { UntrustedText } from "../ui/untrusted-text";
import s from "./hero.module.css";
import { streetCast, streetFrame, streetLabel, type WindowState } from "./street";
import { StreetScene } from "./street-scene";

const WINDOW_GLYPH: Record<WindowState, GlyphName> = { dark: "dash", phone: "phone", ringing: "ring", talking: "talk", voicemail: "voicemail", covered: "check" };

/** Spec §3.0 hero: night, the recorded run in real time, play/pause and a scrubber; reduced motion gets the end and the list. */
export function Hero({ run, liveLine }: { run: RecordedRun; liveLine?: ReactNode }) {
  const t = useMemo(() => replayTimeline(run.events), [run]);
  const cast = useMemo(() => streetCast(foldEvents(run.events)), [run]);
  const reduced = useMedia("(prefers-reduced-motion: reduce)");
  const visible = usePageVisible();
  const pb = usePlayback({ durationMs: t.durationMs });
  const { seek, play, pause } = pb;

  // After hydration: reduced motion jumps to the end; otherwise the run plays once if the page is visible (W18).
  useEffect(() => {
    if (reduced) seek(t.durationMs);
    else if (!document.hidden) play();
  }, [reduced, seek, play, t.durationMs]);
  useEffect(() => {
    if (!visible) pause();
  }, [visible, pause]);

  const { board, now } = replayFrame(run.events, t, pb.positionMs);
  const frame = streetFrame(board, cast);
  const clock = clockTime(now.toISOString(), run.tz, { seconds: true });
  const all = foldEvents(run.events).timeline;

  return (
    <section className={cx("night", s.hero)} aria-labelledby="hero-heading">
      <div className={cx("frame", s.grid)}>
        <div className={s.copy}>
          <p className="eyebrow">For home-care agencies · 5:02 a.m.</p>
          <h1 id="hero-heading">Call in sick. Go back to bed.</h1>
          <p className={s.lead}>Covered phones the right replacements at once, under your agency's rules, and calls you back when the shift is filled.</p>
          <div className={s.live}>{liveLine}</div>
          <div className={s.actions}>
            <DisabledPill reason="Opens when the phone line is live.">Take the call yourself</DisabledPill>
            <PillLink href={paths.replay(run.campaignId)} variant="secondary" glyph="play">Watch the simulated run</PillLink>
          </div>
        </div>
        <div className={s.stage}>
          <p className="eyebrow">{run.label}</p>
          <div className={s.frame}>
            <StreetScene frame={frame} label={streetLabel(frame, clock)} />
            <div className={s.timer}><MonoTimer board={board} now={now} size="compact" /></div>
          </div>
          <ul className={s.cast} aria-label="Who is in the story">
            {frame.houses.map((h) => (
              <li key={h.key} data-window={h.window}>
                <Glyph name={WINDOW_GLYPH[h.window]} />
                <strong>{h.name}</strong>
                <span>{h.word}</span>
              </li>
            ))}
          </ul>
          <p className={s.caption}>{frame.caption ? <UntrustedText text={frame.caption} max={200} /> : null}</p>
          <Scrubber positionMs={pb.positionMs} durationMs={t.durationMs} playing={pb.playing} onToggle={pb.toggle} onSeek={pb.seek} clock={clock} label="Position in the simulated run" />
          <details className={s.events} open={reduced || undefined}>
            <summary>Every event in this run</summary>
            <ol>
              {all.map((e) => (
                <li key={e.eventId}>
                  <time className="voice-machine" dateTime={e.at}>{clockTime(e.at, run.tz, { seconds: true })}</time>
                  <UntrustedText text={e.text} max={240} />
                </li>
              ))}
            </ol>
          </details>
        </div>
      </div>
    </section>
  );
}
```

`web/src/pages/landing-page.tsx`:
```tsx
import type { ReactNode } from "react";
import { Hero } from "../landing/hero";
import { demoRun } from "../runs/demo-run";
import { PageFrame } from "../ui/page-frame";

export function LandingPage({ liveLine }: { liveLine?: ReactNode }) {
  return (
    <PageFrame tone="night">
      <Hero run={demoRun} liveLine={liveLine} />
    </PageFrame>
  );
}
```

Modify `web/src/app.tsx` — find:
```tsx
import { BoardPage } from "./pages/board-page";
```
replace with:
```tsx
import { BoardPage } from "./pages/board-page";
import { LandingPage } from "./pages/landing-page";
```

Modify `web/src/app.tsx` — find:
```tsx
    case "board":
      return <BoardPage campaignId={route.campaignId} />;
```
replace with:
```tsx
    case "landing":
      return <LandingPage />;
    case "board":
      return <BoardPage campaignId={route.campaignId} />;
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npx vitest run --project web web/test/street.test.ts web/test/hero.test.tsx`
Expected: PASS (street 6, hero 7).

Run: `npm test && npm run typecheck && npm run web:build`
Expected: all pass.

- [ ] **Step 7: Look at it**

Run: `npm run web:dev` and open `http://localhost:5173/`.
Expected: the night hero; the run plays once (about 28 s), windows ring and change, the sky turns to dawn at the booking with "Covered in 0:18"; switching tabs pauses it; it stops on the last frame. With reduced motion on, the page opens on the dawn frame with the event list open. At 390 px the copy comes first and the scene below it, with no horizontal scroll.

- [ ] **Step 8: Commit**

```bash
git add web/src/landing web/src/lib/use-media.ts web/src/pages/landing-page.tsx web/src/app.tsx web/test/street.test.ts web/test/hero.test.tsx
git commit -m "feat(web): landing hero - the 5 a.m. street in SVG, driven by the recorded run

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 15: Landing sections 01–06 and the prerendered `/`

**Files:**
- Create: `web/src/landing/call-path.ts`, `web/src/landing/sections.tsx`, `web/src/landing/sections.module.css`, `web/src/entry-server.tsx`, `web/scripts/prerender.ts`
- Modify: `web/src/pages/landing-page.tsx` (full replacement: hero + sections), `package.json` (`web:build` builds the client, the server entry, then prerenders)
- Test: `web/test/landing.test.tsx`, `web/test/prerender.test.tsx` (happy-dom: render and hydrate), `web/test/prerender-pages.test.ts` (node: the script's pure parts)

**Interfaces:**
- Consumes: `demoRun`, `RecordedRun` (Task 7), `foldEvents` (engine Task 10), `Hero` (Task 14), `RosterStrip` (Task 9), `wrapUpLine` (Task 10), `RULE_LABEL` (Task 10), `UntrustedText`, `EmptyState`, `PillLink`, `Glyph`, `clockTime` (Task 8), `FIRST_PAINT_FONTS` (Task 3), the `<!--preload-->` and `<!--app-->` markers in `web/index.html` (Task 1), `index.html`/`app.html` serving (Task 6).
- Produces:
  - `web/src/landing/call-path.ts`: `interface PathStep { key; name; what; lit: { at: string; detail: string } | null; unlitReason: string | null }`, `callPath(run): PathStep[]` — the seven steps of spec §3.0 section 05; a step is lit only by an event of the run (the tool call, the booking); telephony and model steps of a SIM run stay unlit with "Not in a simulated run" (ruling W10).
  - `web/src/landing/sections.tsx`: `LandingSections({ run })` — sections 01–06 with mono eyebrows `01 …` and ids (`how-it-works` on section 02, which the proof line links to).
  - `web/src/entry-server.tsx`: `render(path: string): string` (`renderToString` of `<App path={path} />`).
  - `web/scripts/prerender.ts`: `fontPreloads(assetNames: string[]): string`, `buildPages(template, markup, preloads): { landing: string; shell: string }` (throws when a marker is missing), and the script: writes `dist/web/app.html` (the empty shell, ruling W11) and `dist/web/index.html` (the landing with its markup) from the client build and `dist/web-ssr/entry-server.js`.
  - `npm run web:build` = client build → SSR build of `src/entry-server.tsx` into `dist/web-ssr` → prerender.

Section content follows ruling W10: every card is a live component over the recorded run; nothing is invented. The run has no interruption, so no ✂ appears; there is no recording, so the family card says "Audio arrives with real calls"; there are no real runs, so section 04 is an empty state.

- [ ] **Step 1: Write the failing tests**

`web/test/landing.test.tsx`:
```tsx
import { foldEvents } from "@shared/board-reducer";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { callPath } from "../src/landing/call-path";
import { LandingSections } from "../src/landing/sections";
import { demoRun } from "../src/runs/demo-run";

const board = foldEvents(demoRun.events);

describe("callPath", () => {
  it("lights only the steps this run has evidence for", () => {
    const steps = callPath(demoRun);
    expect(steps.map((s) => s.name)).toEqual(["TwiML", "ConversationRelay", "Claude stream", "accept_shift", "calls.create ×3", "AMD", "Booking"]);
    const lit = steps.filter((s) => s.lit);
    expect(lit.map((s) => s.key)).toEqual(["tool", "booking"]);
    expect(lit[0]!.lit).toEqual({ at: "5:02:18 a.m.", detail: "accept_shift: won · 0 ms" });
    expect(lit[1]!.lit).toEqual({ at: "5:02:18 a.m.", detail: board.receipt!.bookingId });
    for (const s of steps.filter((x) => !x.lit)) expect(s.unlitReason).toBe("Not in a simulated run");
  });
});

describe("LandingSections", () => {
  it("numbers six sections with mono eyebrows, and anchors how it works", () => {
    const { container } = render(<LandingSections run={demoRun} />);
    const eyebrows = [...container.querySelectorAll("section > div > .eyebrow, section .eyebrow[data-n]")].map((e) => e.textContent);
    expect(eyebrows).toEqual(["01 One call-out", "02 How it works", "03 Your rules", "04 Real runs", "05 How Twilio powers it", "06 Proof and limits"]);
    expect(container.querySelector("#how-it-works")!.tagName).toBe("SECTION");
  });

  it("shows three live cards from the run: the mini Board, the transcript and the family call", () => {
    render(<LandingSections run={demoRun} />);
    const mini = screen.getByRole("article", { name: "The Board" });
    expect(within(mini).getByRole("img").getAttribute("aria-label")).toBe("Mrs. Alvarez, 8:00 a.m. to 12:00 p.m.: Covered by Minh.");
    expect(mini.textContent).toContain("Rosa: declined, I can't do mornings now");
    const transcript = screen.getByRole("article", { name: "What Minh heard and said" });
    const minh = board.lanes.find((l) => l.firstName === "Minh")!;
    const said = demoRun.events.filter((e) => e.type === "attempt.turn" && e.attemptId === minh.attemptId);
    expect(transcript.querySelectorAll("li")).toHaveLength(said.length);
    expect(transcript.querySelectorAll("bdi.voice-human").length).toBeGreaterThan(0);
    expect(transcript.querySelector("[data-glyph='scissors']")).toBeNull(); // nobody was interrupted in this run
    const family = screen.getByRole("article", { name: "The family call" });
    expect(family.textContent).toContain(board.followups.find((f) => f.kind === "family")!.line);
    expect(family.textContent).toContain("Audio arrives with real calls");
  });

  it("explains the steps with the run's own numbers and shows the rules that excluded people", () => {
    render(<LandingSections run={demoRun} />);
    expect(screen.getByText(`${board.candidates.length} can be called, ${board.excluded.length} are excluded by rules.`, { exact: false })).toBeTruthy();
    const rules = screen.getByRole("list", { name: "Rules applied in this run" });
    expect(within(rules).getAllByRole("listitem")[0]!.textContent).toBe("AmaraHazard rulecan't be around dog");
    expect(screen.getByText(board.proposals[0]!.sentence, { exact: false })).toBeTruthy();
    expect(screen.getByText("Rules are enforced by the server, not by the AI's prompt.")).toBeTruthy();
  });

  it("says plainly that there are no real runs yet and what is not built", () => {
    render(<LandingSections run={demoRun} />);
    expect(screen.getByRole("heading", { name: "No real runs yet" })).toBeTruthy();
    const limits = screen.getByRole("list", { name: "Limits" });
    expect(limits.textContent).toContain("no phone rang");
    expect(limits.textContent).toContain("No trackers, no cookies");
  });
});
```

`web/test/prerender.test.tsx`:
```tsx
import { act } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/app";
import { render } from "../src/entry-server";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("prerendering /", () => {
  it("renders the landing's words without JavaScript", () => {
    const html = render("/");
    expect(html).toContain("Call in sick. Go back to bed.");
    expect(html).toContain("01 One call-out");
    expect(html).toContain('data-sky="night"');
  });

  it("hydrates without a mismatch", async () => {
    const root = document.createElement("div");
    root.innerHTML = render("/");
    document.body.append(root);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const recoverable = vi.fn();
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
    await act(async () => { hydrateRoot(root, <App path="/" />, { onRecoverableError: recoverable }); });
    expect(recoverable).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
    root.remove();
  });
});
```

`web/test/prerender-pages.test.ts`:
```ts
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildPages, fontPreloads, missingClasses } from "../scripts/prerender";

const TEMPLATE = '<html><head><!--preload--></head><body><div id="root"><!--app--></div></body></html>';

describe("buildPages and fontPreloads", () => {
  it("puts the markup in the landing only, and the font preloads in both", () => {
    const pre = fontPreloads(["index-1.js", "geist-latin-600-normal-AbC.woff2", "geist-latin-400-normal-XyZ.woff2", "geist-mono-latin-400-normal-Q.woff2"]);
    expect(pre.match(/rel="preload"/g)).toHaveLength(2);
    expect(pre).toContain('<link rel="preload" href="/assets/geist-latin-600-normal-AbC.woff2" as="font" type="font/woff2" crossorigin />');
    expect(pre).toContain('<link rel="preload" href="/assets/geist-latin-400-normal-XyZ.woff2" as="font" type="font/woff2" crossorigin />');
    expect(pre).not.toContain("geist-mono");
    const { landing, shell } = buildPages(TEMPLATE, "<h1>Hi</h1>", pre);
    expect(landing).toContain('<div id="root"><h1>Hi</h1></div>');
    expect(shell).toContain('<div id="root"></div>');
    for (const page of [landing, shell]) {
      expect(page).toContain("geist-latin-600-normal-AbC.woff2");
      expect(page).not.toContain("<!--");
    }
  });

  it("finds CSS-module classes the client CSS lacks", () => {
    expect(missingClasses('<p class="_a_x1 night _b_x1"><i class="_c_x1">', "._a_x1{}._b_x1-z{}")).toEqual(["_b_x1", "_c_x1"]);
  });

  it("refuses a template that was already prerendered, and a missing first-paint font", () => {
    expect(() => buildPages('<div id="root"><h1>old</h1></div>', "x", "")).toThrow(/<!--app-->/);
    expect(() => fontPreloads(["geist-latin-600-normal-AbC.woff2"])).toThrow(/geist-latin-400-normal/);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run --project web web/test/landing.test.tsx web/test/prerender.test.tsx web/test/prerender-pages.test.ts`
Expected: FAIL — `Cannot find module '../src/landing/call-path'`, `../src/entry-server` and `../scripts/prerender`.

- [ ] **Step 3: Write the call path and the sections**

`web/src/landing/call-path.ts`:
```ts
import type { RecordedRun } from "@shared/recorded-run";
import { clockTime } from "../lib/format";

export interface PathStep { key: string; name: string; what: string; lit: { at: string; detail: string } | null; unlitReason: string | null }

const NOT_SIM = "Not in a simulated run";

/** Spec §3.0 section 05: the call path, lit only where this run's events prove the step happened (ruling W10). */
export function callPath(run: RecordedRun): PathStep[] {
  const tool = run.events.find((e) => e.type === "attempt.tool" && e.name === "accept_shift");
  const filled = run.events.find((e) => e.type === "shift.filled");
  const at = (iso: string) => clockTime(iso, run.tz, { seconds: true });
  const telephony = (key: string, name: string, what: string): PathStep => ({ key, name, what, lit: null, unlitReason: run.source === "sim" ? NOT_SIM : "No event recorded" });
  return [
    telephony("twiml", "TwiML", "Lan calls the agency's number; Twilio asks Covered what to do."),
    telephony("relay", "ConversationRelay", "Twilio carries the call as text over a WebSocket; speech recognition and voice stay with Twilio."),
    telephony("llm", "Claude stream", "The model answers in short turns as its words arrive."),
    {
      key: "tool", name: "accept_shift", what: "A yes is a tool call. The server checks it against the rules; the model never books by itself.",
      lit: tool && tool.type === "attempt.tool" ? { at: at(tool.at), detail: `${tool.name}: ${tool.summary} · ${tool.ms} ms` } : null,
      unlitReason: tool ? null : "No event recorded",
    },
    telephony("dial", "calls.create ×3", "Covered rings the three best-ranked caregivers at once."),
    telephony("amd", "AMD", "Answering-machine detection tells a person from a voicemail."),
    {
      key: "booking", name: "Booking", what: "One compare-and-set on the shift row: the first yes wins and nobody is double-booked.",
      lit: filled && filled.type === "shift.filled" ? { at: at(filled.at), detail: filled.bookingId } : null,
      unlitReason: filled ? null : "No event recorded",
    },
  ];
}
```

`web/src/landing/sections.module.css`:
```css
.section {
  padding-block: var(--space-11);
  border-bottom: 1px solid var(--line);
}
.head {
  display: grid;
  gap: var(--space-3);
  max-width: 44rem;
  margin-bottom: var(--space-8);
}
.head h2 {
  font-size: var(--step-h2);
}
.head p:not(:global(.eyebrow)) {
  font-size: var(--step-lead);
  color: var(--muted);
}
.cards {
  display: grid;
  gap: var(--space-5);
}
@media (min-width: 64rem) {
  .cards {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
.card {
  display: grid;
  align-content: start;
  gap: var(--space-4);
  padding: var(--space-6);
  border: 1px solid var(--line);
  border-radius: var(--radius-card);
  background: var(--surface);
}
.card h3 {
  font-size: var(--step-title);
}
.wraps {
  display: grid;
  gap: var(--space-2);
  list-style: none;
  font-size: var(--step-small);
  color: var(--muted);
}
.turns {
  display: grid;
  gap: var(--space-3);
  list-style: none;
}
.who {
  display: block;
  font-family: var(--font-mono);
  font-size: var(--step-caption);
  color: var(--muted);
}
.quote {
  font-size: var(--step-lead);
}
.audioOff {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-4);
  border: 1px dashed var(--line-strong);
  border-radius: var(--radius-pill);
  font-size: var(--step-small);
  color: var(--muted);
}
.steps {
  display: grid;
  gap: var(--space-5);
  list-style: none;
  counter-reset: step;
}
@media (min-width: 48rem) {
  .steps {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (min-width: 80rem) {
  .steps {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
.steps li {
  display: grid;
  gap: var(--space-2);
  padding-top: var(--space-4);
  border-top: 2px solid var(--ink);
}
.num {
  font-family: var(--font-mono);
  font-size: var(--step-caption);
  color: var(--muted);
}
.rules {
  display: grid;
  gap: var(--space-3);
  list-style: none;
  max-width: 44rem;
}
.rules li {
  display: grid;
  grid-template-columns: 6rem auto 1fr;
  gap: var(--space-3);
  align-items: baseline;
}
.rule {
  font-family: var(--font-mono);
  font-size: var(--step-caption);
  padding: 0 var(--space-2);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-pill);
}
.proposal {
  margin-top: var(--space-6);
  max-width: 44rem;
  padding: var(--space-5);
  border-left: 3px solid var(--dawn);
  background: var(--sunken);
}
.path {
  display: grid;
  gap: 0;
  list-style: none;
  max-width: 52rem;
}
.path li {
  display: grid;
  grid-template-columns: 1.5rem minmax(9rem, auto) 1fr;
  gap: var(--space-4);
  padding-block: var(--space-4);
  border-bottom: 1px solid var(--line);
}
.path li > svg {
  margin-top: 0.25rem;
}
.path li[data-lit="true"] > svg {
  color: var(--covered);
}
.path li[data-lit="false"] > svg {
  color: var(--muted);
}
.step {
  font-family: var(--font-mono);
  font-weight: 600;
}
.path li[data-lit="false"] .step {
  color: var(--muted);
}
.evidence {
  display: block;
  margin-top: var(--space-1);
  font-family: var(--font-mono);
  font-size: var(--step-small);
}
.path li[data-lit="true"] .evidence {
  color: var(--covered);
}
.path li[data-lit="false"] .evidence {
  color: var(--muted);
}
.limits {
  display: grid;
  gap: var(--space-3);
  max-width: 44rem;
  padding-left: var(--space-5);
}
```

`web/src/landing/sections.tsx`:
```tsx
import { foldEvents } from "@shared/board-reducer";
import type { RecordedRun } from "@shared/recorded-run";
import { paths } from "@shared/routes";
import type { ReactNode } from "react";
import { wrapUpLine } from "../board/lane-card";
import { RosterStrip } from "../board/roster-strip";
import { RULE_LABEL } from "../board/why-panel";
import { cx } from "../lib/format";
import { Link } from "../router";
import { Glyph } from "../ui/glyph";
import { PillLink } from "../ui/pill";
import { EmptyState } from "../ui/states";
import { UntrustedText } from "../ui/untrusted-text";
import { callPath } from "./call-path";
import s from "./sections.module.css";

function Section({ n, eyebrow, title, lead, id, children }: { n: string; eyebrow: string; title: string; lead?: string; id?: string; children: ReactNode }) {
  return (
    <section className={s.section} id={id} aria-labelledby={`s${n}`}>
      <div className="frame">
        <div className={s.head}>
          <p className="eyebrow" data-n={n}>{`${n} ${eyebrow}`}</p>
          <h2 id={`s${n}`}>{title}</h2>
          {lead ? <p>{lead}</p> : null}
        </div>
        {children}
      </div>
    </section>
  );
}

/** Spec §3.0 sections 01–06, each drawn from the recorded run (ruling W10: nothing here is invented). */
export function LandingSections({ run }: { run: RecordedRun }) {
  const b = foldEvents(run.events);
  const winner = b.lanes.find((l) => l.attemptId === b.receipt?.attemptId) ?? b.lanes[0];
  // The whole call, not just the lane's last three turns: the card is the transcript.
  const turns = run.events.flatMap((e) => (e.type === "attempt.turn" && e.attemptId === winner?.attemptId ? [e] : []));
  const family = b.followups.find((f) => f.kind === "family");
  const proposal = b.proposals[0];
  return (
    <>
      <Section n="01" eyebrow="One call-out" title="What happens when Lan calls in sick" lead="Three views of the same simulated run: the Board the scheduler watches, the call itself, and the family's call.">
        <div className={s.cards}>
          <article className={s.card} aria-labelledby="card-board">
            <h3 id="card-board">The Board</h3>
            <RosterStrip board={b} compact />
            <ul className={s.wraps}>{b.lanes.map((l) => <li key={l.attemptId}><UntrustedText text={wrapUpLine(l)} max={120} /></li>)}</ul>
            <Link href={paths.replay(run.campaignId)}>Open the replay</Link>
          </article>
          <article className={s.card} aria-labelledby="card-call">
            <h3 id="card-call">What {winner?.firstName ?? "the caregiver"} heard and said</h3>
            <ol className={s.turns}>
              {turns.map((t) => (
                <li key={t.id}>
                  <span className={s.who}>{t.speaker === "agent" ? "Covered" : winner!.firstName}</span>
                  <UntrustedText text={t.text} max={200} voice={t.speaker === "person" ? "human" : "product"} />
                  {t.interrupted ? <> <Glyph name="scissors" size={12} /> interrupted</> : null}
                </li>
              ))}
            </ol>
          </article>
          <article className={s.card} aria-labelledby="card-family">
            <h3 id="card-family">The family call</h3>
            {family ? <p className={s.quote}><UntrustedText text={family.line} max={200} /></p> : <p>No family call in this run.</p>}
            <p className={s.who}>The family hears who is coming, never why {b.callout?.firstName ?? "the caregiver"} is off.</p>
            <span className={s.audioOff}><Glyph name="play" size={12} />Audio arrives with real calls</span>
          </article>
        </div>
      </Section>

      <Section n="02" id="how-it-works" eyebrow="How it works" title="Four steps, about twenty seconds in this run">
        <ol className={s.steps}>
          <li><span className={s.num}>Step 1</span><strong>{b.callout?.firstName ?? "A caregiver"} calls the agency line</strong><span>Covered finds her shift and confirms it before doing anything.</span></li>
          <li><span className={s.num}>Step 2</span><strong>Your rules pick who to call</strong><span>In this run: {b.candidates.length} can be called, {b.excluded.length} are excluded by rules.</span></li>
          <li><span className={s.num}>Step 3</span><strong>Covered calls the best {Math.min(3, b.lanes.length)} at once</strong><span>Each call says it is an AI and asks one question: can you take the shift?</span></li>
          <li><span className={s.num}>Step 4</span><strong>The first yes is booked</strong><span>Everyone else is thanked; {b.callout?.firstName ?? "the caller"} and the family hear back.</span></li>
        </ol>
      </Section>

      <Section n="03" eyebrow="Your rules" title="Plain sentences the server enforces" lead="Rules are enforced by the server, not by the AI's prompt.">
        <ul className={s.rules} aria-label="Rules applied in this run">
          {b.excluded.slice(0, 5).map((e) => (
            <li key={e.caregiverId}><strong>{e.firstName}</strong><span className={s.rule}>{RULE_LABEL[e.rule] ?? "Rule"}</span><UntrustedText text={e.reason} max={80} /></li>
          ))}
        </ul>
        {proposal ? (
          <p className={s.proposal}>
            Proposed from {proposal.firstName}'s call, waiting for the scheduler to confirm: <UntrustedText text={proposal.sentence} max={200} />
          </p>
        ) : null}
      </Section>

      <Section n="04" eyebrow="Real runs" title="Dated runs with real phones">
        <EmptyState level={3} title="No real runs yet" action={<PillLink href={paths.replay(run.campaignId)} variant="secondary" glyph="play">Watch the simulated run</PillLink>}>
          Real calls start when the phone line is live. Until then, the only run on this site is simulated, and it says so.
        </EmptyState>
      </Section>

      <Section n="05" eyebrow="How Twilio powers it" title="The call path" lead="Steps light up only when this run's event log shows them. A simulated run has no phone legs.">
        <ol className={s.path}>
          {callPath(run).map((p) => (
            <li key={p.key} data-lit={p.lit ? "true" : "false"}>
              <Glyph name={p.lit ? "check" : "dash"} />
              <span className={s.step}>{p.name}</span>
              <span>
                {p.what}
                <span className={s.evidence}>{p.lit ? `${p.lit.detail} · ${p.lit.at}` : p.unlitReason}</span>
              </span>
            </li>
          ))}
        </ol>
      </Section>

      <Section n="06" eyebrow="Proof and limits" title="What this page is, and what it is not">
        <ul className={cx(s.limits)} aria-label="Limits">
          <li>The run above is simulated: the caregivers are scripted AI personas, the dialer is fake and no phone rang.</li>
          <li>Every line on this page comes from the engine's event log, exported by a script, never typed by hand.</li>
          <li>Not built yet: taking the call yourself, the rules page, the morning report and call logs.</li>
          <li>No trackers, no cookies. Fonts are served from this site under the SIL Open Font License.</li>
          <li>Service health and spend are on the <Link href={paths.status()}>status page</Link>, with real values or none.</li>
        </ul>
      </Section>
    </>
  );
}
```

`web/src/pages/landing-page.tsx`:
```tsx
import type { ReactNode } from "react";
import { Hero } from "../landing/hero";
import { LandingSections } from "../landing/sections";
import { demoRun } from "../runs/demo-run";
import { PageFrame } from "../ui/page-frame";

export function LandingPage({ liveLine }: { liveLine?: ReactNode }) {
  return (
    <PageFrame tone="night">
      <Hero run={demoRun} liveLine={liveLine} />
      <LandingSections run={demoRun} />
    </PageFrame>
  );
}
```

- [ ] **Step 4: Write the server entry and the prerender script**

`web/src/entry-server.tsx`:
```tsx
import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { App } from "./app";

/** Prerendering only (ruling W11): the landing's HTML at build time, so its words and LCP arrive without JavaScript. */
export function render(path: string): string {
  return renderToString(<StrictMode><App path={path} /></StrictMode>);
}
```

`web/scripts/prerender.ts`:
```ts
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { FIRST_PAINT_FONTS } from "./fonts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** Preload links for the two Geist weights the first screen uses (ruling W12), from the hashed asset names. */
export function fontPreloads(assetNames: string[]): string {
  return FIRST_PAINT_FONTS.map((name) => {
    const file = assetNames.find((a) => a.startsWith(`${name}-`) && a.endsWith(".woff2"));
    if (!file) throw new Error(`first-paint font ${name} is not in dist/web/assets`);
    return `<link rel="preload" href="/assets/${file}" as="font" type="font/woff2" crossorigin />`;
  }).join("\n    ");
}

/** CSS-module classes in the prerendered markup that the client CSS does not define (the SSR and client builds must agree). */
export function missingClasses(markup: string, css: string): string[] {
  const defined = new Set([...css.matchAll(/\.(_[A-Za-z0-9_-]+)/g)].map((m) => m[1]!));
  const used = new Set([...markup.matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1]!.split(" ")).filter((c) => c.startsWith("_")));
  return [...used].filter((c) => !defined.has(c)).sort();
}

/** landing = index.html with the prerendered markup; shell = the same page with an empty root (every other route). */
export function buildPages(template: string, markup: string, preloads: string): { landing: string; shell: string } {
  for (const marker of ["<!--app-->", "<!--preload-->"]) {
    if (!template.includes(marker)) throw new Error(`dist/web/index.html has no ${marker}: run the client build again before prerendering`);
  }
  const head = template.replace("<!--preload-->", preloads);
  return { landing: head.replace("<!--app-->", markup), shell: head.replace("<!--app-->", "") };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dist = join(ROOT, "dist", "web");
  const { render } = (await import(pathToFileURL(join(ROOT, "dist", "web-ssr", "entry-server.js")).href)) as { render: (path: string) => string };
  const assets = readdirSync(join(dist, "assets"));
  const markup = render("/");
  const css = assets.filter((a) => a.endsWith(".css")).map((a) => readFileSync(join(dist, "assets", a), "utf8")).join(" ");
  const missing = missingClasses(markup, css);
  if (missing.length) throw new Error(`prerendered classes missing from the client CSS: ${missing.join(", ")}`);
  const { landing, shell } = buildPages(readFileSync(join(dist, "index.html"), "utf8"), markup, fontPreloads(assets));
  writeFileSync(join(dist, "app.html"), shell);
  writeFileSync(join(dist, "index.html"), landing);
  console.log(`prerender: / is ${Math.round(landing.length / 1024)} kB of HTML; app.html written`);
}
```

Modify `package.json` — find:
```json
    "web:build": "vite build --config web/vite.config.ts",
```
replace with:
```json
    "web:build": "vite build --config web/vite.config.ts && vite build --config web/vite.config.ts --ssr src/entry-server.tsx --outDir ../dist/web-ssr --emptyOutDir && tsx web/scripts/prerender.ts",
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run --project web web/test/landing.test.tsx web/test/prerender.test.tsx web/test/prerender-pages.test.ts`
Expected: PASS (landing 5, prerender 2, prerender pages 3).

Run: `npm test && npm run typecheck && npm run web:build`
Expected: all pass; the build ends with `prerender: / is … kB of HTML; app.html written`; `dist/web/index.html` contains "Call in sick. Go back to bed." and two `rel="preload"` font links; `dist/web/app.html` has an empty root.

Run: `npm run build && npm start`, open `http://localhost:8080/` with JavaScript disabled (DevTools → Command menu → "Disable JavaScript").
Expected: the hero's words, the first frame of the street and sections 01–06 are all there; with JavaScript on, the run plays and nothing jumps when it hydrates.

- [ ] **Step 6: Commit**

```bash
git add web/src/landing/call-path.ts web/src/landing/sections.tsx web/src/landing/sections.module.css web/src/entry-server.tsx web/scripts/prerender.ts web/src/pages/landing-page.tsx package.json web/test/landing.test.tsx web/test/prerender.test.tsx web/test/prerender-pages.test.ts
git commit -m "feat(web): landing sections 01-06 from the recorded run, and a prerendered landing

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 16: `/status` and the landing's live line — real values or nothing

**Files:**
- Create: `web/src/status/use-status.ts`, `web/src/status/live-line.tsx`, `web/src/pages/status-page.tsx`, `web/src/pages/status-page.module.css`
- Modify: `web/src/app.tsx` (route `status`, live line on the landing)
- Test: `web/test/status-page.test.tsx`

**Interfaces:**
- Consumes: `GET /api/status` and `StatusReport` (engine Task 3, type moved to `src/shared/api.ts` in Task 4), `PageFrame`, `Skeleton`, `ErrorBox`, `Glyph`, `cx` (Task 8), `LandingPage({ liveLine })` (Task 14).
- Produces:
  - `useStatus(fetchImpl?) → { report: StatusReport | null; failed: boolean; retry(): void }`.
  - `agoText(iso, now): string` ("just now", "4 min ago", "2 h ago", "3 days ago"), `liveLineText(report, now): string | null` — "Live · last real call 4 min ago" only when `lastRealCallAt` exists (spec §3.0: real value or omitted).
  - `LiveLine({ fetchImpl? })` — fetches once on the client; renders nothing until there is a real value, so the prerendered HTML and hydration match and nothing shifts (the hero reserves the line's height).
  - `StatusPage({ fetchImpl? })` — spec §3.6: last real call, last daily self-check ("Not run yet", never "passed"), p50 latency over 24 h with its n, today's spend against the ceiling ("No ceiling set" while 2a has none), version.

- [ ] **Step 1: Write the failing test**

`web/test/status-page.test.tsx`:
```tsx
import type { StatusReport } from "@shared/api";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StatusPage } from "../src/pages/status-page";
import { agoText, LiveLine, liveLineText } from "../src/status/live-line";

const NOW = new Date("2026-12-10T12:00:00.000Z");
const EMPTY: StatusReport = { version: "0.1.0", lastRealCallAt: null, lastSelfCheck: null, latencyP50Ms24h: null, latencyTurns24h: 0, spendToday: { day: "2026-12-10", twilioUsd: 0, llmUsd: 0, totalUsd: 0, ceilingUsd: null } };
const BUSY: StatusReport = { ...EMPTY, lastRealCallAt: "2026-12-10T11:56:00.000Z", latencyP50Ms24h: 412, latencyTurns24h: 37, spendToday: { day: "2026-12-10", twilioUsd: 0.42, llmUsd: 0.31, totalUsd: 0.73, ceilingUsd: null } };
const serve = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe("agoText and liveLineText", () => {
  it("says how long ago in words, and nothing at all without a real call", () => {
    const ago = (ms: number) => agoText(new Date(NOW.getTime() - ms).toISOString(), NOW);
    expect([ago(20_000), ago(4 * 60_000), ago(2 * 3_600_000), ago(3 * 86_400_000), ago(-5_000)]).toEqual(["just now", "4 min ago", "2 h ago", "3 days ago", "just now"]);
    expect(liveLineText(BUSY, NOW)).toBe("Live · last real call 4 min ago");
    expect(liveLineText(EMPTY, NOW)).toBeNull();
  });
});

describe("LiveLine", () => {
  it("renders nothing until the server reports a real call", async () => {
    const { container } = render(<LiveLine fetchImpl={serve(EMPTY)} />);
    await act(async () => {});
    expect(container.textContent).toBe("");
  });

  it("shows the live line with a drawn dot when there is one", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    const { container } = render(<LiveLine fetchImpl={serve(BUSY)} />);
    await act(async () => {});
    expect(container.textContent).toBe("Live · last real call 4 min ago");
    expect(container.querySelector("[data-glyph='dot']")).not.toBeNull();
    vi.useRealTimers();
  });

  it("stays silent when the status call fails", async () => {
    const { container } = render(<LiveLine fetchImpl={vi.fn().mockRejectedValue(new TypeError("offline")) as never} />);
    await act(async () => {});
    expect(container.textContent).toBe("");
  });
});

describe("StatusPage", () => {
  it("shows every value with its honest empty wording", async () => {
    render(<StatusPage fetchImpl={serve(EMPTY)} />);
    expect(screen.getByRole("status", { name: "Loading status" })).toBeTruthy();
    await act(async () => {});
    expect(screen.getByRole("heading", { level: 1, name: "Status" })).toBeTruthy();
    const row = (term: string) => screen.getByText(term).nextElementSibling!.textContent;
    expect(row("Last real call")).toBe("None yet");
    expect(row("Daily self-check")).toBe("Not run yet");
    expect(row("Median reply time, 24 h")).toBe("No calls in the last 24 h");
    expect(row("Spend today")).toBe("$0.00 (Twilio $0.00 · model $0.00) · No ceiling set");
    expect(row("Version")).toBe("0.1.0");
  });

  it("shows real values with their sample size", async () => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    render(<StatusPage fetchImpl={serve(BUSY)} />);
    await act(async () => {});
    const row = (term: string) => screen.getByText(term).nextElementSibling!.textContent;
    expect(row("Last real call")).toBe("4 min ago");
    expect(row("Median reply time, 24 h")).toBe("412 ms (n=37 turns)");
    expect(row("Spend today")).toBe("$0.73 (Twilio $0.42 · model $0.31) · No ceiling set");
    vi.useRealTimers();
  });

  it("has an error state with a retry", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(new Response("", { status: 500 })).mockResolvedValueOnce(new Response(JSON.stringify(EMPTY)));
    render(<StatusPage fetchImpl={fetchImpl as never} />);
    await act(async () => {});
    expect(screen.getByRole("alert").textContent).toContain("status_unavailable");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await act(async () => {});
    expect(screen.getByText("Version")).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run --project web web/test/status-page.test.tsx`
Expected: FAIL — `Cannot find module '../src/pages/status-page'`.

- [ ] **Step 3: Write the hook, the live line and the page**

`web/src/status/use-status.ts`:
```ts
import type { StatusReport } from "@shared/api";
import { useEffect, useState } from "react";

export function useStatus(fetchImpl: typeof fetch = (...a) => fetch(...a)) {
  const [report, setReport] = useState<StatusReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let gone = false;
    setFailed(false);
    fetchImpl("/api/status")
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const body = (await r.json()) as StatusReport;
        if (!gone) setReport(body);
      })
      .catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; };
    // fetchImpl is a test seam: it never changes during a page's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);
  return { report, failed, retry: () => setAttempt((a) => a + 1) };
}
```

`web/src/status/live-line.tsx`:
```tsx
import type { StatusReport } from "@shared/api";
import { Glyph } from "../ui/glyph";
import { useStatus } from "./use-status";

export function agoText(iso: string, now: Date): string {
  const s = Math.max(0, (now.getTime() - Date.parse(iso)) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86_400);
  return `${d} ${d === 1 ? "day" : "days"} ago`;
}

/** Spec §3.0: "Live · last real call 4 min ago", a real value or nothing. */
export function liveLineText(r: StatusReport, now: Date): string | null {
  return r.lastRealCallAt ? `Live · last real call ${agoText(r.lastRealCallAt, now)}` : null;
}

export function LiveLine({ fetchImpl }: { fetchImpl?: typeof fetch }) {
  const { report } = useStatus(fetchImpl);
  const text = report ? liveLineText(report, new Date()) : null;
  if (!text) return null;
  return (
    <p className="voice-machine" style={{ display: "inline-flex", alignItems: "center", gap: "var(--space-2)" }}>
      <Glyph name="dot" size={12} />
      {text}
    </p>
  );
}
```

`web/src/pages/status-page.module.css`:
```css
.page {
  max-width: 48rem;
  margin: 0 auto;
  padding: var(--space-10) var(--space-4);
  display: grid;
  gap: var(--space-6);
}
.page h1 {
  font-size: var(--step-h1);
}
.lead {
  font-size: var(--step-lead);
  color: var(--muted);
}
.rows {
  display: grid;
  grid-template-columns: minmax(10rem, max-content) 1fr;
  border-top: 1px solid var(--line);
}
.rows dt,
.rows dd {
  margin: 0;
  padding-block: var(--space-4);
  border-bottom: 1px solid var(--line);
}
.rows dt {
  color: var(--muted);
  padding-right: var(--space-6);
}
.rows dd[data-empty="true"] {
  color: var(--muted);
}
@media (max-width: 30rem) {
  .rows {
    grid-template-columns: 1fr;
  }
  .rows dt {
    border-bottom: 0;
    padding-bottom: 0;
  }
}
```

`web/src/pages/status-page.tsx`:
```tsx
import type { StatusReport } from "@shared/api";
import { agoText } from "../status/live-line";
import { useStatus } from "../status/use-status";
import { PageFrame } from "../ui/page-frame";
import { ErrorBox, Skeleton } from "../ui/states";
import s from "./status-page.module.css";

const usd = (n: number) => `$${n.toFixed(2)}`;

function rows(r: StatusReport, now: Date): [term: string, value: string, empty: boolean][] {
  const sp = r.spendToday;
  return [
    ["Last real call", r.lastRealCallAt ? agoText(r.lastRealCallAt, now) : "None yet", !r.lastRealCallAt],
    ["Daily self-check", r.lastSelfCheck === null ? "Not run yet" : String(r.lastSelfCheck), r.lastSelfCheck === null],
    ["Median reply time, 24 h", r.latencyP50Ms24h === null ? "No calls in the last 24 h" : `${r.latencyP50Ms24h} ms (n=${r.latencyTurns24h} turns)`, r.latencyP50Ms24h === null],
    ["Spend today", `${usd(sp.totalUsd)} (Twilio ${usd(sp.twilioUsd)} · model ${usd(sp.llmUsd)}) · ${sp.ceilingUsd === null ? "No ceiling set" : `ceiling ${usd(sp.ceilingUsd)}`}`, false],
    ["Version", r.version, false],
  ];
}

/** Spec §3.6: public, real values only; an empty value says so instead of looking healthy. */
export function StatusPage({ fetchImpl }: { fetchImpl?: typeof fetch }) {
  const { report, failed, retry } = useStatus(fetchImpl);
  let body;
  if (failed) body = <ErrorBox title="Couldn't load the status" hint="The server didn't answer. Try again in a moment." code="status_unavailable" onRetry={retry} />;
  else if (!report) body = <Skeleton label="Loading status" lines={5} />;
  else {
    body = (
      <dl className={s.rows}>
        {rows(report, new Date()).map(([term, value, empty]) => (
          <div key={term} style={{ display: "contents" }}>
            <dt>{term}</dt>
            <dd className="voice-machine" data-empty={empty}>{value}</dd>
          </div>
        ))}
      </dl>
    );
  }
  return (
    <PageFrame>
      <div className={s.page}>
        <h1>Status</h1>
        <p className={s.lead}>What the server knows right now. Nothing here is estimated.</p>
        {body}
      </div>
    </PageFrame>
  );
}
```

Modify `web/src/app.tsx` — find:
```tsx
import { ReplayPage } from "./pages/replay-page";
```
replace with:
```tsx
import { ReplayPage } from "./pages/replay-page";
import { StatusPage } from "./pages/status-page";
import { LiveLine } from "./status/live-line";
```

Modify `web/src/app.tsx` — find:
```tsx
    case "landing":
      return <LandingPage />;
```
replace with:
```tsx
    case "landing":
      return <LandingPage liveLine={<LiveLine />} />;
    case "status":
      return <StatusPage />;
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run --project web web/test/status-page.test.tsx web/test/prerender.test.tsx`
Expected: PASS (status 7; prerendering still hydrates cleanly: the live line renders nothing on both sides).

Run: `npm test && npm run typecheck && npm run web:build`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add web/src/status web/src/pages/status-page.tsx web/src/pages/status-page.module.css web/src/app.tsx web/test/status-page.test.tsx
git commit -m "feat(web): status page and the landing's live line, real values or nothing

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---
### Task 17: The quality gates — an e2e SIM server, Playwright (keyboard, motion, hold, stream), axe on every route, the screenshot matrix, size and Lighthouse budgets, in CI

**Files:**
- Create: `scripts/e2e-world.ts`, `scripts/e2e-server.ts`, `web/playwright.config.ts`, `web/e2e/world.ts`, `web/e2e/pages.ts`, `web/e2e/board.spec.ts`, `web/e2e/hold.spec.ts`, `web/e2e/keyboard.spec.ts`, `web/e2e/motion.spec.ts`, `web/e2e/no-js.spec.ts`, `web/e2e/axe.spec.ts`, `web/e2e/screens.spec.ts`, `web/scripts/check-size.ts`, `web/lighthouserc.json`
- Modify: `package.json` (scripts `web:size`, `e2e`, `e2e:server`, `lhci`), `.github/workflows/ci.yml`, `.gitignore` (`reports/`)
- Test: `test/web/e2e-world.test.ts`, `web/test/check-size.test.ts`, `test/ops/deploy-files.test.ts`

**Interfaces:**
- Consumes: `seedSandbox`, `SEED_CAREGIVERS` (engine seed), `runCampaignSim` (engine Task 15), `DEMO_RUN_INPUT` (Task 7), `CampaignCoordinator`, `recoverCampaigns`, `FakeDialer`, `systemClock`, `ManualClock`, `EventStore`, `buildServer` with `events`/`now`/`approve` (Tasks 4, 5, 12), `toApproveResult` (Task 12), the Vite manifest (`build.manifest: true`, Task 1).
- Produces:
  - `buildE2eWorld(db) → Promise<E2eWorld>` — `{ filled, escalated, holdPointer, holdEnter, holdStays }` campaign ids: the recorded story (FILLED), a call-out nobody can cover (ESCALATED), and three campaigns held for approval under an ask-first rule whose 240-minute timeout outlives any test run.
  - `continuingClock(lastEventAt, wall?, wallNow?) → Clock` — wall time shifted to start one second after the last SIM event, so live events never land before recorded ones.
  - `scripts/e2e-server.ts` (`npm run e2e:server`): a throwaway database, the world, a real coordinator (fake dialer, nobody answers), `buildServer` with `approve` wired — the real approval path, no network, nothing paid. Port `E2E_PORT` (default 4173).
  - `sizeReport(manifest, gzipKb) → { firstLoadKb, largestLazyKb, allKb }`, `overBudget(report) → string[]`, `BUDGET_KB` — `npm run web:size` fails the build over budget.
  - Playwright specs (`npm run e2e`, 18 tests): Board from the stream and reload parity, escalation layout, a booking reaching a second tab over SSE, plain click and short press book nothing, Enter books with id and time, keyboard (skip link, focus ring on every tab stop, the replay slider), motion (the Snap is 1200 ms once; reduced motion ≤ 120 ms, no infinite animation, words still change), the landing without JavaScript, axe (WCAG 2.2 AA tags) on 8 pages and the hold states, and the screenshot matrix at 1920/1440/768/390 written to `reports/ui-review/screens/` (fails on sideways scroll or clipped text, never on pixels).
  - `npm run lhci`: Lighthouse CI (mobile preset, median of 3) on `/`, `/status` and the recorded replay (ruling W15), reports in `reports/lighthouse/`.

- [ ] **Step 1: Write the failing unit tests**

`test/web/e2e-world.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { ManualClock } from "../../src/coordination/clock.js";
import { EventStore } from "../../src/coordination/events.js";
import { openDb } from "../../src/domain/db.js";
import { foldEvents } from "../../src/shared/board-reducer.js";
import { buildE2eWorld, continuingClock } from "../../scripts/e2e-world.js";

describe("the e2e world", () => {
  it("holds one campaign per layout the gates look at", async () => {
    const db = openDb(":memory:");
    const world = await buildE2eWorld(db);
    const events = new EventStore(db);
    const board = (id: string) => foldEvents(events.forCampaign(id));
    expect(board(world.filled).status).toBe("FILLED");
    expect(board(world.filled).receipt?.firstName).toBe("Minh");
    expect(board(world.escalated).status).toBe("ESCALATED");
    for (const id of [world.holdPointer, world.holdEnter, world.holdStays]) {
      const b = board(id);
      expect(b.status).toBe("PENDING_APPROVAL");
      expect(b.pending?.onTimeout).toBe("keep_waiting");
      expect(Date.parse(b.pending!.holdUntil) - Date.parse(b.asOf!)).toBeGreaterThan(200 * 60_000);
    }
    expect(new Set(Object.values(world)).size).toBe(5);
  }, 30_000);
});

describe("continuingClock", () => {
  it("starts one second after the last event and maps timers back to the wall clock", async () => {
    const wall = new ManualClock(new Date("2030-01-01T00:00:00.000Z"));
    const clock = continuingClock("2026-12-10T11:33:00.000Z", wall, () => wall.now().getTime());
    expect(clock.now().toISOString()).toBe("2026-12-10T11:33:01.000Z");
    let fired = "";
    clock.setTimer(new Date("2026-12-10T11:33:11.000Z"), () => { fired = clock.now().toISOString(); });
    await wall.advance(10_000);
    expect(fired).toBe("2026-12-10T11:33:11.000Z");
  });
});
```

`web/test/check-size.test.ts`:
```ts
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { overBudget, sizeReport, type Manifest } from "../scripts/check-size";

const MANIFEST: Manifest = {
  "index.html": { file: "assets/index-a.js", isEntry: true, imports: ["_vendor.js"], dynamicImports: ["src/replay.tsx"] },
  "_vendor.js": { file: "assets/vendor-b.js" },
  "src/replay.tsx": { file: "assets/replay-c.js", imports: ["_vendor.js"] },
  "src/fonts/geist.woff2": { file: "assets/geist-d.woff2" },
};
const SIZES: Record<string, number> = { "assets/index-a.js": 30, "assets/vendor-b.js": 60, "assets/replay-c.js": 12, "assets/geist-d.woff2": 25 };

describe("web:size", () => {
  it("counts the entry and its static imports as the first load, lazy chunks apart, fonts never", () => {
    expect(sizeReport(MANIFEST, (f) => SIZES[f]!)).toEqual({ firstLoadKb: 90, largestLazyKb: 12, allKb: 102 });
  });

  it("names every budget a build breaks", () => {
    expect(overBudget({ firstLoadKb: 90, largestLazyKb: 12, allKb: 102 })).toEqual([]);
    expect(overBudget({ firstLoadKb: 106, largestLazyKb: 20, allKb: 161 })).toEqual([
      "landing first load 106.0 kB > 105 kB",
      "a route's first load 126.0 kB > 125 kB",
      "all JS 161.0 kB > 160 kB",
    ]);
  });
});
```

Modify `test/ops/deploy-files.test.ts` — find:
```ts
    expect(ci).toContain("run: npm run build");
  });
```
replace with:
```ts
    expect(ci).toContain("run: npm run build");
  });

  it("runs the web gates after the build: size, Playwright with axe and screens, Lighthouse", () => {
    const ci = read(".github/workflows/ci.yml");
    const order = ["run: npm run build", "run: npm run web:size", "run: npx playwright install --with-deps chromium", "run: npm run e2e", "run: npm run lhci"];
    const at = order.map((step) => ci.indexOf(step));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((x, y) => x - y)).toEqual(at);
    expect(ci).toContain("if: always()\n        uses: actions/upload-artifact@v4");
  });
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run test/web/e2e-world.test.ts web/test/check-size.test.ts test/ops/deploy-files.test.ts`
Expected: FAIL — `Cannot find module '../../scripts/e2e-world.js'`, `Cannot find module '../scripts/check-size'`, and the CI test fails on `run: npm run web:size`.

- [ ] **Step 3: Write the world and the size check**

`scripts/e2e-world.ts`:
```ts
import { SEED_CAREGIVERS, seedSandbox } from "../db/seed.js";
import { systemClock, type Clock } from "../src/coordination/clock.js";
import type { Db } from "../src/domain/db.js";
import type { Rule } from "../src/rules/catalog.js";
import { DEMO_RUN_INPUT } from "../src/sim/demo-run.js";
import { runCampaignSim } from "../src/sim/campaign-sim.js";
import type { PersonaGoal } from "../src/sim/persona.js";

/** The campaigns the quality gates look at, by what each one shows. */
export interface E2eWorld {
  /** The landing's story: Minh covers Mrs. Alvarez (FILLED, receipt). */
  filled: string;
  /** Nobody can be called under the rules (ESCALATED). */
  escalated: string;
  /** Held for approval; booked by the pointer-hold test. */
  holdPointer: string;
  /** Held for approval; booked by the Enter test. */
  holdEnter: string;
  /** Held for approval and never booked: axe and screenshots read it. */
  holdStays: string;
}

const ASK_FIRST: Rule = {
  id: "r_e2e_approval", scope: "agency", subjectId: null, type: "approval_mode",
  // 240 minutes: the hold outlives any test run, so nothing changes under a screenshot.
  params: { mode: "ask_first", timeoutMinutes: 240, onTimeout: "keep_waiting" },
};
const EVERYONE_SAYS_YES = Object.fromEntries(SEED_CAREGIVERS.map(([id]) => [id, { kind: "accept" } satisfies PersonaGoal]));

/** Runs five SIM campaigns into `db` (seeded here). No network: fake dialer, scripted personas. */
export async function buildE2eWorld(db: Db): Promise<E2eWorld> {
  const tz = DEMO_RUN_INPUT.tz;
  seedSandbox(db, { sandboxId: "demo", now: DEMO_RUN_INPUT.now });
  const filled = (await runCampaignSim({ ...DEMO_RUN_INPUT, db })).campaignId;
  const at = (minutes: number) => new Date(DEMO_RUN_INPUT.now.getTime() + minutes * 60_000);
  const escalated = (await runCampaignSim({ now: at(2), tz, db, shiftId: "sh_lan_2", calloutCaregiverId: "cg_lan", goals: {}, maxMinutes: 1 })).campaignId;
  const held = async (minutes: number, shiftId: string, caller: string) =>
    (await runCampaignSim({ now: at(minutes), tz, db, shiftId, calloutCaregiverId: caller, goals: EVERYONE_SAYS_YES, rules: [ASK_FIRST], maxMinutes: 1, turnMs: 2000 })).campaignId;
  return {
    filled,
    escalated,
    holdPointer: await held(88, "sh_chloe_rossi", "cg_chloe"),
    holdEnter: await held(90, "sh_haddad_1", "cg_fatima"),
    holdStays: await held(92, "sh_kowalski_1", "cg_gabriel"),
  };
}

/** Wall-clock time, shifted so it starts one second after the last recorded event: live events never land before SIM ones. */
export function continuingClock(lastEventAt: string, wall: Clock = systemClock, wallNow = () => Date.now()): Clock {
  const offset = Date.parse(lastEventAt) + 1000 - wallNow();
  return {
    now: () => new Date(wallNow() + offset),
    setTimer: (at, fn) => wall.setTimer(new Date(at.getTime() - offset), fn),
  };
}
```

`web/scripts/check-size.ts`:
```ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

/** The slice of Vite's build manifest this check reads. */
export type Manifest = Record<string, { file: string; isEntry?: boolean; imports?: string[]; dynamicImports?: string[] }>;

/** First-load JS budgets in gzip kB (Global Constraints; ruling W20). Gates: never raised to pass. */
export const BUDGET_KB = { landing: 105, otherRoute: 125, all: 160 } as const;

export interface SizeReport {
  /** The entry chunk and everything it imports statically: what every route loads first (one router, ruling W1). */
  firstLoadKb: number;
  /** The biggest lazily loaded chunk: a route that needs it loads first load + this. */
  largestLazyKb: number;
  /** Every JavaScript file in the build. */
  allKb: number;
}

export function sizeReport(manifest: Manifest, gzipKb: (file: string) => number): SizeReport {
  const entry = Object.keys(manifest).find((k) => manifest[k]!.isEntry);
  if (!entry) throw new Error("the Vite manifest has no entry");
  const first = new Set<string>();
  const walk = (key: string) => {
    if (first.has(key)) return;
    first.add(key);
    for (const i of manifest[key]?.imports ?? []) walk(i);
  };
  walk(entry);
  const js = (k: string) => manifest[k]!.file.endsWith(".js");
  const kb = (keys: string[]) => keys.filter(js).reduce((sum, k) => sum + gzipKb(manifest[k]!.file), 0);
  const lazy = Object.keys(manifest).filter((k) => js(k) && !first.has(k));
  return {
    firstLoadKb: kb([...first]),
    largestLazyKb: Math.max(0, ...lazy.map((k) => kb([k]))),
    allKb: kb(Object.keys(manifest)),
  };
}

export function overBudget(r: SizeReport): string[] {
  const out: string[] = [];
  if (r.firstLoadKb > BUDGET_KB.landing) out.push(`landing first load ${r.firstLoadKb.toFixed(1)} kB > ${BUDGET_KB.landing} kB`);
  if (r.firstLoadKb + r.largestLazyKb > BUDGET_KB.otherRoute) out.push(`a route's first load ${(r.firstLoadKb + r.largestLazyKb).toFixed(1)} kB > ${BUDGET_KB.otherRoute} kB`);
  if (r.allKb > BUDGET_KB.all) out.push(`all JS ${r.allKb.toFixed(1)} kB > ${BUDGET_KB.all} kB`);
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dist = fileURLToPath(new URL("../../dist/web/", import.meta.url));
  const manifest = JSON.parse(readFileSync(join(dist, ".vite", "manifest.json"), "utf8")) as Manifest;
  const r = sizeReport(manifest, (file) => gzipSync(readFileSync(join(dist, file)), { level: 9 }).length / 1000);
  console.log(`web:size first load ${r.firstLoadKb.toFixed(1)} kB, largest lazy chunk ${r.largestLazyKb.toFixed(1)} kB, all JS ${r.allKb.toFixed(1)} kB (gzip)`);
  const over = overBudget(r);
  if (over.length) {
    console.error(over.join("\n"));
    process.exit(1);
  }
}
```

- [ ] **Step 4: Run the unit tests to verify they pass (the CI test still fails until Step 6)**

Run: `npx vitest run test/web/e2e-world.test.ts web/test/check-size.test.ts`
Expected: PASS (2 + 2).

- [ ] **Step 5: Write the e2e server, the Playwright config and the specs**

`scripts/e2e-server.ts`:
```ts
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../src/config.js";
import { CampaignCoordinator } from "../src/coordination/campaign.js";
import { EventStore } from "../src/coordination/events.js";
import { recoverCampaigns } from "../src/coordination/recovery.js";
import { openDb } from "../src/domain/db.js";
import { Repo } from "../src/domain/repo.js";
import { FakeLlm } from "../src/llm/fake.js";
import { createLogger } from "../src/observability/log.js";
import { buildServer } from "../src/server.js";
import { DEMO_RUN_INPUT } from "../src/sim/demo-run.js";
import { FakeDialer } from "../src/telephony/fake-dialer.js";
import { toApproveResult } from "../src/web/approve.js";
import { buildE2eWorld, continuingClock } from "./e2e-world.js";

// npm run e2e:server — the server Playwright and Lighthouse run against (Task 17).
// A throwaway SIM database, a real campaign coordinator, the built web app. No network, no keys, nothing paid.
const port = Number(process.env.E2E_PORT ?? 4173);
const dir = mkdtempSync(join(tmpdir(), "covered-e2e-"));
const db = openDb(join(dir, "e2e.db"));
const world = await buildE2eWorld(db);

const last = db.prepare("SELECT MAX(at) AS at FROM events").get() as { at: string };
const clock = continuingClock(last.at);
const log = createLogger(process.env.E2E_LOG ?? "warn");
const events = new EventStore(db, (err) => log.error({ err }, "event listener failed"));
// Nobody answers a live dial here: the e2e world only books through approvals.
const dialer = new FakeDialer({ clock, script: () => ({ kind: "no_answer" }) });
const coordinator = new CampaignCoordinator({ db, events, dialer, clock, tz: DEMO_RUN_INPUT.tz ?? "America/New_York", playedByAi: () => true });
await recoverCampaigns({ db, coordinator });

const app = await buildServer({
  config: loadConfig({ DEMO_SANDBOX_ID: "demo", VALIDATE_TWILIO_SIGNATURE: "false" }), repo: new Repo(db), llm: new FakeLlm([]), log,
  events, now: () => clock.now(),
  approve: async (campaignId) => toApproveResult(await coordinator.approve({ campaignId })),
});
await app.listen({ port, host: "127.0.0.1" });
console.log(`e2e server on http://127.0.0.1:${port} ${JSON.stringify(world)}`);

const stop = async () => {
  coordinator.stop();
  await app.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
```

`web/playwright.config.ts`:
```ts
import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 4173);

// npm run e2e — against scripts/e2e-server.ts (a SIM database and the built app); run `npm run build` first.
export default defineConfig({
  testDir: "e2e",
  outputDir: "../test-results",
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 30_000,
  reporter: [["list"], ["html", { outputFolder: "../playwright-report", open: "never" }]],
  use: { baseURL: `http://127.0.0.1:${port}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npx tsx scripts/e2e-server.ts",
    cwd: "..",
    url: `http://127.0.0.1:${port}/api/status`,
    reuseExistingServer: false,
    timeout: 90_000,
    env: { E2E_PORT: String(port) },
  },
});
```

`web/e2e/world.ts`:
```ts
import type { APIRequestContext, Page } from "@playwright/test";
import { expect } from "@playwright/test";
import type { CampaignListResponse } from "@shared/api";

/** The e2e world's campaigns (scripts/e2e-world.ts), found by shift: ids are generated per run. */
export const SHIFT = {
  filled: "sh_lan_1",
  escalated: "sh_lan_2",
  holdPointer: "sh_chloe_rossi",
  holdEnter: "sh_haddad_1",
  holdStays: "sh_kowalski_1",
} as const;

export async function campaignOf(request: APIRequestContext, which: keyof typeof SHIFT): Promise<string> {
  const list = (await (await request.get("/api/campaigns")).json()) as CampaignListResponse;
  const c = list.campaigns.find((x) => x.shiftId === SHIFT[which]);
  if (!c) throw new Error(`no e2e campaign for ${which}`);
  return c.campaignId;
}

/** Waits until a page shows its real content, not a skeleton. */
export async function ready(page: Page, path: string): Promise<void> {
  if (path.startsWith("/board/")) {
    await expect(page.getByRole("region", { name: "Shift" }).getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText("Live", { exact: true })).toBeVisible();
  } else if (path === "/status") {
    await expect(page.getByText("Version", { exact: true })).toBeVisible();
  } else if (path.endsWith("/replay")) {
    await expect(page.getByRole("slider", { name: "Position in the run" })).toBeVisible();
  } else {
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  }
  await page.evaluate(() => document.fonts.ready);
}
```

`web/e2e/pages.ts`:
```ts
import type { APIRequestContext } from "@playwright/test";
import { campaignOf } from "./world";

/** Every route and main state the gates read (axe, screenshots). Campaigns that the hold tests book are left out. */
export async function gatePages(request: APIRequestContext): Promise<{ name: string; path: string }[]> {
  return [
    { name: "landing", path: "/" },
    { name: "status", path: "/status" },
    { name: "replay", path: "/campaigns/cmp_demo_run/replay" },
    { name: "board-filled", path: `/board/${await campaignOf(request, "filled")}` },
    { name: "board-held", path: `/board/${await campaignOf(request, "holdStays")}` },
    { name: "board-escalated", path: `/board/${await campaignOf(request, "escalated")}` },
    { name: "board-missing", path: "/board/cmp_nobody" },
    { name: "not-found", path: "/no-such-page" },
  ];
}
```

`web/e2e/board.spec.ts`:
```ts
import { expect, test } from "@playwright/test";
import { campaignOf, ready } from "./world";

test("the filled Board comes from the stream, and a reload shows the same Board", async ({ page, request }) => {
  const id = await campaignOf(request, "filled");
  await page.goto(`/board/${id}`);
  await ready(page, `/board/${id}`);
  await expect(page.getByRole("heading", { name: "Booked: Minh for Mrs. Alvarez" })).toBeVisible();
  await expect(page.locator("[data-frozen='true']")).toHaveText(/^Covered in\s*0:\d\d$/);
  const before = await page.locator("main").innerText();
  await page.reload();
  await ready(page, `/board/${id}`);
  expect(await page.locator("main").innerText()).toBe(before);
});

test("the escalated Board shows the escalation and who was excluded", async ({ page, request }) => {
  const id = await campaignOf(request, "escalated");
  await page.goto(`/board/${id}`);
  await ready(page, `/board/${id}`);
  await expect(page.getByRole("region", { name: "Escalation" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Calls" })).toBeAttached();
});

test("a booking made in one tab reaches another tab's Board over the stream", async ({ page, context, request }) => {
  const id = await campaignOf(request, "holdPointer");
  await page.goto(`/board/${id}`);
  await ready(page, `/board/${id}`);
  const other = await context.newPage();
  await other.goto(`/board/${id}`);
  await ready(other, `/board/${id}`);

  const hold = other.getByRole("button", { name: /^Hold to confirm / });
  const name = (await hold.innerText()).replace("Hold to confirm ", "");
  await hold.hover();
  await other.mouse.down();
  await expect(other.locator("[data-phase='holding']")).toBeVisible();
  await other.waitForTimeout(800);
  await other.mouse.up();
  const done = other.getByRole("status").filter({ hasText: "booking bk_" });
  await expect(done).toHaveText(/^Booked \w+, booking bk_\S+ at \d{1,2}:\d\d:\d\d\s[ap]\.m\.$/);
  await expect(done).toContainText(`Booked ${name},`);

  // The watching tab never reloaded: the receipt arrived as stream deltas.
  await expect(page.getByRole("heading", { name: new RegExp(`^Booked: ${name} for `) })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Hold to confirm / })).toHaveCount(0);
});
```

`web/e2e/hold.spec.ts`:
```ts
import { expect, test } from "@playwright/test";
import { campaignOf, ready } from "./world";

test("a plain click and a short press book nothing", async ({ page, request }) => {
  const id = await campaignOf(request, "holdStays");
  const approvals: string[] = [];
  page.on("request", (r) => { if (r.url().endsWith("/approve")) approvals.push(r.url()); });
  await page.goto(`/board/${id}`);
  await ready(page, `/board/${id}`);
  const hold = page.getByRole("button", { name: /^Hold to confirm / });

  await hold.click();
  await hold.hover();
  await page.mouse.down();
  await page.waitForTimeout(200);
  await page.mouse.up();
  await expect(page.getByText("Hold a little longer to confirm.")).toBeVisible();
  await page.waitForTimeout(500);
  expect(approvals).toEqual([]);
  const board = await (await request.get(`/api/campaigns/${id}`)).json();
  expect(board.status).toBe("PENDING_APPROVAL");
});

test("Enter confirms at once, and done shows the booking id and time", async ({ page, request }) => {
  const id = await campaignOf(request, "holdEnter");
  await page.goto(`/board/${id}`);
  await ready(page, `/board/${id}`);
  const hold = page.getByRole("button", { name: /^Hold to confirm / });
  const name = (await hold.innerText()).replace("Hold to confirm ", "");
  await hold.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-phase='done']")).toBeVisible();
  const done = page.locator("[data-phase='done'] [role='status']");
  await expect(done).toHaveText(/^Booked \w+, booking bk_\S+ at \d{1,2}:\d\d:\d\d\s[ap]\.m\.$/);
  await expect(done).toContainText(`Booked ${name},`);
  await expect(page.getByRole("heading", { name: new RegExp(`^Booked: ${name} for `) })).toBeVisible();
  const board = await (await request.get(`/api/campaigns/${id}`)).json();
  expect(board.status).toBe("FILLED");
});
```

`web/e2e/keyboard.spec.ts`:
```ts
import { expect, test } from "@playwright/test";
import { campaignOf, ready } from "./world";

/** Tabs through the page and returns, for each stop, what it is and whether a focus ring is drawn. */
async function tabStops(page: import("@playwright/test").Page, max = 40) {
  const stops: { what: string; ring: boolean }[] = [];
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    const stop = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const cs = getComputedStyle(el);
      const ring = (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2) || cs.boxShadow !== "none";
      return { what: `${el.tagName.toLowerCase()} ${el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 40) ?? ""}`, ring };
    });
    if (!stop || (stops.length > 0 && stop.what === stops[0]!.what)) break;
    stops.push(stop);
  }
  return stops;
}

test("the landing starts with a skip link, and every tab stop draws a focus ring", async ({ page }) => {
  await page.goto("/");
  await ready(page, "/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();

  await page.goto("/");
  const stops = await tabStops(page);
  expect(stops.length).toBeGreaterThan(4);
  expect(stops.filter((s) => !s.ring)).toEqual([]);
});

test("the Board's tab stops draw focus rings, and the hold control is reachable", async ({ page, request }) => {
  const id = await campaignOf(request, "holdStays");
  await page.goto(`/board/${id}`);
  await ready(page, `/board/${id}`);
  const stops = await tabStops(page);
  expect(stops.filter((s) => !s.ring)).toEqual([]);
  expect(stops.some((s) => s.what.startsWith("button Hold to confirm"))).toBe(true);
});

test("the replay is driven from the keyboard", async ({ page }) => {
  await page.goto("/campaigns/cmp_demo_run/replay");
  await ready(page, "/campaigns/cmp_demo_run/replay");
  const slider = page.getByRole("slider", { name: "Position in the run" });
  await slider.focus();
  await page.keyboard.press("Home");
  await expect(slider).toHaveAttribute("aria-valuetext", /^0:00 of /);
  await page.keyboard.press("ArrowRight");
  await expect(slider).toHaveAttribute("aria-valuetext", /^0:01 of /);
  await page.keyboard.press("End");
  await expect(page.getByRole("heading", { name: "Booked: Minh for Mrs. Alvarez" })).toBeVisible();
});
```

`web/e2e/motion.spec.ts`:
```ts
import { expect, test, type Page } from "@playwright/test";
import { ready } from "./world";

const REPLAY = "/campaigns/cmp_demo_run/replay";

/** Plays the recorded run's last seconds so the Snap fires; returns the longest Snap animation and the longest of any kind. */
async function animationsAtTheSnap(page: Page): Promise<{ snap: number; any: number }> {
  await page.goto(REPLAY);
  await ready(page, REPLAY);
  await page.evaluate(() => {
    const w = window as unknown as { __longest: { snap: number; any: number } };
    w.__longest = { snap: 0, any: 0 };
    const watch = () => {
      for (const a of document.getAnimations()) {
        const d = Number(a.effect?.getComputedTiming().duration ?? 0);
        const name = a instanceof CSSAnimation ? a.animationName : "";
        // Infinite ambient pulses (the open gap) mean a state, not the Snap: they are measured separately below.
        if (Number.isFinite(d) && a.effect?.getComputedTiming().iterations === 1) w.__longest.any = Math.max(w.__longest.any, d);
        if (name.includes("snap")) w.__longest.snap = Math.max(w.__longest.snap, d);
      }
      requestAnimationFrame(watch);
    };
    watch();
  });
  const slider = page.getByRole("slider", { name: "Position in the run" });
  await slider.focus();
  await page.keyboard.press("End");
  for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowLeft");
  await page.getByRole("button", { name: "Play" }).click();
  await expect(page.getByRole("heading", { name: "Booked: Minh for Mrs. Alvarez" })).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1500);
  return page.evaluate(() => (window as unknown as { __longest: { snap: number; any: number } }).__longest);
}

test("with motion allowed, the Snap runs once for about 1.2 s", async ({ page }) => {
  const { snap } = await animationsAtTheSnap(page);
  expect(snap).toBe(1200);
});

test("with reduced motion, every animation is a crossfade of 120 ms or less and the words still change", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { snap, any } = await animationsAtTheSnap(page);
  expect(snap).toBe(0);
  expect(any).toBeGreaterThan(0);
  expect(any).toBeLessThanOrEqual(120);
  await expect(page.locator("[data-frozen='true']")).toHaveText(/^Covered in\s*0:18$/);
  const infinite = await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations === Infinity).length);
  expect(infinite).toBe(0);
});

test("with reduced motion, the landing shows the run's last frame and every event, without playing", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await ready(page, "/");
  const durations = await page.evaluate(() => document.getAnimations().map((a) => Number(a.effect?.getComputedTiming().duration ?? 0)));
  expect(durations.filter((d) => d > 120)).toEqual([]);
  await expect(page.getByText("Every event in this run")).toBeVisible();
});
```

`web/e2e/no-js.spec.ts`:
```ts
import { expect, test } from "@playwright/test";

test.use({ javaScriptEnabled: false });

test("the landing reads whole without JavaScript", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Call in sick. Go back to bed." })).toBeVisible();
  await expect(page.getByText("Simulated run", { exact: false }).first()).toBeVisible();
  for (const n of ["01", "02", "03", "04", "05", "06"]) await expect(page.getByText(new RegExp(`^${n} `)).first()).toBeVisible();
  await expect(page.getByText("Built on Twilio ConversationRelay", { exact: false })).toBeVisible();
});
```

`web/e2e/axe.spec.ts`:
```ts
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { gatePages } from "./pages";
import { ready } from "./world";

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test("every route and main state is axe-clean (WCAG 2.2 AA)", async ({ page, request }) => {
  // Reduced motion: axe reads the final frame, not a colour halfway through a transition.
  await page.emulateMedia({ reducedMotion: "reduce" });
  const found: string[] = [];
  for (const { name, path } of await gatePages(request)) {
    await page.goto(path);
    if (name === "board-missing" || name === "not-found") await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    else await ready(page, path);
    const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    for (const v of violations) found.push(`${name}: ${v.id} (${v.nodes.length}) ${v.nodes[0]?.target.join(" ")}`);
  }
  expect(found).toEqual([]);
});

test("the hold control's states stay axe-clean (short press, done)", async ({ page, request }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { path } = (await gatePages(request)).find((p) => p.name === "board-held")!;
  await page.goto(path);
  await ready(page, path);
  const hold = page.getByRole("button", { name: /^Hold to confirm / });
  await hold.hover();
  await page.mouse.down();
  await page.waitForTimeout(150);
  await page.mouse.up();
  await expect(page.getByText("Hold a little longer to confirm.")).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
});
```

`web/e2e/screens.spec.ts`:
```ts
import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { gatePages } from "./pages";
import { ready } from "./world";

// The premium-product-ui review matrix: every gate page at four widths, written to reports/ui-review/screens
// for the three-lens review (and uploaded by CI). The test fails on horizontal scroll or clipped text, not on pixels.
const WIDTHS = [[1920, 1080], [1440, 900], [768, 1024], [390, 844]] as const;
const OUT = join(process.cwd(), "reports", "ui-review", "screens");

for (const [width, height] of WIDTHS) {
  test(`screens at ${width}px`, async ({ page, request }) => {
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const problems: string[] = [];
    for (const { name, path } of await gatePages(request)) {
      await page.goto(path);
      if (name === "board-missing" || name === "not-found") await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      else await ready(page, path);
      const overflow = await page.evaluate(() => {
        const out: string[] = [];
        if (document.documentElement.scrollWidth > window.innerWidth) out.push(`page scrolls sideways (${document.documentElement.scrollWidth}px)`);
        for (const el of document.querySelectorAll<HTMLElement>("h1, h2, h3, p, li, dd, dt, button, a")) {
          const cs = getComputedStyle(el);
          if (cs.overflowX === "visible" || el.closest("[aria-hidden='true'], .sr-only")) continue;
          if (el.scrollWidth > el.clientWidth + 1 && cs.textOverflow !== "ellipsis") out.push(`clipped: ${el.tagName.toLowerCase()} "${el.textContent?.trim().slice(0, 30)}"`);
        }
        return out;
      });
      problems.push(...overflow.map((o) => `${name}@${width}: ${o}`));
      await page.screenshot({ path: join(OUT, `${name}-${width}.png`), fullPage: true });
    }
    expect(problems).toEqual([]);
  });
}
```

`web/lighthouserc.json`:
```json
{
  "ci": {
    "collect": {
      "startServerCommand": "npx tsx scripts/e2e-server.ts",
      "startServerReadyPattern": "e2e server on",
      "startServerReadyTimeout": 90000,
      "url": [
        "http://127.0.0.1:4173/",
        "http://127.0.0.1:4173/status",
        "http://127.0.0.1:4173/campaigns/cmp_demo_run/replay"
      ],
      "numberOfRuns": 3,
      "settings": { "chromeFlags": "--headless=new --no-sandbox" }
    },
    "assert": {
      "aggregationMethod": "median-run",
      "assertMatrix": [
        {
          "matchingUrlPattern": "4173/$",
          "assertions": {
            "categories:performance": ["error", { "minScore": 0.95 }],
            "categories:accessibility": ["error", { "minScore": 1 }],
            "categories:best-practices": ["error", { "minScore": 1 }],
            "categories:seo": ["error", { "minScore": 1 }],
            "cumulative-layout-shift": ["error", { "maxNumericValue": 0 }]
          }
        },
        {
          "matchingUrlPattern": "4173/(status|campaigns/cmp_demo_run/replay)$",
          "assertions": {
            "categories:accessibility": ["error", { "minScore": 1 }],
            "categories:best-practices": ["error", { "minScore": 1 }],
            "cumulative-layout-shift": ["error", { "maxNumericValue": 0.1 }]
          }
        }
      ]
    },
    "upload": { "target": "filesystem", "outputDir": "reports/lighthouse" }
  }
}
```

- [ ] **Step 6: Wire the scripts and CI**

Modify `package.json` — find:
```json
    "web:record-run": "tsx scripts/record-run.ts",
```
replace with:
```json
    "web:record-run": "tsx scripts/record-run.ts",
    "web:size": "tsx web/scripts/check-size.ts",
    "e2e": "playwright test -c web/playwright.config.ts",
    "e2e:server": "tsx scripts/e2e-server.ts",
    "lhci": "lhci autorun --config=web/lighthouserc.json",
```

Modify `.github/workflows/ci.yml` — find:
```yaml
      - run: npm run build
```
replace with:
```yaml
      - run: npm run build
      - run: npm run web:size
      - run: npx playwright install --with-deps chromium
      - run: npm run e2e
      - run: npm run lhci
      - name: Keep the UI review screens and reports
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: ui-review
          path: |
            reports/
            playwright-report/
          if-no-files-found: ignore
```

Append to `.gitignore`:
```
reports/
```

(`ubuntu-latest` ships Google Chrome, which Lighthouse CI finds by itself. On a machine without Chrome, point `CHROME_PATH` at Playwright's Chromium: `npx playwright install chromium` prints where it lives.)

- [ ] **Step 7: Run every gate**

Run: `npm test && npm run typecheck`
Expected: all pass (the CI test now passes).

Run: `npm run build && npm run web:size`
Expected: `web:size first load 90.7 kB, largest lazy chunk 0.0 kB, all JS 90.7 kB (gzip)` or close to it; exit 0.

Run: `npm run e2e`
Expected: `18 passed`. The screenshots are in `reports/ui-review/screens/` (8 pages × 4 widths).

Run: `npm run lhci`
Expected: every assertion passes; reports in `reports/lighthouse/`.

- [ ] **Step 8: The three-lens screen review (premium-product-ui §8)**

Open the 32 screenshots in `reports/ui-review/screens/` and read them through three lenses: the scheduler at 5 a.m. (can I tell in two seconds whether the shift is covered, who is on it, and what I must do?), the judge (does every number come from the run, is every simulated thing labelled, is there anything decorative that means nothing?), and the craftsperson (alignment to the 4 px grid, one type voice per job, no orphaned words in headings, the hold control the most important control on the held Board). Write each finding with its file and fix it in the component's owning task file, then rerun `npm run e2e`. Findings that are judgement calls go to the PR description, not into code.

- [ ] **Step 9: Commit**

```bash
git add scripts/e2e-world.ts scripts/e2e-server.ts web/playwright.config.ts web/e2e web/scripts/check-size.ts web/lighthouserc.json test/web/e2e-world.test.ts web/test/check-size.test.ts test/ops/deploy-files.test.ts package.json .github/workflows/ci.yml .gitignore
git commit -m "test(web): e2e SIM server, Playwright, axe, screens, size and Lighthouse gates in CI

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Self-review

- **Spec coverage.** §2.4 brand, type and voices: Tasks 2, 3, 8. §2.1 roster gap with eight drawn states: Task 9. §2.2 hold to confirm with its phases and input rules: Task 12, e2e in Task 17. §3.0 landing (night street from recorded events, sections 01–06, honest SIM labels, navy footer, live line only with a real value): Tasks 7, 14, 15, 16. §3.1 Board (timer that freezes, 25/50/25 layout, four layouts, the Snap, reload parity): Tasks 10, 11, e2e in Task 17. §3.5 replay: Task 13. §3.6 `/status`: Task 16. §6.2 one reducer for live, reload and replay: Tasks 5, 11, 13, 14 import `foldEvents`/`boardAt` unchanged. §9.3 web gates (contrast, axe, keyboard, reduced motion, screenshots, Lighthouse, size): Tasks 2, 17. Out of scope by instruction and left out: Try it, the rules page, the morning report, the call log detail, the tests page, Turnstile, generated illustrations, any Twilio or paid service.
- **Review Focus** tests live in their owning tasks: reconnect (5, 11), hostile text (8, 10), double confirmation (12, and the two-tab e2e in 17), malformed ids and paths (4, 6), clock skew (11).
- **Type consistency.** Every name in an Interfaces block is the name the code uses; the response types live once in `src/shared/api.ts`; the engine's types are imported, never redefined. Checked by extracting every task, in order, into a copy of the engine at its last task and running `npm run typecheck` (clean).
- **No placeholders.** Every step has the complete code or the exact command and expected output; generated files (fonts, the recorded run) are produced by commands in their tasks, never typed.
- **What was verified in a scratch copy** (the engine plan implemented from its own text, then this plan's 17 tasks extracted mechanically from this file onto it): `npm test` 81 files / 494 tests, `npm run typecheck`, `npm run build` (client, SSR, prerender), `npm run web:size` (89.8 kB gzip first load), `npm run e2e` 18/18 in Chromium, Lighthouse 13.6 on `/` with Edge headless (Performance 1.0, Accessibility 1, Best Practices 1, SEO 1, CLS 0, TBT 14 ms). Not verified: `npm run lhci` end to end (Lighthouse's trace recording fails with `NO_NAVSTART` on Playwright's Chromium 159 on the Windows development machine; GitHub's Ubuntu runners use their installed Chrome), the GitHub Actions workflow itself, and the Docker build.

## Definition of done

- `npm test`, `npm run typecheck`, `npm run build`, `npm run web:size`, `npm run e2e` and `npm run lhci` pass locally and in CI.
- The 32 screenshots in the CI artifact `ui-review` have been read through the three lenses of Task 17 Step 8, with findings fixed or listed in the PR.
- No file outside `web/`, `src/shared/`, `src/web/`, `src/sim/demo-run.ts`, `scripts/`, `test/` and the listed config files changed; no runtime dependency was added.

## Execution handoff

Execute with superpowers:subagent-driven-development, one task per subagent, in order (Tasks 1–17; each depends on the ones before it). Give each subagent this plan's Global Constraints, Review Focus and Rulings plus its own task. A task is done when its expected outputs match and its commit exists. Stop and ask if a step's expected output differs in a way the task does not explain, especially in Tasks 5 (stream), 12 (approval) and 17 (gates).
