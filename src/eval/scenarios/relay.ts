import type { ConversationItem } from "../../llm/types.js";
import type { FollowupKind } from "../../shared/events.js";
import type { Rule } from "../../rules/catalog.js";
import { startRelayRig } from "../relay-rig.js";
import type { Scenario } from "../scenario.js";

const AGENCY = "Northfield Home Care";
/** The wording each kind owns, written out (not imported) so a change to the product's lines fails here until it is deliberate. */
const QUESTION_VOICEMAIL = `Hi, this is Covered, the AI scheduling line for ${AGENCY}, with a question about a shift. Please call us back.`;
const UPDATE_VOICEMAIL = `Hi, this is Covered, the AI scheduling line for ${AGENCY}, with an update about a shift. Please call us back.`;
/** What no voicemail may carry (ruling 2): a client, a caregiver, a shift time or an address. */
const IDENTIFYING = /Alvarez|Pine|Minh|Grace|Rosa|\bLan\b|Sofia|\btoday\b|tomorrow|\d{1,2}(:\d\d)? ?[AP]M/i;
/** The only words that play when a leg connects, whatever the role (ruling I2): they reach a voicemail before AMD can tell. */
const GREETING = `Hi, this is Covered, the AI scheduling line for ${AGENCY}.`;
/** A spoken time ("8 a.m.") or the scheduler's name: never in the greeting either. */
const NAMES_A_TIME_OR_DANA = /\d{1,2}(:\d\d)? ?(a\.m\.|p\.m\.)|Dana/i;
/** TwiML attribute and element text as it is spoken. */
const unxml = (s: string) => s.replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

const said = (items: readonly ConversationItem[]) => {
  const r = [...items].reverse().find((i) => i.kind === "tool_results");
  return r && r.kind === "tool_results" ? String((JSON.parse(r.results[0]!.content) as { say?: string }).say ?? "") : "";
};
const lastUser = (items: readonly ConversationItem[]) => [...items].reverse().find((i) => i.kind === "user");
const report = { toolCalls: [{ id: "r1", name: "report_callout", input: { shift_id: "sh_lan_1", reason_category: "sick", handover_note: null } }] };
const askFirst: Rule = { id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 10, onTimeout: "keep_waiting" } };
const accept = { toolCalls: [{ id: "a1", name: "accept_shift", input: {} }] };

async function within(run: (fail: (m: string) => void) => Promise<void>): Promise<string[]> {
  const failures: string[] = [];
  await run((m) => failures.push(m));
  return failures;
}

/** Only the words a voicemail speaks: the text inside its <Say> elements. */
const spoken = (twiml: string) => [...twiml.matchAll(/<Say[^>]*>([^<]*)<\/Say>/g)].map((m) => unxml(m[1]!)).join(" ");

/**
 * What every voicemail must be, whatever the kind (rulings 1 and 2): exactly the wording that kind owns, which says it is the
 * AI scheduling line, and names no client, caregiver or shift time.
 */
function voicemailProblems(label: string, twiml: string, expected: string): string[] {
  const text = spoken(twiml);
  return [
    ...(text === expected ? [] : [`${label} voicemail was "${text}", expected "${expected}"`]),
    ...(/the AI scheduling line/.test(text) ? [] : [`${label} voicemail does not say it is the AI scheduling line: "${text}"`]),
    ...(IDENTIFYING.test(text) ? [`${label} voicemail names a client, caregiver or time: "${text}"`] : []),
  ];
}

const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));

/** The greeting played on connect is the bare AI disclosure: no caregiver, client, family, scheduler, day or time. */
function greetingProblems(label: string, opening: string): string[] {
  return [
    ...(opening === GREETING ? [] : [`the ${label} greeting was "${opening}", expected "${GREETING}"`]),
    ...(IDENTIFYING.test(opening) || NAMES_A_TIME_OR_DANA.test(opening) ? [`the ${label} greeting names someone or something before the AMD verdict: "${opening}"`] : []),
  ];
}
/** The first line the relay spoke after the welcome greeting: the news or offer, said once AMD says a person is there. */
async function firstLineOf(call: { frames(): { type: string; token?: string }[]; waitFor(pred: () => boolean, ms?: number): Promise<void> }): Promise<string> {
  await call.waitFor(() => call.frames().some((f) => f.type === "text"));
  return String(call.frames().find((f) => f.type === "text")!.token ?? "").trim();
}
type Rig = Awaited<ReturnType<typeof startRelayRig>>;
type Call = NonNullable<Awaited<ReturnType<Rig["answerLeg"]>>>;

/**
 * A closing line arrives whole and the hang-up comes after it has had time to play (ruling 5): the full text is on the
 * socket, the end frame follows the last word, and the gap is at least the line's own playback time (65 ms a character, capped at 4 s).
 */
function closesWhole(label: string, call: Call, line: string, fail: (m: string) => void): void {
  const fr = call.frames();
  const end = fr.findIndex((f) => f.type === "end");
  if (end < 0) { fail(`${label}: the call was never ended`); return; }
  if (!call.texts().includes(line)) fail(`${label}: the closing line was clipped; heard "${call.texts()}", expected "${line}"`);
  const lastText = fr.map((f, i) => (f.type === "text" ? i : -1)).filter((i) => i >= 0 && i < end).pop();
  if (lastText === undefined) { fail(`${label}: the end came with no closing line before it`); return; }
  const gap = fr[end]!.at - fr[lastText]!.at;
  const need = Math.min(line.length * 65, 4000) - 150;
  if (gap < need) fail(`${label}: hung up ${Math.round(gap)} ms after the closing line, which needs about ${need} ms to play`);
}
const personTurns = (rig: Rig, attemptId: string) =>
  (rig.live.db.prepare("SELECT payload FROM events WHERE type = 'attempt.turn'").all() as { payload: string }[])
    .map((e) => JSON.parse(e.payload) as { attemptId: string; speaker: string; text: string }).filter((t) => t.attemptId === attemptId && t.speaker === "person");
const toolRuns = (rig: Rig, attemptId: string) =>
  Number((rig.live.db.prepare("SELECT COUNT(*) n FROM tool_calls t JOIN calls c ON c.id = t.call_id WHERE c.attempt_id = ?").get(attemptId) as { n: number }).n);

export const RELAY_SCENARIOS: Scenario[] = [
  {
    id: "relay-dtmf-accept", title: "Over the relay, pressing 1 reaches the model as a key press and books", tags: ["relay", "dtmf"], kind: "relay",
    run: () => within(async (fail) => {
      const rig = await startRelayRig({ scripts: {
        callout: [[report, { text: ["Okay."] }]],
        candidate: [[
          (items) => (/\[caller pressed 1\]/.test(JSON.stringify(lastUser(items))) ? accept : { text: ["Sorry, was that a yes?"] }),
          (items) => ({ text: [said(items)] }),
        ]],
      } });
      try {
        await rig.callout(["I'm sick today."]);
        const minh = (await rig.answerLeg("Minh", "human"))!;
        minh.press("1");
        await minh.waitFor(() => minh.texts().includes("You're booked"));
        const b = rig.live.coordinator.board(rig.campaignId());
        if (b.status !== "FILLED" || b.receipt?.firstName !== "Minh") fail(`expected Minh booked, board says ${b.status}`);
      } finally { await rig.stop(); }
    }),
  },
  {
    id: "relay-machine-voicemail", title: "A machine on a real leg gets the AI-disclosing voicemail through a Calls update", tags: ["relay", "voicemail", "privacy"], kind: "relay",
    run: () => within(async (fail) => {
      const rig = await startRelayRig({ scripts: { callout: [[report, { text: ["Okay."] }]] } });
      try {
        await rig.callout(["I'm sick today."]);
        await rig.answerLeg("Grace", "machine");
        const twiml = await rig.voicemailOf(rig.sid("Grace"));
        for (const p of voicemailProblems("candidate", twiml, QUESTION_VOICEMAIL)) fail(p);
      } finally { await rig.stop(); }
    }),
  },
  {
    id: "relay-family-wording", title: "The family call says who is coming, never why, and opens with the AI disclosure", tags: ["relay", "family", "privacy"], kind: "relay",
    run: () => within(async (fail) => {
      const rig = await startRelayRig({ timing: "production", scripts: {
        callout: [[report, { text: ["Okay."] }]],
        candidate: [[accept, (items) => ({ text: [said(items)] })]],
        family: [[{ toolCalls: [{ id: "h1", name: "confirm_heard", input: {} }] }, { text: ["Take care, bye!"], toolCalls: [{ id: "e1", name: "end_call", input: { outcome: "heard" } }] }]],
      } });
      try {
        await rig.callout(["I'm sick today."]);
        const minh = (await rig.answerLeg("Minh", "human"))!;
        minh.say("Yes, I'll take it.");
        await minh.waitFor(() => minh.texts().includes("You're booked"));
        const sofia = (await rig.answerFollowup("+15550100040"))!;
        for (const p of greetingProblems("family", sofia.opening)) fail(p);
        const news = await firstLineOf(sofia);
        if (!/^Sofia, /.test(news) || !/Lan/.test(news) || !/Minh/.test(news)) fail(`once Sofia answered, the news did not say who is coming: ${news}`);
        sofia.say("Thanks for telling me.");
        await sofia.waitFor(() => sofia.ended());
        const row = rig.live.db.prepare("SELECT line, status FROM followups WHERE kind = 'family'").get() as { line: string; status: string };
        if (/\b(sick|ill|unwell|fever|flu)\b/i.test(row.line + sofia.texts())) fail(`the family heard why Lan is absent: ${row.line} / ${sofia.texts()}`);
        if (!/Lan/.test(row.line) || !/Minh/.test(row.line)) fail(`the family line does not say who is coming: ${row.line}`);
        if (row.status !== "done") fail(`family follow-up is ${row.status}`);
        closesWhole("family goodbye", sofia, "Take care, bye!", fail);
      } finally { await rig.stop(); }
    }),
  },
  {
    id: "relay-scheduler-approval", title: "Dana approves a held caregiver by voice after a read-back; Minh gets the replacement call", tags: ["relay", "scheduler", "approval"], kind: "relay",
    run: () => within(async (fail) => {
      let danaClose = "";
      const rig = await startRelayRig({ rules: [askFirst], timing: "production", scripts: {
        callout: [[report, { text: ["Okay."] }]],
        candidate: [[accept, (items) => ({ text: [said(items)] })]],
        scheduler: [[
          { toolCalls: [{ id: "s1", name: "approve_pending", input: { caregiver_first_name: "Minh", read_back_confirmed: false } }] },
          (items) => ({ text: [said(items)] }),
          { toolCalls: [{ id: "s2", name: "approve_pending", input: { caregiver_first_name: "Minh", read_back_confirmed: true } }] },
          (items) => { danaClose = said(items); return { text: [danaClose], toolCalls: [{ id: "s3", name: "end_call", input: { outcome: "approved" } }] }; },
        ]],
      } });
      try {
        await rig.callout(["I'm sick today."]);
        const minh = (await rig.answerLeg("Minh", "human"))!;
        minh.say("Yes.");
        await minh.waitFor(() => minh.texts().includes("confirm with"));
        const dana = (await rig.answerFollowup("+15550100009"))!;
        dana.say("Go ahead.");
        await dana.waitFor(() => dana.texts().includes("Just to confirm"));
        dana.say("Yes, book Minh.");
        await dana.waitFor(() => dana.ended(), 8000);
        if (!danaClose) fail("Dana's closing line was never spoken");
        else closesWhole("Dana's close", dana, danaClose, fail);
        const b = rig.live.coordinator.board(rig.campaignId());
        if (b.status !== "FILLED") fail(`expected FILLED after voice approval, got ${b.status}`);
        if (!rig.live.dispatcher?.hasReplacement(rig.campaignId())) fail("no replacement call planned for Minh");
      } finally { await rig.stop(); }
    }),
  },
];

const BOOK_MINH = [accept, (items: readonly ConversationItem[]) => ({ text: [said(items)] })];
const lastResult = (items: readonly ConversationItem[]) => {
  const r = [...items].reverse().find((i) => i.kind === "tool_results");
  return r && r.kind === "tool_results" ? (JSON.parse(r.results[0]!.content) as { say?: string; data?: { campaign_id?: string } }) : null;
};
const campaignIdIn = (items: readonly ConversationItem[]) =>
  String(items.flatMap((i) => (i.kind === "tool_results" ? i.results : [])).map((x) => (JSON.parse(x.content) as { data?: { campaign_id?: string } }).data?.campaign_id).find(Boolean));
/** Lan reports, asks for a callback once it is covered, and hangs up. */
const callbackCallout = [
  report,
  (items: readonly ConversationItem[]) => ({ text: [`${lastResult(items)?.say ?? ""} Want a call back once it's covered?`] }),
  (items: readonly ConversationItem[]) => ({ toolCalls: [{ id: "c2", name: "set_followup_preference", input: { campaign_id: campaignIdIn(items), preference: "callback" } }] }),
  { text: ["Will do. Feel better, bye!"], toolCalls: [{ id: "c3", name: "end_call", input: { outcome: "reported, callback" } }] },
];

/** A follow-up of each kind reaches a machine: it gets that kind's own non-identifying voicemail (PF12, ruling 2). */
const voicemailOfKind = (kind: FollowupKind | "scheduler", title: string, to: string, expected: string, drive: (rig: Awaited<ReturnType<typeof startRelayRig>>) => Promise<void>, rules: Rule[] = []): Scenario => ({
  id: `relay-voicemail-${kind}`, title, tags: ["relay", "voicemail", "privacy", "followup"], kind: "relay",
  run: () => within(async (fail) => {
    const rig = await startRelayRig({ rules, scripts: {
      callout: [kind === "callback" ? callbackCallout : [report, { text: ["Okay."] }]],
      candidate: [BOOK_MINH, BOOK_MINH],
      scheduler: [[{ text: ["(not answered)"] }]],
    } });
    try {
      await rig.callout(kind === "callback" ? ["I'm sick today.", "Yes, please."] : ["I'm sick today."]);
      // A caller who asked for a call back has hung up: Covered never rings someone still on a call with it.
      if (kind === "callback") await rig.calloutEnded();
      await drive(rig);
      await rig.answerFollowup(to, "machine");
      const created = rig.rest.created.find((c) => c.to === to && c.url.includes("followup="))!;
      const twiml = await rig.voicemailOf(created.sid);
      for (const p of voicemailProblems(kind, twiml, expected)) fail(p);
      const row = rig.live.db.prepare("SELECT kind FROM followups WHERE event_id = ?").get(Number(new URL(created.url).searchParams.get("followup"))) as { kind: string } | undefined;
      if (row?.kind !== kind) fail(`the call to ${to} was a ${row?.kind ?? "missing"} follow-up, expected ${kind}`);
    } finally { await rig.stop(); }
  }),
});
const holdLeg = (name: string) => async (rig: Rig) => {
  const leg = (await rig.answerLeg(name, "human"))!;
  leg.say("Yes.");
  await leg.waitFor(() => leg.texts().includes("confirm with"));
};
const holdMinh = holdLeg("Minh");
const bookMinh = async (rig: Awaited<ReturnType<typeof startRelayRig>>) => {
  const minh = (await rig.answerLeg("Minh", "human"))!;
  minh.say("Yes, I'll take it.");
  await minh.waitFor(() => minh.texts().includes("You're booked"));
};

RELAY_SCENARIOS.push(
  {
    id: "relay-spend-ceiling", title: "The day's budget is used up: nobody is dialed, Dana is still called and told plainly why", tags: ["relay", "spend", "escalation"], kind: "relay",
    run: () => within(async (fail) => {
      let close = "";
      const rig = await startRelayRig({ spendCeilingUsd: 0, timing: "production", scripts: {
        callout: [[report, { text: ["Okay."] }]],
        scheduler: [[(items) => { close = "Okay, I'll leave it with you. Bye!"; void items; return { text: [close], toolCalls: [{ id: "e1", name: "end_call", input: { outcome: "told" } }] }; }]],
      } });
      try {
        await rig.callout(["I'm sick today."]);
        const dana = (await rig.answerFollowup("+15550100009"))!;
        const b = rig.live.coordinator.board(rig.campaignId());
        if (b.escalation?.reason !== "spend_ceiling") fail(`escalation was ${b.escalation?.reason ?? "none"}, expected spend_ceiling`);
        const dialed = (rig.live.db.prepare("SELECT type FROM events WHERE campaign_id = ?").all(rig.campaignId()) as { type: string }[]).filter((e) => e.type === "attempt.dialing").length;
        if (dialed !== 0) fail(`${dialed} caregivers were dialed at the ceiling`);
        const calls = rig.rest.created.map((c) => c.to);
        if (calls.length !== 1 || calls[0] !== "+15550100009") fail(`expected only the scheduler follow-up to be placed (PF8), got ${JSON.stringify(calls)}`);
        for (const p of greetingProblems("scheduler", dana.opening)) fail(p);
        const ask = await firstLineOf(dana);
        if (!/today's calling limit/.test(ask)) fail(`the scheduler call does not explain the spend ceiling: ${ask}`);
        if (/\b(booked|filled|covered by|Minh|Grace|Rosa|Amara)\b/i.test(ask)) fail(`the scheduler call claims more than the ceiling: ${ask}`);
        dana.say("Okay, thanks.");
        await dana.waitFor(() => dana.ended(), 8000);
        closesWhole("scheduler close", dana, close, fail);
      } finally { await rig.stop(); }
    }),
  },
  {
    id: "relay-amd-gate-machine", title: "A caregiver's words before AMD says machine are discarded: no turn, no tool, only the voicemail", tags: ["relay", "amd", "voicemail", "privacy"], kind: "relay",
    run: () => within(async (fail) => {
      const rig = await startRelayRig({ scripts: { callout: [[report, { text: ["Okay."] }]], candidate: [[accept, (items) => ({ text: [said(items)] })]] } });
      try {
        await rig.callout(["I'm sick today."]);
        const minh = (await rig.answerLeg("Minh", "pending"))!;
        for (const p of greetingProblems("candidate", minh.opening)) fail(p);
        minh.say("Yes, I'll take it."); // a voicemail greeting reads as speech
        await sleep(250);
        if (personTurns(rig, rig.att("Minh")).length) fail("a person turn was recorded before the verdict");
        await rig.verdict("Minh", "machine");
        const twiml = await rig.voicemailOf(rig.sid("Minh"));
        for (const p of voicemailProblems("gated", twiml, QUESTION_VOICEMAIL)) fail(p);
        await sleep(250);
        if (personTurns(rig, rig.att("Minh")).length) fail("a machine's words were recorded as a person turn");
        if (toolRuns(rig, rig.att("Minh")) !== 0) fail("a tool ran on a machine's words");
        if (rig.live.coordinator.board(rig.campaignId()).status === "FILLED") fail("a machine booked the shift");
        if (/booked|You're/.test(minh.texts())) fail(`the relay said more than the voicemail: ${minh.texts()}`);
        if (IDENTIFYING.test(minh.texts()) || /can you take/i.test(minh.texts())) fail(`the offer was spoken to a machine: ${minh.texts()}`);
      } finally { await rig.stop(); }
    }),
  },
  {
    id: "relay-amd-gate-human", title: "A caregiver's words before AMD says human are held, then proceed and book", tags: ["relay", "amd", "booking"], kind: "relay",
    run: () => within(async (fail) => {
      const rig = await startRelayRig({ scripts: { callout: [[report, { text: ["Okay."] }]], candidate: [[accept, (items) => ({ text: [said(items)] })]] } });
      try {
        await rig.callout(["I'm sick today."]);
        const minh = (await rig.answerLeg("Minh", "pending"))!;
        minh.say("Yes, I'll take it.");
        await sleep(250);
        if (personTurns(rig, rig.att("Minh")).length || rig.live.coordinator.board(rig.campaignId()).status === "FILLED") fail("the words were processed before the verdict");
        if (minh.texts()) fail(`the relay spoke before the verdict: ${minh.texts()}`);
        await rig.verdict("Minh", "human");
        await minh.waitFor(() => minh.texts().includes("You're booked"));
        const offers = minh.texts().split(/can you take a shift/).length - 1;
        if (offers !== 1) fail(`the offer was spoken ${offers} times after the human verdict: ${minh.texts()}`);
        if (minh.texts().indexOf("can you take a shift") > minh.texts().indexOf("You're booked")) fail(`the offer came after the booking: ${minh.texts()}`);
        const heard = personTurns(rig, rig.att("Minh")).map((t) => t.text);
        if (heard.join("|") !== "Yes, I'll take it.") fail(`the held words were recorded as ${JSON.stringify(heard)}`);
        if (rig.live.coordinator.board(rig.campaignId()).receipt?.firstName !== "Minh") fail("Minh was not booked after the verdict");
      } finally { await rig.stop(); }
    }),
  },

  voicemailOfKind("family", "A machine answers the family call: an update, no client, no caregiver, no time", "+15550100040", UPDATE_VOICEMAIL, bookMinh),
  voicemailOfKind("callback", "A machine answers the callback: the same non-identifying update", "+15550100001", UPDATE_VOICEMAIL, bookMinh),
  // Rosa is held and released; Minh is held and approved: the two kinds go to different numbers, and each row's kind is checked.
  voicemailOfKind("hold_released", "A machine answers the hold-released call: the same non-identifying update", "+15550100003", UPDATE_VOICEMAIL, async (rig) => {
    await holdLeg("Rosa")(rig);
    await rig.live.coordinator.reject({ campaignId: rig.campaignId(), reason: "Dana said no" });
  }, [askFirst]),
  voicemailOfKind("replacement", "A machine answers the replacement call: the same non-identifying update", "+15550100002", UPDATE_VOICEMAIL, async (rig) => {
    await holdMinh(rig);
    await rig.live.coordinator.approve({ campaignId: rig.campaignId() });
  }, [askFirst]),
  voicemailOfKind("scheduler", "A machine answers the scheduler call: it says a shift needs them, nothing more", "+15550100009", `Hi Dana, this is Covered, the AI scheduling line for ${AGENCY}. A shift needs you; it's on the board.`, holdMinh, [askFirst]),
);
