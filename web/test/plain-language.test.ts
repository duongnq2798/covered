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
    ["cmp_demo_run", "record id"], ["Accept_shift ran", "tool name"], ["REPORT_CALLOUT", "tool name"], ["3 lanes dialing", "the word lane"], ["took 5 ms", "milliseconds"], [`CA${"a1".repeat(16)}`, "call id"], ["Wave 2: calling", "wave"], ['{"type":"x"}', "raw data"],
  ])("%j breaks %j", (text, rule) => expect(rules(text)).toContain(rule));

  it.each(["Minh said yes.", "Covered in 18 seconds", "Calling Minh, Grace and Rosa at once.", "5:02 a.m.", "Mrs. Alvarez's 8:00–12:00 shift", "Plan B is fine", "emails", "Lane Smith said yes", "Lane Cove Road", "Shift for 2 Ms. Lee"])(
    "%j is plain", (text) => expect(rules(text)).toEqual([]),
  );

  it("every status and state word is plain", () => {
    const words = [...Object.values(LANE_STATE), ...Object.values(CAMPAIGN_STATUS), SAID_YES].map((l) => l.word).concat(Object.values(REASON_WORD));
    for (const w of words) expect(rules(w), w).toEqual([]);
  });

  it("every sentence the demo run's feed says is plain", () => {
    for (const t of foldEvents(demoRun.events).timeline) expect(rules(t.text), t.text).toEqual([]);
  });
});
