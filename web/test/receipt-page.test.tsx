import { render, screen } from "@testing-library/react";
import type { CampaignSummary, TryReceipt } from "@shared/api";
import { describe, expect, it, vi } from "vitest";
import { plainLanguageViolations } from "../src/words/plain-language";
import { ReceiptPage, zoneLine } from "../src/tryit/receipt-page";

const RUN = "A".repeat(22);
const base: TryReceipt = {
  runId: RUN, mode: "text", campaignId: "cmp_x", status: "FILLED", startedAt: "2026-12-12T10:00:00Z", endedAt: "2026-12-12T10:01:20Z", endReason: "finished",
  steps: [
    { eventId: 11, at: "2026-12-12T10:00:00Z", text: "Lan can't make it to Mrs. Alvarez's 8:00 a.m.–12:00 p.m. shift." },
    { eventId: 19, at: "2026-12-12T10:00:40Z", text: "Minh said yes." },
  ],
  booking: { result: "won", firstName: "Minh" },
  latency: { turns: 3, p50Ms: 1200, p95Ms: 2400, singleMs: null },
  transcript: [
    { speaker: "agent", text: "Hi Minh, this is Covered calling for Northfield Home Care.", at: "2026-12-12T10:00:30Z" },
    { speaker: "person", text: "<b>hi</b> yes I can take it", at: "2026-12-12T10:00:38Z" },
  ],
  tz: "America/New_York",
};
/** The default matcher folds a no-break space into a plain one; these lines must keep it. */
const exact = { normalizer: (s: string) => s };
const summary = { campaignId: "cmp_x", clientName: "Mrs. Alvarez" } as unknown as CampaignSummary;
/** Routes by URL: the receipt, and the run's summary for the header's shift line. */
const ok = (r: TryReceipt, s: CampaignSummary | null = summary) => vi.fn(async (input: RequestInfo | URL) => {
  const url = String(input);
  if (url.endsWith("/receipt")) return new Response(JSON.stringify(r), { status: 200 });
  return s ? new Response(JSON.stringify(s), { status: 200 }) : new Response("{}", { status: 500 });
});

describe("/r/:runId: the receipt", () => {
  it("a won run: the booking in words, the latency with its count, text mode, never Real calls", async () => {
    render(<ReceiptPage runId={RUN} fetchImpl={ok(base)} />);
    expect(await screen.findByText("Minh was booked.")).toBeTruthy();
    expect(screen.getByText("Median 1.2 s, slowest 2.4 s, over 3 replies", exact)).toBeTruthy();
    expect(screen.getAllByText("Text mode: no phone rang").length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toContain("Real calls");
    expect(screen.getAllByRole("heading", { level: 1 }).length).toBe(1);
    // The tool's result is in Technical details only; everything outside it is plain language.
    const details = document.querySelector("[data-technical]")!;
    expect(details.textContent).toContain("accept_shift returned won");
    const outside = document.querySelector("main")!.textContent!.replace(details.textContent!, "");
    expect(outside).not.toContain("accept_shift");
    expect(plainLanguageViolations(outside).map((v) => v.rule)).toEqual([]);
    expect(screen.getAllByText("Minh").length).toBeGreaterThan(0);
    expect(screen.queryByText("You")).toBeNull();
  });

  it("a shared shift: both were booked, each for their hours, by offer_partial", async () => {
    const at = (h: number) => new Date(Date.parse("2026-12-10T13:00:00.000Z") + h * 3_600_000).toISOString();
    const booking = { result: "won", firstName: "Rosa and Minh", parts: [{ firstName: "Rosa", startAt: at(0), endAt: at(2) }, { firstName: "Minh", startAt: at(2), endAt: at(4) }] };
    render(<ReceiptPage runId={RUN} fetchImpl={ok({ ...base, tz: "America/New_York", booking })} />);
    expect(await screen.findByText("Rosa and Minh were booked, each for part of the shift.")).toBeTruthy();
    const text = document.body.textContent!.replace(/\u00A0/g, " ");
    expect(text).toMatch(/Rosa, 8:00 a\.m\.–10:00 a\.m\./);
    expect(text).toMatch(/Minh, 10:00 a\.m\.–12:00 p\.m\./);
    expect(text).toContain("offer_partial returned won");
    expect(text).not.toContain("accept_shift");
  });

  it("a call-in run: the judge's call was real, they spoke as Lan, and the caregivers were simulated", async () => {
    render(<ReceiptPage runId={RUN} fetchImpl={ok({ ...base, mode: "call_in" })} />);
    expect(await screen.findByText("Call-in mode: you called Covered")).toBeTruthy();
    expect(screen.getByText("Your call was real. Minh, Rosa and Grace were simulated, so no other phone rang.")).toBeTruthy();
    expect(screen.getByText("You, as Lan")).toBeTruthy();
    expect(screen.queryByText("Text mode: no phone rang")).toBeNull();
  });

  it("a phone run says Phone mode: Covered called the judge's phone; a text run still says no phone rang", async () => {
    const { unmount } = render(<ReceiptPage runId={RUN} fetchImpl={ok({ ...base, mode: "phone" })} />);
    expect((await screen.findAllByText("Phone mode: Covered called the judge's phone")).length).toBeGreaterThan(0);
    expect(screen.queryByText("Text mode: no phone rang")).toBeNull();
    unmount();
    render(<ReceiptPage runId={RUN} fetchImpl={ok({ ...base, mode: "text" })} />);
    expect((await screen.findAllByText("Text mode: no phone rang")).length).toBeGreaterThan(0);
  });

  it("a phone run's receipt says which call was real: Minh's, and Rosa and Grace were simulated; a text run's never does", async () => {
    const { unmount } = render(<ReceiptPage runId={RUN} fetchImpl={ok({ ...base, mode: "phone" })} />);
    const label = await screen.findByText("Minh's call is real. Rosa and Grace are simulated.");
    // Above What happened, so nobody reads "Rosa picked up" as a real call first.
    const happened = screen.getByRole("heading", { level: 2, name: "What happened" });
    expect(label.compareDocumentPosition(happened) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    unmount();
    render(<ReceiptPage runId={RUN} fetchImpl={ok({ ...base, mode: "text" })} />);
    await screen.findByText("Minh said yes.", { selector: "li bdi" });
    expect(document.body.textContent).not.toContain("Minh's call is real");
  });

  it("What happened names the run's time zone in words, from the receipt's tz", async () => {
    const { unmount } = render(<ReceiptPage runId={RUN} fetchImpl={ok(base)} />);
    const note = await screen.findByText("Times are New York time.");
    expect(note.closest("section")!.querySelector("h2")!.textContent).toBe("What happened");
    unmount();
    render(<ReceiptPage runId={RUN} fetchImpl={ok({ ...base, tz: "America/Argentina/Buenos_Aires" })} />);
    expect(await screen.findByText("Times are Buenos Aires time.")).toBeTruthy();
  });

  it("zoneLine: a zone with no city reads as itself", () => {
    expect(zoneLine("UTC")).toBe("Times are UTC.");
    expect(zoneLine("America/New_York")).toBe("Times are New York time.");
  });

  it("an early end says why in What happened: Covered stopped the calls, never that the caller took it back (ruling R23)", async () => {
    const stopped: TryReceipt = {
      ...base, status: "CANCELLED", endReason: "time_limit", booking: null,
      steps: [base.steps[0]!, { eventId: 40, at: "2026-12-12T10:05:00Z", text: "Covered stopped the calls: this Try it run reached its time limit." }],
    };
    render(<ReceiptPage runId={RUN} fetchImpl={ok(stopped)} />);
    const line = await screen.findByText("Covered stopped the calls: this Try it run reached its time limit.", { selector: "li bdi" });
    expect(line.closest("section")!.querySelector("h2")!.textContent).toBe("What happened");
    expect(document.body.textContent).not.toContain("took the call-out back");
    expect(screen.getByText("Nobody was booked in this run.")).toBeTruthy();
  });

  it("the header's shift line comes from the run's summary, and is left out when that fails", async () => {
    const { unmount } = render(<ReceiptPage runId={RUN} fetchImpl={ok(base)} />);
    expect(await screen.findByText("Mrs. Alvarez", { selector: "bdi" })).toBeTruthy();
    unmount();
    render(<ReceiptPage runId={RUN} fetchImpl={ok(base, null)} />);
    await screen.findByText("Minh said yes.", { selector: "li bdi" });
    expect(screen.queryByText("Mrs. Alvarez", { selector: "bdi" })).toBeNull();
  });

  it("one timed reply, and none", async () => {
    const { unmount } = render(<ReceiptPage runId={RUN} fetchImpl={ok({ ...base, latency: { turns: 1, p50Ms: null, p95Ms: null, singleMs: 900 } })} />);
    expect(await screen.findByText("0.9 s, from one reply", exact)).toBeTruthy();
    unmount();
    render(<ReceiptPage runId={RUN} fetchImpl={ok({ ...base, booking: null, latency: { turns: 0, p50Ms: null, p95Ms: null, singleMs: null } })} />);
    expect(await screen.findByText("No replies were timed in this run.")).toBeTruthy();
    expect(screen.getByText("Nobody was booked in this run.")).toBeTruthy();
  });

  it("expired or unknown: says so and offers a new run", async () => {
    render(<ReceiptPage runId={RUN} fetchImpl={vi.fn(async () => new Response(JSON.stringify({ error: "not_found", message: "No run with this id." }), { status: 404 }))} />);
    expect(await screen.findByText("This run has expired or never existed. Runs are kept for 7 days.")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Start your own/ }).getAttribute("href")).toBe("/try");
  });

  it("a network error shows the error box with a retry", async () => {
    render(<ReceiptPage runId={RUN} fetchImpl={vi.fn(async () => { throw new TypeError("offline"); })} />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Try again/ })).toBeTruthy();
  });

  it("what the judge typed renders as text, never markup", async () => {
    render(<ReceiptPage runId={RUN} fetchImpl={ok(base)} />);
    expect(await screen.findByText(/<b>hi<\/b> yes I can take it/)).toBeTruthy();
    expect(document.querySelector("main b")).toBeNull();
  });

  it("event ids appear only inside Technical details", async () => {
    const { container } = render(<ReceiptPage runId={RUN} fetchImpl={ok(base)} />);
    await screen.findByText("Minh said yes.", { selector: "li bdi" });
    const details = container.querySelector("details");
    expect(details?.textContent).toContain("19");
    const outside = container.textContent!.replace(details?.textContent ?? "", "");
    expect(outside).not.toMatch(/\b19\b|cmp_x/);
  });
});
