# Concept C: "The proof: what every run leaves behind"

Engine: Hallmark v2.0.0, headless (the four answers come from `../BRIEF.md`).

## Kind
- Software (`try` job: Try it is the action), genre `modern-minimal`.
- Light. Health and family trade, the second reader is an older client's family: warm daylight paper, one calm green, no alarm colours.

## The deal
`theme.mjs deal --genre modern-minimal --prompt "AI phone line that covers a sick caregiver's shift"` (seed `phone-line-covers-sick-311b·5fa842a7·2026-12-17·r0`):
1. **Dose** (light, grotesk, pharmacy green 160): taken.
2. Console (dark, amber for a person): skipped, amber sits within 30° of Atropyle's gold and the page wants light.
3. Cobalt (light, electric cobalt): skipped, repeats Standing's blue family.

Sibling plans (`../a`, `../b`) did not exist when the deal was taken. On the final check, `../a/PLAN.md` (written 52 s before this file) took mint `#a1ffcb` (OKLCH hue 159), the same family as Dose's green (hue 160). Rerolls 1 to 3 offered only dark themes or accents in the gold, blue, tangerine, violet or green families, so Dose stays and its one accent is retuned to moss, OKLCH hue 126 (34° from A's mint, 52° from Atropyle's gold, 82° from B's teal at 208).

- Palette: warm morning paper `oklch(97.6% 0.011 88)` with fibre grain, green-black ink `oklch(21% 0.025 140)`, one moss green `oklch(50% 0.125 126)` for every signal (retuned from Dose's hue 160), a pale leaf tint for "checked", pale translucent plastic tints for trays. Grey (never red or amber) for no / missed.
- Type: Schibsted Grotesk 700 (display) over Instrument Sans 400/500 (body, labels); DM Mono for times, ids, latency and code only. All three self-hosted (`fonts/`).
- Radii: 10px controls, 14px surfaces, 999 tags.

## The draw
`theme.mjs draw --material product --job try --theme dose` (draw `fe90f1`):
- Shape: Narrative Workflow (numbered stages in the headings).
- Hero: Stage (text on five columns, the receipt on seven).
- Nav: a banner over a bar that retracts on scroll. Footer: a letter close.
- Leave out: Grid and Steps. Build: a before and after first; promises as named moments in a Switcher; the platforms and what it needs; close on Try it beside one last screen.

## Signature and moments
- Signature: the receipt of a simulated run, built live in HTML on a plastic tray: steps with timestamps from the recorded run (`web/src/runs/demo-run.json`), Minh's transcript, the tool call, and beside it two real-call labels (2026-12-13, 2026-12-17).
- Moment 1 (hero, once): Minh's yes ripples to whoever else reads the log: the Board, Sofia's message, Lan's callback tick in turn (not a stamp, not lines landing).
- Moment 2 (promises): a Switcher where each promise shows the call or Board line next to the real test that enforces it (file, test name, assertion).
- Reduced motion or no script: end states, nothing moves.

## Sections
1. Hero (Stage): "Every call-out leaves a receipt." Try it primary, GitHub secondary. Receipt + real-call labels.
2. 1. Three phones at once (Split): before and after, beside a lane chart of the simulated run's three calls on a real time axis.
3. 2. Your rules choose who (Index): who was called, held for your OK and not called, each with the reason the engine wrote; the rule Covered suggested after Rosa's no, off until turned on.
4. 3. Each promise, tested (Switcher): two yeses, a voicemail, over the spend ceiling, before the data; each with its real test.
5. 4. One log behind every screen (Showcase): ConversationRelay, Calls API + async AMD, Claude tools, the coordinator, the event log, one fold to Board, replay and receipt; the stack row.
6. What is real today (Rows): dated evidence with builds and links; the limits line.
7. Take the call yourself (tray close): what you will hear as Minh, what to try, the real limits, the actions.
8. Footer (letter close).

## Honesty
Every example name reads as example data under a "Simulated run" label. Real figures only from the brief. No customers, logos or quotes.
