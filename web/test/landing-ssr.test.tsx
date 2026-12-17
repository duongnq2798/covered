// @vitest-environment node
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LandingPage } from "../src/pages/landing-page";

describe("LandingPage on the server (the prerender, Task 15)", () => {
  it("renders the run's first frame with no window, matchMedia or document", () => {
    expect(typeof window).toBe("undefined");
    const html = renderToString(<LandingPage />);
    expect(html).toMatch(/<h1[^>]*>Every <span[^>]*>call-out<\/span> leaves a receipt\.<\/h1>/);
    // The hero's receipt is the finished record of the run; the run's frame below starts at its first frame.
    expect(html).toContain('aria-labelledby="receipt-title"');
    expect(html).toContain('data-warm="off"');
    expect(html).toContain("Called in sick \u00B7 5:02\u00A0a.m.");
    expect(html).toContain("At 5:02:00\u00A0a.m.: Lan called in sick. Minh: Ringing\u2026");
    expect(html).not.toContain('data-warm="on"'); // the first paint is the first frame
    expect(html).toMatch(/<p class="[^"]*_stamp_[^"]*" data-state="hidden">/); // no stamp yet (its reserve copies are in the markup, hidden)
    expect(html).not.toContain("<details open");
    expect(html.match(/<h1/g)).toHaveLength(1);
  });
});
