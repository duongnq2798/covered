# Vietnamese calls: live check on the VPS (2026-12-15)

Build `996980e` on the VPS, `DEMO_CALLER_LANGUAGE=vi-VN`, `LLM_MODEL=claude-sonnet-5-5`. Checked without any phone: `scripts/vi-live-check.mjs` runs inside `covered-app` and plays Twilio. It sends a signed inbound webhook from Lan's number, then opens the signed relay socket and types Lan's lines as speech results. Lan only asks about her schedule, so no call-out is reported and nobody is dialed. The script prints no number, token or code.

How to run it (from the repo):

```sh
scp scripts/vi-live-check.mjs ledgerline-vps:/tmp/ && ssh ledgerline-vps 'docker cp /tmp/vi-live-check.mjs covered-app:/app/ && rm /tmp/vi-live-check.mjs && docker exec -w /app covered-app node vi-live-check.mjs; docker exec -u 0 covered-app rm -f /app/vi-live-check.mjs'
```

## Result (2026-12-14 19:15 UTC)

The inbound TwiML for Lan:

| Attribute | Value |
|---|---|
| `language` | `vi-VN` |
| `ttsProvider` | `Google` |
| `voice` | `vi-VN-Chirp3-HD-Kore` |
| `transcriptionProvider` | `Google` |
| `welcomeGreeting` | Chào Lan, đây là Covered, tổng đài xếp lịch bằng AI của Northfield Home Care. Lan gọi về ca làm phải không? |

The conversation (typed, real Sonnet on the live server):

- Lan: "Em Lan đây. Em muốn hỏi ca làm sắp tới của em là mấy giờ, với ai vậy?"
- Covered: "Dạ Lan ơi, ca sắp tới của Lan là hôm nay, từ sáu giờ chiều đến mười giờ tối. Lan sẽ chăm ông Okafor ở đường Elm Avenue. Lan cần em giúp gì thêm về ca này không?"
  - The time is right: the shift starts 23:00 UTC, which is 6 p.m. in New York.
- Lan: "Dạ em biết rồi, em cảm ơn. Vậy thôi nha."
- Covered: "Dạ, cảm ơn Lan. Chúc Lan làm ca tốt nhé." It then called `end_call`, with the outcome "Caller asked about her upcoming shift (today 6-10 PM with Mr. Okafor, Elm Avenue). Info given. No call-out or changes."

After the check: 0 open campaigns, 0 open calls, and Lan's two shifts are unchanged. The test call stays in the demo sandbox's call list; the live run reseeds before it starts.

The script printed 5.1 s and 3.9 s per turn. These are not latency: it waits until 2.5 s pass with no new text, so each figure includes that wait.

## Not checked here

- Twilio's Google speech recognition hearing spoken Vietnamese, and the Kore voice on a real phone line. Those need a real call, tonight's live run. Scam Drill's voice spike (2026-12-15) checked the same provider and voice.
- The Vietnamese call-out on the live server. Reporting a call-out would dial the owner's phones. The scripted harness covered it on Sonnet before the deploy: one shift, two shifts, late, emergency.
- The Vietnamese callback leg on a real call. Unit tests cover the greeting, the news and the voice.
