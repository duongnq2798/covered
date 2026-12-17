# Covered, concept A: the call itself, the caregiver's side

kind: software / software / software (page type / site-kind / kind), radius soft, lang en

deal: hero `split` (deal.mjs --type software --has ui); palette `white-mint-tiles` (white #ffffff, surface #f3f3f3, ink #232323, accent mint #a1ffcb; the action is the ink): a white ground keeps the call screen the brightest, most legible thing on the page, and the one mint is kept for the state a caregiver waits for on a call, booked; pairing `plex` (IBM Plex Sans + IBM Plex Mono); nav `nav-mega`; footer `footer-statement`; close `close-word`; rhythm `space`; buttons `arrow`; mark `arc`; lit ground `sage`; CSS grounds `bg-dots` on #promises, `bg-dusk` on #callout (pick.mjs --effect); the one effect `fluted-glass` in the hero frame behind the call window (effects.mjs --slots hero); card grounds `silk-folds`, still, one seed per panel; moments `word-highlight` (#callout) and `counter-rolls` (#proof).

Re-deals, with reasons:
- palette: the first deal gave `blue-black-cornflower` (accent #5ab9fc, hue 205), inside Standing's blue family (#1A4BE0, hue 225, within 30 degrees): dealt again, first palette `white-mint-tiles` (hue about 147; clear of Atropyle gold, Standing blue, Ledgerline tangerine and Covered's live orange).
- type: the second deal's first pairing `urbanist` ships no Vietnamese glyphs (Google serves latin and latin-ext only), and #callout sets Lan's Vietnamese at h2 size; its next pairings were `host` (Standing's display face) and `funnel` (no Vietnamese). Dealt again: `host` (skipped, Standing), `funnel`, `instrument` (no Vietnamese); dealt again: `host` (skipped), then `plex`, whose Sans and Mono both carry the Vietnamese subset. Taken.
- moments: the first deal gave `counter-rolls` + `iris-opens`; `iris-opens` is Standing's moment, so dealt again (`liquid-type`, `word-highlight`). Kept `counter-rolls` from the first deal (no clash) and took `word-highlight`; `liquid-type` (a headline rippling under the pointer) has nothing to carry on a page about trust on the phone.
- grounds: none redealt. Hero id `split`, accent family mint and display face IBM Plex Sans differ from Atropyle, Standing, Ledgerline and Covered's live look.

voice card: technical-dry with proof (copy-registers 2), one move from 11 (the product as the subject)
- Pairs: exact, not cold; sure, not loud
- Person: "you" for the agency, "Covered" as the subject of feature lines; caregivers named only as the run names them
- Sentences 8 to 16 words; the call's own lines quoted word for word from the product (src/conversation/lane-lines.ts, web/src/runs/demo-run.json)
- House words: call-out, shift, caregiver, replacement, the first yes, simulated run, real call
- Never: virtue words, invented figures, customers or quotes; "first" or "only"

Sections (screens at 1440; tablet / phone where they differ):
1. hero (1). `split`: h1 "Sick-call phone line for home-care agencies"; notice line with the 2026-12-17 real-phone fact (filled 40 s after the call-out started); lead on what happens; buttons Take the call yourself / See a morning, start to finish. Picture (object: the app-frame) = Covered's call to Minh as a live call screen: header (Covered, AI scheduling line, timer, "Said it's an AI"), the shift card (Thu 8:00 a.m. to 12:00 p.m., 4 hours, Mrs. Alvarez, address locked until booked, now unlocked: Pine Street), the transcript (offer, "How long is the visit?", answer, "Yes, I can take it.", "You're booked."), the end state Booked; chip "Simulated run". Effect: fluted-glass on the frame (the page's one live ground, pause disc). Entrance: the h1 line by line, then lead and buttons, the window settles.
2. #promises (2, `.g2`; bg-dots). Bento of five caregiver guarantees (use: the UI of each promise). Wide: says it is an AI in its first sentence (voice fragment, the group's one loop: the opening line). Small: the address only after the booking (custom shift card, before/after), a voicemail names no one (the real voicemail line, AMD verdict), the second yes hears a full closing line (chat, the real wrap-up line), rules are suggested and stay off (toggles, held still: nothing switches on by itself). Card grounds silk-folds, still.
3. #callout (1; 2 at 390; bg-dusk). Moment `word-highlight`: Lan's own words, in Vietnamese with the English gloss, light up word by word as they cross the screen (why: the caller's language is the point, read at her pace). Under it, the real call's turns as a transcript strip (picture: UI), chip "Real call, Dec 17, 2026, build 22e14fd": read-back confirmed, Covered's reply in Vietnamese, call-out started at 0:52, filled 40 s later.
4. #questions (1). FAQ, answers open: what Try it is, phone mode (access code, US/Canada, your number masked and erased), who the people are, what a voicemail hears, what it costs a run. Calm section between the two moments.
5. #proof (1). The real evidence list: first real call 2026-12-13 (dba2cc4, p50 651 ms, $0.31), the full real-phone flow 2026-12-17 (22e14fd), the test counts; moment `counter-rolls` on four brief figures (1,885 tests, 81 browser tests, 52 s, 40 s); real icons of the stack; the live links; the limits line (hackathon entry, one server, no customers yet; phone mode needs an access code, US or Canada).
6. footer.closing (1). `close-word`: "Take the call yourself", one line (about 90 seconds, no sign-up), the button, the name set across the wrap; `footer-statement` links and the legal row.

Motion: hero entrance (the name arrives, then what to do); fluted-glass drifts behind the call window (pause disc); voice loop in the wide promise card (the AI line is what a caregiver hears first); word-highlight (Lan's words read at her pace); counter-rolls (the real figures arrive once); hover layer on every link, button and linked card. Nothing else moves; reduced motion rests.

## Build notes (after the checks)
- #promises row 1 is a span-6 pair (the checker reads span-8 + span-4 as a split off the page's lines); row 2 stays three span-4 cards. Phone: two screens (.g2m), card bodies hidden, panels 156px.
- #callout's transcript strip has no box of its own (a box on the dusk ground read as a band); three columns under one rule.
- #proof and the footer split into two groups so a phone shows them as two screens; nav words match the section headings (Every call, Lan's call-out, Questions, Real phones).
- counter-rolls leaves WARNs (its clipped digit strips read as cut text); the gate holds them as WARN, no waiver needed.
- Gate: PASS on round 1.
