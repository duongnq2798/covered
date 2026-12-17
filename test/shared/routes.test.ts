import { describe, expect, it } from "vitest";
import { INVITE_TOKEN, matchPage, RUN_ID, paths, safeNext } from "../../src/shared/routes.js";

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

describe("Try it pages", () => {
  const id = "Ab_-".repeat(5) + "Cd";
  it("matches /try, /try/<run id> and /r/<run id>, and refuses a malformed id", () => {
    expect(matchPage("/try")).toEqual({ name: "try" });
    expect(matchPage("/try/")).toEqual({ name: "try" });
    expect(matchPage(`/try/${id}`)).toEqual({ name: "tryRun", runId: id });
    expect(matchPage(`/r/${id}`)).toEqual({ name: "receipt", runId: id });
    for (const p of ["/try/short", "/r/short", `/try/${id}x`, `/r/${id}/x`, "/r", "/r/", `/try/${"a".repeat(21)}.`]) expect(matchPage(p), p).toBeNull();
    expect(RUN_ID.test(id)).toBe(true);
  });
  it("builds the same paths it matches", () => {
    expect(paths.try()).toBe("/try");
    expect(matchPage(paths.tryRun(id))).toEqual({ name: "tryRun", runId: id });
    expect(matchPage(paths.receipt(id))).toEqual({ name: "receipt", runId: id });
  });
});

describe("staff pages", () => {
  const token = "a".repeat(43);
  it("matches sign-in and a well-formed invite, nothing else", () => {
    expect(matchPage("/sign-in")).toEqual({ name: "signIn" });
    expect(matchPage(`/invite/${token}`)).toEqual({ name: "invite", token });
    expect(matchPage("/invite/short")).toBeNull();
    expect(matchPage(`/invite/${token}/x`)).toBeNull();
    expect(matchPage(paths.invite(token))).toEqual({ name: "invite", token });
    expect(INVITE_TOKEN.test(token)).toBe(true);
  });
  it("returns to a page only on this site (no open redirect)", () => {
    expect(paths.signIn("/board/cmp_1")).toBe("/sign-in?next=%2Fboard%2Fcmp_1");
    expect(safeNext("/board/cmp_1")).toBe("/board/cmp_1");
    for (const bad of [null, "", "//evil.example", "https://evil.example/board/x", "/\\evil.example", "/status?next=\\evil.example", "/no-such-page", "javascript:alert(1)", "/sign-in"]) expect(safeNext(bad), String(bad)).toBeNull();
  });
});
