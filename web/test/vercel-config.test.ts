// @vitest-environment node
import { PAGE_DEFS } from "@shared/routes";
import { describe, expect, it } from "vitest";
import { SECURITY_HEADERS } from "../../src/web/static";
import { SERVER_ORIGIN, vercelConfig } from "../scripts/vercel";

// Owner, 2026-12-12: the web pages alone on Vercel. Their headers and URLs come from the server's own rules, so they cannot drift.
describe("vercel.json, generated from the server's own rules", () => {
  const config = vercelConfig();
  it("sends every page the server's security headers, plus the two it sets on every response", () => {
    const all = config.headers.find((h) => h.source === "/(.*)")!;
    expect(Object.fromEntries(all.headers.map((h) => [h.key, h.value]))).toEqual({ ...SECURITY_HEADERS, "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" });
  });
  it("hashed assets are cached for a year, fonts for a day", () => {
    expect(config.headers).toContainEqual({ source: "/assets/(.*)", headers: [{ key: "cache-control", value: "public, max-age=31536000, immutable" }] });
    expect(config.headers).toContainEqual({ source: "/fonts/(.*)", headers: [{ key: "cache-control", value: "public, max-age=86400" }] });
  });
  it("maps every page of the route table to the file the server sends for it; the recorded replay first", () => {
    expect(config.rewrites).toEqual([
      { source: "/status", destination: "/status.html" },
      { source: "/sign-in", destination: "/sign-in.html" },
      { source: "/board/:id", destination: "/board.html" },
      { source: "/campaigns/cmp_demo_run/replay", destination: "/replay-recorded.html" },
      { source: "/campaigns/:id/replay", destination: "/replay.html" },
      { source: "/invite/:token", destination: "/invite.html" },
      { source: "/try", destination: "/try.html" },
      { source: "/try/:id", destination: "/try-run.html" },
      { source: "/r/:id", destination: "/receipt.html" },
      { source: "/docs", destination: "/docs.html" },
      { source: "/privacy", destination: "/privacy.html" },
      { source: "/terms", destination: "/terms.html" },
    ]);
    expect(PAGE_DEFS.filter((d) => d.name !== "landing")).toHaveLength(11); // a new page must be added above
  });
  it("is a plain static site: no build on Vercel, no functions, clean URLs off (the rewrites are exact)", () => {
    expect(config).toMatchObject({ buildCommand: null, framework: null, cleanUrls: false, trailingSlash: false });
  });
  it("sends Try it to a plain https origin, the shape the pages accept (web/src/site.ts)", () => {
    const url = new URL(SERVER_ORIGIN);
    expect(url.protocol).toBe("https:");
    expect(url.origin).toBe(SERVER_ORIGIN);
  });
});
