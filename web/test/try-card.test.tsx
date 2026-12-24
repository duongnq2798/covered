import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TryCardPage } from "../src/tryit/try-card-page";

afterEach(() => { sessionStorage.clear(); window.history.pushState(null, "", "/"); });

describe("/try: the card", () => {
  it("says what you play, that it's text mode, and that anyone with the link can read the run", () => {
    render(<TryCardPage fetchImpl={(async () => new Response("{}", { status: 500 })) as typeof fetch} />);
    expect(screen.getByRole("heading", { level: 1, name: "Be the replacement" })).toBeTruthy();
    expect(screen.getByText(/Text mode: you type, Covered answers\. No phone rings\./)).toBeTruthy();
    expect(screen.getByText(/anyone with its link can read it/)).toBeTruthy();
  });

  it("Start creates a run, keeps the write key in this tab only, and opens the run", async () => {
    const fetchImpl = vi.fn(async (_url: string) => new Response(JSON.stringify({ runId: "A".repeat(22), writeKey: "k".repeat(43) }), { status: 201 }));
    render(<TryCardPage fetchImpl={fetchImpl as unknown as typeof fetch} />);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    fireEvent.click(screen.getByRole("button", { name: /Start|Starting/ })); // a double click starts one run
    await waitFor(() => expect(window.location.pathname).toBe(`/try/${"A".repeat(22)}`));
    expect(fetchImpl.mock.calls.filter(([u]) => u === "/api/try/runs")).toHaveLength(1);
    expect(sessionStorage.getItem(`try:${"A".repeat(22)}`)).toBe("k".repeat(43));
    expect(localStorage.length).toBe(0);
    expect(window.location.href).not.toContain("k".repeat(43));
  });

  it.each([
    ["daily_budget", 503, "Today's live demo budget is used up. Watch a recorded run, or come back after midnight UTC."],
    ["ip_limit", 429, "You've tried it a few times today. Watch a recorded run, or come back tomorrow."],
    ["busy", 503, "A few people are trying it right now. Try again in a minute."],
  ])("refused (%s): says why in plain words and offers the recorded run", async (error, status, message) => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error, message }), { status }));
    render(<TryCardPage fetchImpl={fetchImpl} />);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Watch the simulated run" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain(message);
  });

  it("a network failure says so and lets you try again", async () => {
    const fetchImpl = vi.fn(async () => { throw new TypeError("offline"); });
    render(<TryCardPage fetchImpl={fetchImpl} />);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(await screen.findByText("Covered could not be reached. Check your connection, then try again.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start" })).toBeTruthy();
  });

  describe("phone mode", () => {
    const options = (phone: unknown) => new Response(JSON.stringify({ phone }), { status: 200 });
    const CONSENT = "This is my phone, and I agree to get one call from Covered now.";
    const fill = async () => {
      fireEvent.click(await screen.findByRole("radio", { name: "Call my phone" }));
      fireEvent.change(screen.getByLabelText("Access code"), { target: { value: "judge-code-123" } });
      fireEvent.change(screen.getByLabelText("Your phone number"), { target: { value: "(201) 555-0123" } });
      fireEvent.change(screen.getByLabelText("Country"), { target: { value: "US" } });
      fireEvent.click(screen.getByRole("checkbox", { name: CONSENT }));
    };

    it("the choice is in the first render, hidden until phone mode is known (the server marks /try so CSS shows it at once)", () => {
      const { container } = render(<TryCardPage fetchImpl={(() => new Promise<Response>(() => {})) as typeof fetch} />);
      const fieldset = container.querySelector("fieldset");
      expect(fieldset?.hasAttribute("hidden")).toBe(true);
      expect(screen.queryByRole("radio")).toBeNull();
    });

    it("without phone mode the card is unchanged: no 'Call my phone' choice", async () => {
      const fetchImpl = vi.fn(async (url: string) => (url === "/api/try/options" ? options(null) : new Response("{}", { status: 500 })));
      render(<TryCardPage fetchImpl={fetchImpl as unknown as typeof fetch} />);
      await waitFor(() => expect(fetchImpl).toHaveBeenCalledWith("/api/try/options"));
      expect(screen.queryByRole("radio", { name: "Call my phone" })).toBeNull();
      expect(screen.getByRole("button", { name: "Start" })).toBeTruthy();
    });

    it("a refusal with a blank message falls back to the card's own words", async () => {
      const fetchImpl = vi.fn(async (url: string) => (url === "/api/try/options"
        ? options({ countries: ["US"] })
        : new Response(JSON.stringify({ error: "bad_code", message: "   " }), { status: 403 })));
      render(<TryCardPage fetchImpl={fetchImpl as unknown as typeof fetch} />);
      await fill();
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
      expect(await screen.findByText("That access code isn't right.")).toBeTruthy();
    });

    describe("call-in (the judge calls Covered)", () => {
      const callIn = { number: "+12015550123", display: "+1 (201) 555-0123" };
      const withCallIn = (phone: unknown = null) => vi.fn(async (_url: string) => new Response(JSON.stringify({ phone, callIn }), { status: 200 }));
      const openPanel = async (lookup: () => Response) => {
        const fetchImpl = vi.fn(async (url: string, _init?: RequestInit) => (url === "/api/try/receipt-code" ? lookup() : new Response(JSON.stringify({ phone: null, callIn }), { status: 200 })));
        render(<TryCardPage fetchImpl={fetchImpl as unknown as typeof fetch} />);
        await screen.findByRole("radio", { name: "Call Covered" });
        await waitFor(() => { fireEvent.click(screen.getByRole("radio", { name: "Call Covered" })); expect(screen.getByRole("link", { name: callIn.display })).toBeTruthy(); });
        return fetchImpl;
      };

      it("after the call, the receipt code opens the receipt", async () => {
        const fetchImpl = await openPanel(() => new Response(JSON.stringify({ runId: "B".repeat(22) }), { status: 200 }));
        fireEvent.change(screen.getByLabelText("Receipt code"), { target: { value: "482 157" } });
        fireEvent.click(screen.getByRole("button", { name: "Open my receipt" }));
        await waitFor(() => expect(window.location.pathname).toBe(`/r/${"B".repeat(22)}`));
        const [, init] = fetchImpl.mock.calls.find(([u]) => u === "/api/try/receipt-code")!;
        expect(JSON.parse(String(init!.body))).toEqual({ code: "482157" });
      });

      it("a wrong receipt code says so in plain words, next to the field", async () => {
        await openPanel(() => new Response(JSON.stringify({ error: "bad_receipt_code", message: "x" }), { status: 404 }));
        fireEvent.change(screen.getByLabelText("Receipt code"), { target: { value: "000000" } });
        fireEvent.click(screen.getByRole("button", { name: "Open my receipt" }));
        const alert = await screen.findByText("No receipt has that code. Check the six digits; receipts are kept for 7 days.");
        expect(screen.getByLabelText("Receipt code").getAttribute("aria-describedby")).toContain(alert.id);
      });

      it("fewer than six digits is caught before anything is sent", async () => {
        const fetchImpl = await openPanel(() => new Response("{}", { status: 500 }));
        fireEvent.change(screen.getByLabelText("Receipt code"), { target: { value: "48" } });
        fireEvent.click(screen.getByRole("button", { name: "Open my receipt" }));
        expect(await screen.findByText("The receipt code has six digits.")).toBeTruthy();
        expect(fetchImpl.mock.calls.some(([u]) => u === "/api/try/receipt-code")).toBe(false);
      });


      it("offers 'Call Covered' and no 'Call my phone' when no country can be called", async () => {
        render(<TryCardPage fetchImpl={withCallIn() as unknown as typeof fetch} />);
        expect(await screen.findByRole("radio", { name: "Call Covered" })).toBeTruthy();
        expect(screen.queryByRole("radio", { name: "Call my phone" })).toBeNull();
        expect((screen.getByRole("radio", { name: "Type" }) as HTMLInputElement).checked).toBe(true);
      });

      it("shows the number to call, the access-code step and what happens; there is nothing to start here", async () => {
        const fetchImpl = withCallIn();
        render(<TryCardPage fetchImpl={fetchImpl as unknown as typeof fetch} />);
        fireEvent.click(await screen.findByRole("radio", { name: "Call Covered" }));
        const link = screen.getByRole("link", { name: "+1 (201) 555-0123" });
        expect(link.getAttribute("href")).toBe("tel:+12015550123");
        expect(link.closest("p")!.textContent).toBe("Call +1 (201) 555-0123 from your phone");
        expect(screen.getByText(/You're Lan, a caregiver, and you're sick today\./)).toBeTruthy();
        const steps = screen.getByRole("list", { name: "What happens on the call" });
        expect(steps.textContent).toMatch(/access code\. Enter it on your keypad and press #, or say it\./);
        expect(steps.textContent).toMatch(/follow a script, so no other phone rings/);
        expect(steps.textContent).toMatch(/Stay on the line/);
        expect(screen.getByText(/never calls you back/)).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
        expect(screen.queryByLabelText("Access code")).toBeNull();
        expect(fetchImpl.mock.calls.filter(([u]) => u === "/api/try/runs")).toHaveLength(0);
        fireEvent.click(screen.getByRole("radio", { name: "Type" }));
        expect(screen.getByRole("button", { name: "Start" })).toBeTruthy();
        expect(screen.queryByRole("link", { name: "+1 (201) 555-0123" })).toBeNull();
      });

      it("keeps 'Call my phone' for countries the server can still call", async () => {
        render(<TryCardPage fetchImpl={withCallIn({ countries: ["VN"] }) as unknown as typeof fetch} />);
        expect(await screen.findByRole("radio", { name: "Call Covered" })).toBeTruthy();
        expect(screen.getByRole("radio", { name: "Call my phone" })).toBeTruthy();
      });

      it("ignores a call-in answer that is not a number", async () => {
        const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ phone: null, callIn: { number: "<b>", display: 3 } }), { status: 200 }));
        render(<TryCardPage fetchImpl={fetchImpl as unknown as typeof fetch} />);
        await waitFor(() => expect(fetchImpl).toHaveBeenCalled());
        expect(screen.queryByRole("radio", { name: "Call Covered" })).toBeNull();
      });
    });

    it("an options fetch that fails offers nothing new", async () => {
      const fetchImpl = vi.fn(async () => { throw new TypeError("offline"); });
      render(<TryCardPage fetchImpl={fetchImpl as unknown as typeof fetch} />);
      await waitFor(() => expect(fetchImpl).toHaveBeenCalled());
      expect(screen.queryByRole("radio")).toBeNull();
    });

    it("with phone mode: choose 'Call my phone', fill the form, Start posts the phone part as JSON", async () => {
      const fetchImpl = vi.fn(async (url: string, _init?: RequestInit) => {
        if (url === "/api/try/options") return options({ countries: ["US", "CA"] });
        return new Response(JSON.stringify({ runId: "B".repeat(22), writeKey: "k".repeat(43) }), { status: 201 });
      });
      render(<TryCardPage fetchImpl={fetchImpl as unknown as typeof fetch} />);
      expect(await screen.findByRole("radio", { name: "Type" })).toBeTruthy();
      fireEvent.click(screen.getByRole("radio", { name: "Call my phone" }));
      expect(screen.getByText(/Phone mode: Covered calls the number you give, once, now\./)).toBeTruthy();
      expect((screen.getByLabelText("Access code") as HTMLInputElement).type).toBe("password");
      expect((screen.getByLabelText("Access code") as HTMLInputElement).autocomplete).toBe("off");
      await fill();
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
      await waitFor(() => expect(window.location.pathname).toBe(`/try/${"B".repeat(22)}`));
      const [, init] = fetchImpl.mock.calls.find(([u]) => u === "/api/try/runs")!;
      expect(JSON.parse(String(init!.body))).toEqual({ phone: { accessCode: "judge-code-123", number: "(201) 555-0123", country: "US", consent: true } });
      expect(window.location.href).not.toContain("judge-code");
      expect(window.location.href).not.toContain("555");
      expect(localStorage.length).toBe(0);
    });

    it("the text fine print shows only while Type is chosen", async () => {
      const fetchImpl = vi.fn(async (_url: string) => options({ countries: ["US"] }));
      render(<TryCardPage fetchImpl={fetchImpl as unknown as typeof fetch} />);
      fireEvent.click(await screen.findByRole("radio", { name: "Call my phone" }));
      expect(screen.queryByText(/Text mode: you type/)).toBeNull();
      fireEvent.click(screen.getByRole("radio", { name: "Type" }));
      expect(screen.getByText(/Text mode: you type/)).toBeTruthy();
      expect(screen.queryByLabelText("Access code")).toBeNull();
    });

    it("Start without the tick asks first and sends nothing", async () => {
      const fetchImpl = vi.fn(async (_url: string) => options({ countries: ["US"] }));
      render(<TryCardPage fetchImpl={fetchImpl as unknown as typeof fetch} />);
      fireEvent.click(await screen.findByRole("radio", { name: "Call my phone" }));
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
      expect(screen.getByRole("status").textContent).toContain("Tick the box to confirm this is your phone.");
      expect(fetchImpl.mock.calls.filter(([u]) => u === "/api/try/runs")).toHaveLength(0);
    });

    it.each([
      ["bad_code", 403, "That access code isn't right."],
      ["number_limit", 429, "Phone mode is limited to 2 calls per number per day. Try text mode, or come back tomorrow."],
    ])("a phone refusal (%s) shows the server's words", async (error, status, message) => {
      const fetchImpl = vi.fn(async (url: string) => (url === "/api/try/options"
        ? options({ countries: ["US", "CA"] })
        : new Response(JSON.stringify({ error, message }), { status })));
      render(<TryCardPage fetchImpl={fetchImpl as unknown as typeof fetch} />);
      await fill();
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
      expect(await screen.findByText(message)).toBeTruthy();
      expect(screen.getByRole("status").textContent).toContain(message);
      expect(screen.getByRole("button", { name: "Start" })).toBeTruthy();
    });
  });
});
