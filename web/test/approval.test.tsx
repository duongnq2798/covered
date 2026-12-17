import type { ApproveResponse, ApproveResult, StreamSnapshot } from "@shared/api";
import { foldEvents, type BoardState } from "@shared/board-reducer";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApprovalCard } from "../src/approval/approval-card";
import { APPROVE_TIMEOUT_MS } from "../src/approval/use-approval";
import { BoardView } from "../src/board/board-view";
import { BoardPage } from "../src/pages/board-page";
import { demoRun } from "../src/runs/demo-run";
import { FakeEventSource, fakeDeps } from "./fake-event-source";

const events = demoRun.events;
const open = foldEvents(events.slice(0, events.findIndex((e) => e.type === "shift.filled")));
const held: BoardState = {
  ...open, status: "PENDING_APPROVAL", mode: "ask_first",
  pending: { attemptId: open.lanes[0]!.attemptId, caregiverId: "cg_minh", firstName: "Minh", holdUntil: "2026-12-10T10:12:18.000Z", onTimeout: "keep_waiting" },
};
const booked = (attemptId: string | null = held.pending!.attemptId): BoardState => ({
  ...held, status: "FILLED", pending: null,
  receipt: { bookingId: "bk_1", caregiverId: "cg_minh", firstName: "Minh", attemptId, bookedAt: "2026-12-10T10:03:41.000Z", via: "approval", timeToFillMs: 101_000 },
});
const WON: ApproveResponse = { result: { kind: "won", bookingId: "bk_1" }, notifying: false, bookedAt: "2026-12-10T10:03:41.000Z" };
const reply = (result: ApproveResult): ApproveResponse => ({ result, notifying: false, bookedAt: null });

function respond(status: number, body: unknown) {
  return vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));
}
function setup(fetchImpl = respond(200, WON), o: { canApprove?: boolean; board?: BoardState; live?: boolean } = {}) {
  const props = { campaignId: "cmp_1", canApprove: o.canApprove ?? true, fetchImpl: fetchImpl as unknown as typeof fetch };
  const view = render(<ApprovalCard board={o.board ?? held} streamLive={o.live ?? true} {...props} />);
  return {
    fetchImpl, view,
    button: screen.getByRole("button", { name: /Hold to confirm Minh/ }),
    show: (board: BoardState, live = o.live ?? true) => view.rerender(<ApprovalCard board={board} streamLive={live} {...props} />),
  };
}
const flush = () => act(async () => {});
const phase = () => document.querySelector("[data-phase]")!.getAttribute("data-phase");
const status = () => screen.getByRole("status").textContent;
const enter = (el: Element) => fireEvent.keyDown(el, { key: "Enter" });
/** Everything on the page except the "Technical details" disclosures, where machine ids may live (spec §3.1). */
const outsideTechnical = () => {
  const copy = document.body.cloneNode(true) as HTMLElement;
  copy.querySelectorAll("[data-technical]").forEach((e) => e.remove());
  return copy.textContent ?? "";
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("ApprovalCard: what it says", () => {
  it("says who said yes and what happens if nobody approves", () => {
    setup();
    expect(screen.getByRole("heading", { name: "Minh said yes" })).toBeTruthy();
    expect(screen.getByText(/If nobody approves by 5:12\sa\.m\., Covered keeps waiting\./)).toBeTruthy(); // the matcher folds the no-break space
    expect(screen.getByText("Press and hold, or press Enter.")).toBeTruthy();
  });

  it("never promises a booking the engine may refuse when the window runs out", () => {
    setup(respond(200, WON), { board: { ...held, pending: { ...held.pending!, onTimeout: "book" } } });
    expect(screen.getByText(/If nobody approves by 5:12\sa\.m\., Covered books Minh if the rules still allow it\./)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Covered books Minh\.(?! )/);
  });

  it("renders nothing when nobody is held", () => {
    const { container } = render(<ApprovalCard board={open} campaignId="cmp_1" canApprove streamLive fetchImpl={respond(200, WON) as never} />);
    expect(container.textContent).toBe("");
  });

  it("says why the hold is off when this server cannot approve, keeping the control focusable", async () => {
    const { fetchImpl, button } = setup(respond(200, WON), { canApprove: false });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.hasAttribute("disabled")).toBe(false);
    expect(button.tabIndex).not.toBe(-1);
    const reason = "This server can't book from the Board yet: approvals need the call-out coordinator, which arrives with live calls.";
    expect(screen.getByText(reason)).toBeTruthy();
    expect(document.getElementById(button.getAttribute("aria-describedby")!.split(" ")[0]!)!.textContent).toBe(reason);
    enter(button);
    fireEvent.keyDown(button, { key: " " });
    act(() => vi.advanceTimersByTime(1000));
    fireEvent.click(button, { detail: 0 });
    await flush();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("uses a polite status region for every message", () => {
    setup();
    const region = screen.getByRole("status");
    expect(region.getAttribute("aria-live")).toBe("polite");
  });
});

describe("ApprovalCard: the hold", () => {
  it("does nothing on a plain mouse click", async () => {
    const { fetchImpl, button } = setup();
    fireEvent.click(button, { detail: 1 });
    await flush();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("confirms at once on Enter and on an assistive-technology click, posting to the approve route once", async () => {
    const { fetchImpl, button } = setup();
    enter(button);
    enter(button); // a second press while booking
    fireEvent.click(button, { detail: 0 });
    await flush();
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(fetchImpl.mock.calls[0]![0]).toBe("/api/campaigns/cmp_1/approve");
    expect(fetchImpl.mock.calls[0]![1]).toMatchObject({ method: "POST", body: JSON.stringify({ attemptId: held.pending!.attemptId }), headers: { "content-type": "application/json" } });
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
    expect(phase()).toBe("holding");
    expect(screen.getByRole("status").textContent).toBe("Keep holding…");
    expect(document.getElementById("approval-hint")!.getAttribute("data-covered")).toBe("true"); // the status sits over the hint
    act(() => vi.advanceTimersByTime(599));
    expect(screen.getByRole("status").textContent).toBe("Almost…");
    fireEvent.keyUp(button, { key: " " });
    expect(phase()).toBe("idle");
    expect(screen.getByText("Hold a little longer to confirm.")).toBeTruthy();
    expect(button.getAttribute("data-released")).toBe("odd");
    expect(document.getElementById("approval-hint")!.getAttribute("data-covered")).toBe("true");
    fireEvent.pointerDown(button, { button: 0 });
    act(() => vi.advanceTimersByTime(300));
    fireEvent.pointerLeave(button);
    expect(button.getAttribute("data-released")).toBe("even");
    act(() => vi.advanceTimersByTime(1000));
    await flush();
    expect(fetchImpl).not.toHaveBeenCalled();
    fireEvent.pointerDown(button, { button: 0 });
    act(() => vi.advanceTimersByTime(600));
    await flush();
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("is decided by the timer: one tick short of 600 ms sends nothing, the 600th does", async () => {
    const { fetchImpl, button } = setup();
    fireEvent.pointerDown(button, { button: 0 });
    act(() => vi.advanceTimersByTime(599));
    await flush();
    expect(fetchImpl).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    await flush();
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("ignores a non-primary button and a held-down key's auto-repeat", async () => {
    const { fetchImpl, button } = setup();
    fireEvent.pointerDown(button, { button: 2 });
    act(() => vi.advanceTimersByTime(1000));
    fireEvent.keyDown(button, { key: "Enter", repeat: true });
    await flush();
    expect(fetchImpl).not.toHaveBeenCalled();
    fireEvent.keyDown(button, { key: " " });
    fireEvent.keyDown(button, { key: " ", repeat: true });
    fireEvent.keyDown(button, { key: " ", repeat: true });
    act(() => vi.advanceTimersByTime(600));
    await flush();
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it.each([
    ["blur", (b: Element) => fireEvent.blur(b)],
    ["a context menu", (b: Element) => fireEvent.contextMenu(b)],
    ["losing pointer capture", (b: Element) => fireEvent.lostPointerCapture(b)],
    ["a cancelled pointer", (b: Element) => fireEvent.pointerCancel(b)],
  ])("%s cancels the hold: nothing is sent, and it is not counted as letting go early", async (_name, cancel) => {
    const { fetchImpl, button } = setup();
    fireEvent.pointerDown(button, { button: 0 });
    act(() => vi.advanceTimersByTime(400));
    cancel(button);
    expect(phase()).toBe("idle");
    act(() => vi.advanceTimersByTime(2000));
    await flush();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(button.hasAttribute("data-released")).toBe(false);
  });

  it("a context menu is prevented, so a long press on a touch screen is a hold and not a menu", () => {
    const { button } = setup();
    expect(fireEvent.contextMenu(button)).toBe(false);
  });

  it("Enter during a hold confirms once and the hold's own timer never sends a second request", async () => {
    const { fetchImpl, button } = setup();
    fireEvent.pointerDown(button, { button: 0 });
    act(() => vi.advanceTimersByTime(300));
    enter(button);
    act(() => vi.advanceTimersByTime(2000));
    await flush();
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("a pointer and Space held together still send one request", async () => {
    const { fetchImpl, button } = setup();
    fireEvent.pointerDown(button, { button: 0 });
    fireEvent.keyDown(button, { key: " " });
    act(() => vi.advanceTimersByTime(600));
    fireEvent.pointerDown(button, { button: 0 });
    act(() => vi.advanceTimersByTime(600));
    await flush();
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("stops a hold in progress when the card goes away", async () => {
    const { fetchImpl, button, view } = setup();
    fireEvent.pointerDown(button, { button: 0 });
    view.unmount();
    act(() => vi.advanceTimersByTime(2000));
    await flush();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("ApprovalCard: the phases follow the system", () => {
  it("is booking while the request is out, then waits for the Board; only a matching receipt says Booked", async () => {
    let release!: (r: Response) => void;
    const fetchImpl = vi.fn(() => new Promise<Response>((r) => { release = r; }));
    const { button, show } = setup(fetchImpl as never);
    enter(button);
    expect(screen.getByText("Booking Minh…")).toBeTruthy();
    expect(phase()).toBe("booking");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    await act(async () => release(new Response(JSON.stringify(WON), { status: 200 })));
    // The server answered "won", but the Board has not shown the receipt: nothing here says "Booked" yet.
    expect(phase()).toBe("confirming");
    expect(status()).toBe("Approved. Waiting for the Board to show the booking…");
    expect(document.querySelector("[data-phase]")!.textContent).not.toContain("Booked");
    show(booked());
    const card = document.querySelector("[data-phase]")!;
    expect(phase()).toBe("done");
    expect(card.textContent).toContain("Booked Minh");
    expect(card.textContent).toMatch(/5:03:41\sa\.m\./);
    expect(status()).toMatch(/^Booked Minh at 5:03:41\sa\.m\.$/);
    enter(button); // the same button, now labelled "Booked Minh"
    await flush();
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("does not say Booked for a receipt of another attempt, and says what the Board shows instead", async () => {
    const { button, show } = setup();
    enter(button);
    await flush();
    show({ ...booked("att_someone_else"), receipt: { ...booked().receipt!, attemptId: "att_someone_else", firstName: "Grace" } });
    expect(phase()).toBe("confirming");
    expect(document.querySelector("[data-phase]")!.textContent).not.toContain("Booked Minh");
    expect(status()).toBe("Approved, but the Board's booking is for a different call than this approval. Check the receipt below.");
  });

  it("never matches a receipt that carries no attempt id to a hold that has one", async () => {
    const { button, show } = setup();
    enter(button);
    await flush();
    show(booked(null));
    expect(phase()).toBe("confirming");
  });

  it("cannot approve a hold that carries no call id, because the approval names the call", async () => {
    const noAttempt: BoardState = { ...held, pending: { ...held.pending!, attemptId: null } };
    const { fetchImpl, button } = setup(respond(200, WON), { board: noAttempt });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    enter(button);
    await flush();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("keeps the card, named from the hold it approved, when the Board's hold is gone before the receipt arrives", async () => {
    const { button, show } = setup();
    enter(button);
    await flush();
    show({ ...booked(), receipt: null, status: "FILLED" });
    expect(screen.getByRole("heading", { name: "Minh said yes" })).toBeTruthy();
    expect(phase()).toBe("confirming");
  });

  it("shows the calling-to-confirm line only after the Board shows the booking", async () => {
    const { button, show } = setup(respond(200, { ...WON, notifying: true }));
    enter(button);
    await flush();
    expect(phase()).toBe("confirming");
    show(booked());
    expect(phase()).toBe("notifying");
    expect(status()).toMatch(/^Booked Minh at 5:03:41\sa\.m\. Calling Minh to confirm…$/);
  });

  it("tells a booking in words, with the booking id only inside Technical details", async () => {
    const { button, show } = setup();
    enter(button);
    await flush();
    show(booked());
    expect(status()).toMatch(/^Booked Minh at \d{1,2}:\d\d:\d\d\s[ap]\.m\.$/);
    expect(outsideTechnical()).not.toMatch(/bk_/);
    const technical = document.querySelector("[data-technical]")!;
    expect(technical.textContent).toContain("bk_1");
    expect(technical.querySelector("summary")!.textContent).toBe("Technical details");
  });

  it("401: says sign in, says nothing was booked, and links back here (Review Focus 5)", async () => {
    const { button } = setup(respond(401, { error: "sign_in_required", message: "x" }));
    enter(button);
    await flush();
    expect(screen.getByText("Sign in to confirm. Nothing was booked.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toMatch(/^\/sign-in\?next=/);
    expect(screen.getByRole("button", { name: /^Hold to confirm / })).toBeTruthy(); // the card stays
    expect(document.querySelector("[data-technical]")).toBeNull();
  });

  it("only a 401 offers the sign-in link", async () => {
    const { button } = setup(respond(403, { error: "forbidden", message: "x" }));
    enter(button);
    await flush();
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
  });

  it("after a booking nothing is offered again", async () => {
    const { fetchImpl, button, show } = setup();
    enter(button);
    await flush();
    show(booked());
    enter(button);
    fireEvent.click(button, { detail: 0 });
    fireEvent.keyDown(button, { key: " " });
    act(() => vi.advanceTimersByTime(1000));
    await flush();
    expect(fetchImpl).toHaveBeenCalledOnce();
  });
});

describe("ApprovalCard: every refusal in its own words", () => {
  it.each<[string, ApproveResult, string]>([
    ["lost", { kind: "lost", winnerFirstName: "Grace" }, "Not booked: Grace took the shift first."],
    ["lost with no name", { kind: "lost", winnerFirstName: null }, "Not booked: someone else took the shift first."],
    ["ineligible", { kind: "ineligible", reasons: ["would reach 42 h", "no rest"] }, "Not booked: the rules no longer allow it (would reach 42 h; no rest)."],
    ["ineligible with no reason", { kind: "ineligible", reasons: [] }, "Not booked: the rules no longer allow it."],
    ["closed", { kind: "closed", status: "CANCELLED" }, "Not booked: this call-out is called off."],
    ["hold_changed", { kind: "hold_changed" }, "The hold changed before your approval arrived. Nothing was booked. Check the Board."],
    ["no_hold", { kind: "no_hold" }, "Nobody is waiting for approval now, so nothing new was booked. Check the Board for the result."],
  ])("%s is final: said plainly, and the hold is not offered again", async (_name, result, copy) => {
    const { fetchImpl, button } = setup(respond(200, reply(result)));
    enter(button);
    await flush();
    expect(screen.getByText(copy)).toBeTruthy();
    expect(phase()).toBe("failed");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(document.getElementById(button.getAttribute("aria-describedby")!.split(" ")[0]!)!.textContent).toBe("This approval is finished.");
    enter(button);
    await flush();
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("pending_approval says nothing was booked and may be tried again", async () => {
    const { fetchImpl, button } = setup(respond(200, reply({ kind: "pending_approval" })));
    enter(button);
    await flush();
    expect(screen.getByText("Not booked yet: the call-out is still waiting for approval. Try again.")).toBeTruthy();
    enter(button);
    await flush();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("never prints the word Booked as a claim on a refusal", async () => {
    const { button } = setup(respond(200, reply({ kind: "lost", winnerFirstName: "Grace" })));
    enter(button);
    await flush();
    expect(button.querySelector("span")!.textContent).toBe("Hold to confirm Minh");
    expect(status()).not.toMatch(/^Booked/);
  });

  it("renders a hostile winner name as plain text", async () => {
    const { button } = setup(respond(200, reply({ kind: "lost", winnerFirstName: "<img src=x onerror=alert(1)>\u202E" })));
    enter(button);
    await flush();
    expect(document.querySelector("img")).toBeNull();
    expect(status()).toBe("Not booked: <img src=x onerror=alert(1)> took the shift first.");
  });

  it.each([
    [403, "Confirmations must come from this site. Nothing was booked.", 1],
    [404, "This call-out no longer exists.", 1],
    [501, "This server can't book from the Board yet.", 1],
    [400, "Covered couldn't read this approval. Reload the Board.", 1],
    [413, "Covered couldn't read this approval. Reload the Board.", 1],
    [415, "Covered couldn't read this approval. Reload the Board.", 1],
    [500, "The server hit an error, so the approval isn't confirmed. Check the Board, then try again.", 2],
  ])("an HTTP %i is explained, and is final only when trying again cannot help", async (code, copy, calls) => {
    const { fetchImpl, button } = setup(respond(code, { error: "x", message: "y" }));
    enter(button);
    await flush();
    expect(screen.getByText(copy)).toBeTruthy();
    enter(button);
    await flush();
    expect(fetchImpl).toHaveBeenCalledTimes(calls);
  });

  it("says an answer it cannot read does not confirm anything, and may be tried again", async () => {
    const odd = [new Response("<html>", { status: 200 }), new Response(JSON.stringify({ result: { kind: "teleported" } }), { status: 200 }), new Response("null", { status: 200 })];
    const fetchImpl = vi.fn(async () => odd.shift()!);
    const { button } = setup(fetchImpl as never);
    for (let i = 0; i < 3; i++) {
      enter(button);
      await flush();
      expect(status()).toBe("The server's answer was not understood, so the booking isn't confirmed. Check the Board, then try again.");
    }
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("lets the scheduler try again after a network failure, and says nothing was confirmed", async () => {
    const fetchImpl = vi.fn().mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce(new Response(JSON.stringify(WON)));
    const { button, show } = setup(fetchImpl as never);
    enter(button);
    await flush();
    expect(screen.getByText("Couldn't reach the server, so the booking isn't confirmed. Check the Board, then try again.")).toBeTruthy();
    enter(button);
    await flush();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(phase()).toBe("confirming");
    show(booked());
    expect(phase()).toBe("done");
  });

  it("gives up on a request that never answers, says so, and lets the scheduler try again", async () => {
    const aborted: AbortSignal[] = [];
    const fetchImpl = vi.fn((_url: string, init?: RequestInit) => { aborted.push(init!.signal!); return new Promise<Response>(() => {}); });
    const { button } = setup(fetchImpl as never);
    enter(button);
    act(() => vi.advanceTimersByTime(APPROVE_TIMEOUT_MS - 1));
    expect(phase()).toBe("booking");
    act(() => vi.advanceTimersByTime(1));
    await flush();
    expect(aborted[0]!.aborted).toBe(true);
    expect(phase()).toBe("failed");
    expect(status()).toBe("The server took too long to answer, so the booking isn't confirmed. Check the Board, then try again.");
    enter(button);
    await flush();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("ignores an answer that arrives after its request was given up on", async () => {
    const pending: ((r: Response) => void)[] = [];
    const fetchImpl = vi.fn(() => new Promise<Response>((r) => { pending.push(r); }));
    const { button } = setup(fetchImpl as never);
    enter(button);
    act(() => vi.advanceTimersByTime(APPROVE_TIMEOUT_MS));
    await flush();
    enter(button);
    await flush();
    await act(async () => pending[1]!(new Response(JSON.stringify(reply({ kind: "lost", winnerFirstName: "Grace" })))));
    await act(async () => pending[0]!(new Response(JSON.stringify(WON)))); // the stale first answer
    expect(status()).toBe("Not booked: Grace took the shift first.");
  });
});

describe("ApprovalCard: bound to the Board it was shown", () => {
  it("is locked while the stream is not live, and says why", async () => {
    const { fetchImpl, button, show } = setup(respond(200, WON), { live: false });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText("Reconnecting to the Board…")).toBeTruthy();
    enter(button);
    fireEvent.click(button, { detail: 0 });
    fireEvent.keyDown(button, { key: " " });
    act(() => vi.advanceTimersByTime(1000));
    await flush();
    expect(fetchImpl).not.toHaveBeenCalled();
    show(held, true);
    expect(button.getAttribute("aria-disabled")).toBeNull();
    enter(button);
    await flush();
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("cancels a hold in progress when the stream drops", async () => {
    const { fetchImpl, button, show } = setup();
    fireEvent.pointerDown(button, { button: 0 });
    act(() => vi.advanceTimersByTime(300));
    show(held, false);
    act(() => vi.advanceTimersByTime(2000));
    await flush();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("sends the call the scheduler saw, not the caregiver's name or whatever is held later", async () => {
    const { fetchImpl, button } = setup();
    enter(button);
    await flush();
    expect(JSON.parse(String(fetchImpl.mock.calls[0]![1]!.body))).toEqual({ attemptId: held.pending!.attemptId });
  });
});

describe("ApprovalCard: when the Board is slow to show the booking", () => {
  const sayWon = () => respond(200, WON);
  it("after 5 s with no matching receipt, says the booking was recorded, in mono, and still never says Booked", async () => {
    const { button } = setup(sayWon());
    enter(button);
    await flush();
    act(() => vi.advanceTimersByTime(4999));
    expect(status()).toBe("Approved. Waiting for the Board to show the booking…");
    act(() => vi.advanceTimersByTime(1));
    expect(status()).toMatch(/^Approved and recorded at 5:03:41\sa\.m\. The Board will show it when it reconnects\.$/);
    expect([...screen.getByRole("status").querySelectorAll(".voice-machine")].map((e) => e.textContent?.replace(/\s/g, " "))).toEqual(["5:03:41 a.m."]);
    expect(outsideTechnical()).not.toMatch(/bk_/);
    expect(document.querySelector("[data-technical]")).toBeNull(); // no booking id until the Board shows the receipt
    expect(document.querySelector("[data-phase]")!.textContent).not.toContain("Booked");
    expect(phase()).toBe("confirming");
  });

  it("says so at once when the stream is no longer live", async () => {
    const { button, show } = setup(sayWon());
    enter(button);
    await flush();
    show(held, false);
    expect(status()).toMatch(/^Approved and recorded at /);
  });

  it("the receipt still turns it into Booked afterwards, with the booking id and time in mono", async () => {
    const { button, show } = setup(sayWon());
    enter(button);
    await flush();
    act(() => vi.advanceTimersByTime(6000));
    show(booked());
    expect(phase()).toBe("done");
    expect(status()).toMatch(/^Booked Minh at 5:03:41\sa\.m\.$/);
    expect([...screen.getByRole("status").querySelectorAll(".voice-machine")].map((e) => e.textContent)).toHaveLength(1);
  });

  it.each([
    ["a network failure", () => vi.fn().mockRejectedValue(new TypeError("offline"))],
    ["a server error", () => respond(500, {})],
    ["a timeout", () => vi.fn(() => new Promise<Response>(() => {}))],
  ])("after %s, a matching receipt on the Board switches to the booked state", async (_n, make) => {
    const { button, show } = setup(make() as never);
    enter(button);
    act(() => vi.advanceTimersByTime(APPROVE_TIMEOUT_MS));
    await flush();
    expect(phase()).toBe("failed");
    show(booked());
    expect(phase()).toBe("done");
    expect(status()).toMatch(/^Booked Minh at /);
    expect(button.getAttribute("aria-disabled")).toBe("true");
  });

  it("a final refusal is never overturned by a receipt", async () => {
    const { button, show } = setup(respond(200, reply({ kind: "lost", winnerFirstName: "Grace" })));
    enter(button);
    await flush();
    show(booked());
    expect(phase()).toBe("failed");
  });
});

describe("ApprovalCard: the hold label stays readable and the progress is stepped", () => {
  it("draws the label twice: the real one in the base colour, and an aria-hidden copy that the fill reveals", () => {
    const { button } = setup();
    const hidden = button.querySelectorAll("[aria-hidden='true']");
    expect(hidden).toHaveLength(1);
    expect(hidden[0]!.textContent).toBe("Hold to confirm Minh");
    expect(button.textContent).toBe("Hold to confirm MinhHold to confirm Minh");
    expect(screen.getAllByRole("button", { name: "Hold to confirm Minh" })).toHaveLength(1);
  });

  it("says how far the hold has got in words, at a third and two thirds of the 600 ms", () => {
    const { button } = setup();
    fireEvent.keyDown(button, { key: " " });
    expect(status()).toBe("Keep holding…");
    act(() => vi.advanceTimersByTime(199));
    expect(status()).toBe("Keep holding…");
    act(() => vi.advanceTimersByTime(1));
    expect(status()).toBe("Still holding…");
    act(() => vi.advanceTimersByTime(200));
    expect(status()).toBe("Almost…");
  });

  it("starts again from the first words after an early release", () => {
    const { button } = setup();
    fireEvent.keyDown(button, { key: " " });
    act(() => vi.advanceTimersByTime(450));
    fireEvent.keyUp(button, { key: " " });
    fireEvent.keyDown(button, { key: " " });
    expect(status()).toBe("Keep holding…");
  });
});

describe("ApprovalCard: in the Board", () => {
  it("sits in Needs you, right under the shift card and before the people and the reasons (spec §3.5)", () => {
    const { container } = render(<BoardView board={held} now={new Date(held.asOf!)} snapping={false} source="sim" campaignId="cmp_demo_run" approval={<div data-testid="approval" />} />);
    const order = [...container.querySelectorAll("section[aria-label='Shift'], [data-testid='approval'], li[data-key], #why-heading")].map((e) => e.getAttribute("data-testid") ?? e.getAttribute("aria-label") ?? e.tagName);
    expect(order.slice(0, 2)).toEqual(["Shift", "approval"]);
    expect(screen.getByTestId("approval").closest("section")!.querySelector("h2")!.textContent).toBe("Needs you");
  });

  const snapshot = (canApprove: boolean): StreamSnapshot => ({ board: held, serverNow: held.asOf!, canApprove, source: "sim" });

  it("BoardPage locks the hold the moment the stream is reconnecting, and unlocks it when it is live again", () => {
    render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(true)));
    const button = screen.getByRole("button", { name: /Hold to confirm Minh/ });
    expect(button.getAttribute("aria-disabled")).toBeNull();
    act(() => FakeEventSource.latest().fail(0));
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText("Reconnecting to the Board…")).toBeTruthy();
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(true)));
    expect(button.getAttribute("aria-disabled")).toBeNull();
  });

  it.each([[true, undefined], [false, "true"]])("BoardPage hands the stream's canApprove=%s to the hold", (canApprove, disabled) => {
    render(<BoardPage campaignId="cmp_demo_run" deps={fakeDeps()} />);
    act(() => FakeEventSource.latest().emit("snapshot", snapshot(canApprove)));
    const button = screen.getByRole("button", { name: /Hold to confirm Minh/ });
    expect(button.getAttribute("aria-disabled") ?? undefined).toBe(disabled);
  });
});
