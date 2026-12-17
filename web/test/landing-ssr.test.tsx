// @vitest-environment node
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LandingPage } from "../src/pages/landing-page";

describe("LandingPage on the server (the prerender, Task 15)", () => {
  it("renders the run's first frame with no window, matchMedia or document", () => {
    expect(typeof window).toBe("undefined");
    const html = renderToString(<LandingPage />);
    expect(html).toContain("Call in sick.");
    expect(html).toContain("Go back to bed.");
    expect(html).toContain('data-warm="off"');
    expect(html).toContain("Called in sick \u00B7 5:02\u00A0a.m.");
    expect(html).toContain("At 5:02:00\u00A0a.m.: Lan called in sick. Minh: Ringing\u2026");
    expect(html).not.toContain('data-warm="on"'); // the first paint is the first frame
    expect(html).not.toMatch(/<strong>Covered in \d/); // no stamp (every feed row is in the markup, hidden, so match the stamp only)
    expect(html).not.toContain("<details open");
    expect(html.match(/<h1/g)).toHaveLength(1);
  });
});
