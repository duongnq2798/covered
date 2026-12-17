# Covered: landing page brief

## What is sold
Covered is a phone line for home-care agencies. When a caregiver calls in sick, a voice agent built on Twilio ConversationRelay and Claude takes the call, phones the best-matched replacements at the same time, books the first one who says yes, tells the client's family, and calls the caregiver back. A live Board shows every step, and every run ends in a receipt. Status: a hackathon entry (Twilio Voice AI Hackathon, Track 1), live on one server, open source under MIT. It is not sold to any agency yet and has no customers.

How it works:
- A caregiver (Lan) calls the agency's Twilio number and says she can't make her shift. Covered speaks her saved language (English or Vietnamese), reads the shift back and confirms it.
- Covered ranks every caregiver by the agency's rules (credentials, the client's language, overtime, quiet hours, drive time) and writes down why each one was called, held or skipped.
- It calls the best three at once through the Twilio Calls API with answering-machine detection. Each answered call is a real conversation: Minh can ask how long the visit is, offer to come late, or interrupt.
- The first yes books the shift with a compare-and-set. Every other live call hears one closing line, in full.
- Covered calls the caregiver back, tells the family who is coming, and writes a receipt: the steps, the transcript, and the latency measured on that run.

## Guarantees / rules (each real and tested)
1. **Two yeses can never both win.** The booking is a compare-and-set; the second yes is told, politely and in full, that the shift went to someone else.
2. **A machine never talks to the AI.** Nothing the other end says is acted on until answering-machine detection says it is a person. A voicemail gets a short message that names no client, caregiver or shift.
3. **Covered says it is an AI** at the start of every call.
4. **The address comes after the booking.** Covered gives the client's address only once the caregiver is booked.
5. **Nothing says covered before the data does.** The Board, the replay and the receipt all fold one event log with one function, so they cannot disagree. "Real call" appears only for runs whose source is live; simulated runs say "Simulated run" on every screen.
6. **The bill is bounded.** A daily spend ceiling, a per-campaign cap and at most 6 calls up at once. A wave that would pass the day's estimate is not dialed; the call-out goes to the scheduler instead.
7. **Rules are suggested, never switched on by themselves.** After a "no", Covered may suggest a rule ("Don't offer Rosa shifts 6:00 a.m.–12:00 p.m. until March 1, 2027"); it is not used until the agency turns it on.

## Who buys
- **Primary:** the scheduler or owner of a home-care agency. Their pain: a caregiver calls in sick at 5:40 a.m., a client needs help at 8:00, and someone dials replacements one by one, leaving voicemails.
- **Second reader:** the client and their family, who live with the outcome (someone arrives at 8:00, or no one does) without choosing how it was arranged. Also the caregivers, who get these calls.

## Main action
"Take the call yourself" (Try it: you play Minh, about 90 seconds, no sign-up). Secondary: "See a morning, start to finish" (the recorded simulated run). A third, small: "Watch the demo" (video, being added).

## Real evidence (use as-is, never invent more)
- Live site: https://77-216-230-5.sslip.io · Try it: https://77-216-230-5.sslip.io/try · recorded run: https://77-216-230-5.sslip.io/campaigns/cmp_demo_run/replay · service status: https://77-216-230-5.sslip.io/status
- Code: https://github.com/duongnq2798/covered (MIT)
- First real call, 2026-12-13 (Try it phone mode, build `dba2cc4`): Covered phoned the owner's own mobile, the owner answered as Minh and said yes, the shift was booked. Turn latency p50 651 ms over that call's 2 turns; the run's spend estimate $0.31.
- Full flow with real phones, 2026-12-17 (build `22e14fd`): Lan phoned in on a real mobile and reported sick in Vietnamese; Covered started the call-out 52 s into her call; Minh's real phone rang, he said yes, and the shift was filled 40 s after the call-out started. The other replacements had placeholder numbers, so their calls failed as expected. The run found two bugs, both fixed with tests.
- Tests: 1,885 unit and component tests pass (build `4c5bf99`, 2026-12-17); 81 end-to-end browser tests with axe (build `77b3975`).
- The recorded simulated run (example data, must be labelled "Simulated run"): Mrs. Alvarez, Thu 8:00 a.m.–12:00 p.m.; Lan can't make it; 16 can go, 8 can't under the agency's rules, 1 needs the scheduler's OK; Covered calls Minh, Grace and Rosa at once; Rosa: "Sorry, I can't. I can't do mornings now."; Grace's voicemail picks up; Minh: "Yes, I can take it."; covered in 0:18. Reasons people were not called: CPR expired Nov 30; can't be around a dog; already booked 8:00 a.m.–12:00 p.m.; inactive; not opted in to calls; quiet hours until 8:00 a.m.; Tuan would reach 42 hours (needs OK).
- Limits a visitor meets (real defaults): 3 Try it runs per address a day; a run lasts at most 5 minutes and 20 messages; a run stops after $0.75 of Claude usage; phone mode needs an access code given out privately, a US or Canada number and a tick saying it is your phone; your number is masked everywhere and erased when the run ends.
- Built with: Twilio ConversationRelay, Twilio Voice (Calls API, async AMD), Claude, Node.js and TypeScript, Fastify, SQLite, React 19 and Vite. Speech: Google for Vietnamese, Deepgram for English.

## Honesty rules (hard)
- No invented customers, logos, testimonials, user counts, revenue or "trusted by". No fake stats. Covered has no customers; do not imply any.
- "Northfield Home Care", Mrs. Alvarez, Lan, Minh, Rosa, Grace and the roster are example data from the simulated run. Any UI mock built from them reads as example data ("Simulated run" or "Example").
- Never say "first" or "only": other vendors sell parallel call-out filling to agencies.
- State "hackathon entry, one server, no customers yet" on a limits line, and "Simulated run" on any screen showing the recorded run. Phone mode: say it needs an access code and calls the US or Canada only. No scary banner.
- No violet or lavender (taste-skill rule).
- Real full-colour icons only for things really used (`icons.mjs`): Twilio, Anthropic/Claude, Node.js, TypeScript, React, SQLite, Google, Deepgram.
- Privacy is real and may be said: no trackers, no CDN, fonts self-hosted, one cookie only when staff sign in.

## Context for the concepts
- The live site today: warm paper `#FAF8F3`, sunrise orange `#C2410C` / `#F26B1D`, Geist + Instrument Serif italic, a product frame replaying the run in the hero. That orange sits in the accent family of Ledgerline (the last registry row), so the new concepts move away from it.
- The owner's bar: hiresyncly.site or better; earlier they liked writesonic.com's layout (take layout ideas, never its trust props).
- Trade: health and family care. Light, warm and calm usually wins trust here; the second reader is an older client and their family.

## Kind for taste-skill
- page type `software`, site-kind `software`, kind `software`
- radius `soft`
- Language: en
