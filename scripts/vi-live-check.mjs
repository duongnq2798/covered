// Live check of the Vietnamese inbound path on the VPS, run inside covered-app (node /tmp/vi-live-check.mjs, cwd /app).
// Plays Twilio: a signed inbound webhook from Lan's number, then the ConversationRelay socket with typed Vietnamese.
// Lan only asks about her schedule and says goodbye, so no call-out is reported and nobody is dialed.
// Prints no number, token or code.
import twilio from "twilio";
import WebSocket from "ws";

const token = process.env.TWILIO_AUTH_TOKEN;
const base = process.env.PUBLIC_BASE_URL.replace(/\/+$/, "");
const host = base.replace(/^https?:\/\//, "");
const callSid = `CAvicheck${Date.now()}`;

async function signedPost(path, params) {
  const sig = twilio.getExpectedTwilioSignature(token, `${base}${path}`, params);
  const res = await fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": sig }, body: new URLSearchParams(params) });
  return { status: res.status, body: await res.text() };
}

const inbound = await signedPost("/twiml/inbound", { CallSid: callSid, From: process.env.DEMO_CALLER_PHONE, To: process.env.TWILIO_PHONE_NUMBER });
const attr = (n) => new RegExp(`${n}="([^"]*)"`).exec(inbound.body)?.[1];
console.log("inbound status", inbound.status);
for (const n of ["language", "ttsProvider", "voice", "transcriptionProvider", "welcomeGreeting"]) console.log(`  ${n}: ${attr(n)}`);
const callId = /name="callId" value="([^"]+)"/.exec(inbound.body)?.[1];

const wsSig = twilio.getExpectedTwilioSignature(token, `wss://${host}/relay`, {});
const ws = new WebSocket(`wss://${host}/relay`, { headers: { "x-twilio-signature": wsSig } });
await new Promise((ok, bad) => { ws.once("open", ok); ws.once("error", bad); });
let heard = "";
let ended = null;
ws.on("message", (d) => {
  const m = JSON.parse(String(d));
  if (m.type === "text") heard += m.token;
  if (m.type === "end") ended = m.handoffData;
});
ws.send(JSON.stringify({ type: "setup", sessionId: `VX${callSid.slice(-8)}`, callSid, customParameters: { callId, role: "callout" } }));

const waitQuiet = async (maxMs = 25000) => {
  const t0 = Date.now(); let last = heard.length; let still = 0;
  while (Date.now() - t0 < maxMs && !ended) {
    await new Promise((r) => setTimeout(r, 250));
    if (heard.length === last && heard.length > 0) still += 250; else { still = 0; last = heard.length; }
    if (still >= 2500) break;
  }
};
for (const line of ["Em Lan đây. Em muốn hỏi ca làm sắp tới của em là mấy giờ, với ai vậy?", "Dạ em biết rồi, em cảm ơn. Vậy thôi nha."]) {
  heard = "";
  const t0 = Date.now();
  ws.send(JSON.stringify({ type: "prompt", voicePrompt: line, lang: "vi-VN", last: true }));
  await waitQuiet();
  console.log(`lan>   ${line}`);
  console.log(`agent> ${heard.trim()}  [${Date.now() - t0} ms]`);
  if (ended) break;
}
console.log("ended by agent:", ended ? JSON.parse(ended).reason ?? ended : "no");
ws.close();
const done = await signedPost(`/relay/ended?callId=${encodeURIComponent(callId)}`, { CallSid: callSid, SessionStatus: "completed" });
console.log("relay/ended status", done.status);
console.log("CALL_ID", callId);
