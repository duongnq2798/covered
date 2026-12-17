// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Rule } from "../../src/rules/catalog";
import { answer, harness } from "../../test/coordination/harness";
import { BARE_CLOCK } from "../src/words/plain-language";
import { railEventText } from "../src/words/vocabulary";

// Re-review NB1: the engine joins its rule reasons with "; " in two rail sentences, "<who> can't take it under your
// rules: …" and "Stopped holding the shift for <who>: …". The real engine writes them here; the rail must spell every
// time and date in them, the way it does for "Didn't call …".
const NB = String.fromCharCode(0xa0);
const sp = (t: string) => t.replaceAll(NB, " ");
const ISO = /\d{4}-\d{2}-\d{2}/;
const askFirst: Rule = { id: "r_approval", scope: "agency", subjectId: null, type: "approval_mode", params: { mode: "ask_first", timeoutMinutes: 10, onTimeout: "keep_waiting" } };

/** Minh is now booked on Chloe's 8:00–12:00 shift at the Rossis', and Minh's CPR card ran out on Nov 30. */
function makeMinhIneligible(h: ReturnType<typeof harness>) {
  h.db.prepare("UPDATE shifts SET assignee_id = 'cg_minh' WHERE id = 'sh_chloe_rossi'").run();
  h.db.prepare("UPDATE credentials SET valid_until = '2026-11-30' WHERE caregiver_id = 'cg_minh' AND name = 'CPR'").run();
}
const lineFor = (h: ReturnType<typeof harness>, id: string, start: string) => h.coord.board(id).timeline.map((t) => t.text).find((t) => t.startsWith(start))!;

describe("rule reasons the engine joins with '; ' are spelled on the rail (NB1)", () => {
  it("a held caregiver who is no longer allowed: the hold is released with two rule reasons", async () => {
    const h = harness({ scripts: { cg_minh: answer() }, rules: [askFirst] });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(4000);
    expect(await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") })).toMatchObject({ kind: "pending_approval" });
    makeMinhIneligible(h);
    await h.coord.rulesChanged("demo");
    const raw = lineFor(h, id, "Stopped holding the shift for Minh");
    expect(raw).toBe("Stopped holding the shift for Minh: already booked 08:00–12:00; CPR expired 2026-11-30."); // the engine's own words
    const rail = railEventText(raw);
    expect(sp(rail)).toBe("Stopped holding the shift for Minh: Minh is booked elsewhere 8:00 a.m.–12:00 p.m.; CPR expired November 30, 2026.");
    expect(rail).not.toMatch(BARE_CLOCK);
    expect(rail).not.toMatch(ISO);
  });

  it("a yes the rules no longer allow: the accept is refused with two rule reasons", async () => {
    const h = harness({ scripts: { cg_minh: answer() } });
    const id = h.callout();
    await h.coord.start(id);
    await h.clock.advance(4000);
    makeMinhIneligible(h);
    expect(await h.coord.accept({ attemptId: h.attemptOf(id, "Minh") })).toMatchObject({ kind: "ineligible" });
    const raw = lineFor(h, id, "Minh can't take it under your rules");
    expect(raw).toBe("Minh can't take it under your rules: already booked 08:00–12:00; CPR expired 2026-11-30.");
    const rail = railEventText(raw);
    expect(sp(rail)).toBe("Minh can't take it under your rules: already booked 8:00 a.m.–12:00 p.m.; CPR expired November 30, 2026.");
    expect(rail).not.toMatch(BARE_CLOCK);
    expect(rail).not.toMatch(ISO);
  });
});
