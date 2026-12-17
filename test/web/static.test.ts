import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { matchPage, PAGE_DEFS } from "../../src/shared/routes.js";
import { resolveInside } from "../../src/web/static.js";
import { demoStory } from "../shared/story.js";
import { liveTestConfig } from "../support/twilio-driver.js";
import { addStory, rig } from "./rig.js";

function fakeBuild(o: { withApp?: boolean } = {}) {
  const parent = mkdtempSync(join(tmpdir(), "covered-web-"));
  writeFileSync(join(parent, "secret.txt"), "TOP SECRET");
  const root = join(parent, "web");
  mkdirSync(join(root, "assets"), { recursive: true });
  mkdirSync(join(root, "fonts"), { recursive: true });
  writeFileSync(join(root, "index.html"), "<!doctype html><title>landing</title>");
  if (o.withApp !== false) writeFileSync(join(root, "app.html"), "<!doctype html><title>app</title>");
  writeFileSync(join(root, "assets", "index-AbC123.js"), "console.log(1)");
  writeFileSync(join(root, "assets", "geist-latin-600-normal-XyZ.woff2"), "wOF2");
  writeFileSync(join(root, "assets", "morning-900-XyZ.webp"), "RIFF");
  writeFileSync(join(root, "fonts", "OFL-geist.txt"), "SIL Open Font License");
  writeFileSync(join(root, "favicon.svg"), "<svg/>");
  writeFileSync(join(root, "robots.txt"), "User-agent: *");
  return root;
}

describe("resolveInside", () => {
  it("keeps paths inside the folder and refuses escapes, NUL bytes and broken escapes", () => {
    const dir = join(tmpdir(), "x");
    expect(resolveInside(dir, "a/b.js")).toBe(join(dir, "a", "b.js"));
    for (const bad of ["../secret.txt", "%2e%2e/secret.txt", "a/../../secret.txt", "a%00.js", "%E0%A4%A", "", "/"]) expect(resolveInside(dir, bad), bad).toBeNull();
  });
});

describe("the web app", () => {
  it("serves the prerendered landing at / and app.html for the other pages, never cached, with a strict CSP", async () => {
    const { app } = await rig({ webRoot: fakeBuild() });
    const home = await app.inject({ method: "GET", url: "/" });
    expect([home.statusCode, home.body]).toEqual([200, "<!doctype html><title>landing</title>"]);
    expect(home.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(home.headers["cache-control"]).toBe("no-cache");
    expect(home.headers["content-security-policy"]).toContain("default-src 'self'");
    expect(home.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(home.headers["content-security-policy"]).not.toMatch(/https?:/);
    for (const url of ["/board/cmp_1", "/campaigns/cmp_1/replay", "/status", "/status/"]) {
      const res = await app.inject({ method: "GET", url });
      expect([url, res.statusCode, res.body]).toEqual([url, 200, "<!doctype html><title>app</title>"]);
    }
    expect((await app.inject({ method: "HEAD", url: "/" })).statusCode).toBe(200);
  });

  it("sends each page its own HTML when the build wrote one: prerendered /status and recorded replay, chunk-preloading shells", async () => {
    const root = fakeBuild();
    for (const name of ["status", "replay-recorded", "replay", "board", "sign-in", "invite", "try", "try-run", "receipt"]) writeFileSync(join(root, `${name}.html`), `<!doctype html><title>${name}</title>`);
    const { app } = await rig({ webRoot: root });
    for (const [url, name] of [
      ["/status", "status"], ["/campaigns/cmp_demo_run/replay", "replay-recorded"], ["/campaigns/cmp_1/replay", "replay"],
      ["/board/cmp_1", "board"], ["/sign-in", "sign-in"], [`/invite/${"t".repeat(43)}`, "invite"], ["/try", "try"], [`/try/${"r".repeat(22)}`, "try-run"], [`/r/${"r".repeat(22)}`, "receipt"], ["/", "landing"], ["/nope", "app"],
    ] as const) {
      const res = await app.inject({ method: "GET", url });
      expect([url, res.statusCode, res.body]).toEqual([url, url === "/nope" ? 404 : 200, `<!doctype html><title>${name}</title>`]);
      expect(res.headers["content-security-policy"], url).toContain("default-src 'self'");
    }
  });

  it("answers unknown pages with the app shell and status 404, and unknown API routes with JSON", async () => {
    const { app } = await rig({ webRoot: fakeBuild() });
    for (const url of ["/nope", "/board/a/b", "/board/..%2F..%2Fsecret.txt", `/board/${"x".repeat(500)}`]) {
      const res = await app.inject({ method: "GET", url });
      expect([url, res.statusCode, res.body]).toEqual([url, 404, "<!doctype html><title>app</title>"]);
    }
    const api = await app.inject({ method: "GET", url: "/api/nope" });
    expect([api.statusCode, api.json()]).toEqual([404, { error: "not_found", message: "No such API route." }]);
    expect((await app.inject({ method: "POST", url: "/nope" })).statusCode).toBe(404);
  });

  it("serves hashed assets for a year and refuses to leave the build folder", async () => {
    const { app } = await rig({ webRoot: fakeBuild() });
    const js = await app.inject({ method: "GET", url: "/assets/index-AbC123.js" });
    expect([js.statusCode, js.body]).toEqual([200, "console.log(1)"]);
    expect(js.headers["content-type"]).toBe("text/javascript; charset=utf-8");
    expect(js.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    expect((await app.inject({ method: "GET", url: "/assets/geist-latin-600-normal-XyZ.woff2" })).headers["content-type"]).toBe("font/woff2");
    const photo = await app.inject({ method: "GET", url: "/assets/morning-900-XyZ.webp" });
    expect([photo.headers["content-type"], photo.headers["cache-control"]]).toEqual(["image/webp", "public, max-age=31536000, immutable"]);
    expect((await app.inject({ method: "GET", url: "/fonts/OFL-geist.txt" })).body).toContain("Open Font License");
    expect((await app.inject({ method: "GET", url: "/favicon.svg" })).headers["content-type"]).toBe("image/svg+xml");
    expect((await app.inject({ method: "GET", url: "/robots.txt" })).statusCode).toBe(200);
    for (const url of ["/assets/index-AbC123.js/", "/assets/missing.js", "/assets/../../secret.txt", "/assets/%2e%2e/%2e%2e/secret.txt", "/fonts/..%2F..%2Fsecret.txt", "/assets/"]) {
      const res = await app.inject({ method: "GET", url });
      expect(res.statusCode, url).toBe(404);
      expect(res.body, url).not.toContain("TOP SECRET");
    }
  });

  it("falls back to index.html before app.html exists, and says how to build when nothing exists", async () => {
    const { app } = await rig({ webRoot: fakeBuild({ withApp: false }) });
    expect((await app.inject({ method: "GET", url: "/status" })).body).toBe("<!doctype html><title>landing</title>");
    const empty = mkdtempSync(join(tmpdir(), "covered-empty-"));
    const { app: bare } = await rig({ webRoot: empty });
    const res = await bare.inject({ method: "GET", url: "/" });
    expect(res.statusCode).toBe(503);
    expect(res.body).toBe("The web app is not built yet. Run: npm run web:build");
  });

  it("adds nosniff and no-referrer to every response, the API included", async () => {
    const { app } = await rig({ webRoot: fakeBuild() });
    const res = await app.inject({ method: "GET", url: "/api/status" });
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
  });

  it("serves nothing when webRoot is null", async () => {
    const { app } = await rig({ webRoot: null });
    expect((await app.inject({ method: "GET", url: "/" })).statusCode).toBe(404);
  });
});

describe("one route table for the client router and the server fallback", () => {
  const ids = ["cmp_1", "cmp_demo_run", "a-b_C9"];
  const sample = (d: (typeof PAGE_DEFS)[number], id: string) => (d.param?.key === "token" ? "t".repeat(43) : d.param?.key === "runId" ? "r".repeat(22) : id);
  const table = PAGE_DEFS.flatMap((d) => (d.param ? ids.map((id) => d.path(sample(d, id))) : [d.path("")]));
  const nonRoutes = ["/nope", "/run/", "/run/bad id", "/board", "/board/", "/board/a/b", "/board/bad%20id", "/board/a.b", "/campaigns/cmp_1", "/campaigns/x/y/replay", "/campaigns/bad.id/replay", "/status/x", "/try/short", "/r/short", "/r", "/index.html", "/app.html"];

  it("answers the app for exactly the paths matchPage accepts, and 404 with the app shell for everything else", async () => {
    const { app } = await rig({ webRoot: fakeBuild() });
    for (const url of [...table, ...table.map((p) => (p === "/" ? p : `${p}/`)), ...nonRoutes]) {
      const res = await app.inject({ method: "GET", url });
      const isPage = matchPage(url.split("?")[0]!) !== null;
      const want = isPage ? 200 : 404;
      expect([url, res.statusCode], url).toEqual([url, want]);
      if (url === "/index.html" || url === "/app.html") continue;
      expect(res.body, url).toBe(url === "/" ? "<!doctype html><title>landing</title>" : "<!doctype html><title>app</title>");
    }
    for (const url of table) expect(matchPage(url), url).not.toBeNull();
    for (const url of nonRoutes) expect(matchPage(url), url).toBeNull();
  });
});

describe("API and Twilio paths never become the app", () => {
  it("keeps a JSON 404 for an unknown /api path and for unknown Twilio-side GETs", async () => {
    const { app } = await rig({ webRoot: fakeBuild() });
    for (const url of ["/api/nope", "/api/campaigns/x/nope", "/twilio/anything", "/twilio/", "/twiml/inbound", "/relay/nope"]) {
      const res = await app.inject({ method: "GET", url });
      expect([url, res.statusCode, res.headers["content-type"]], url).toEqual([url, 404, "application/json; charset=utf-8"]);
      expect(res.body, url).not.toContain("<title>");
    }
  });

  it("keeps the API's own bad_request answer for a malformed URL under /api/", async () => {
    const { app } = await rig({ webRoot: fakeBuild() });
    const res = await app.inject({ method: "GET", url: "/api/campaigns/%E0%A4%A/stream" });
    expect([res.statusCode, res.json()]).toEqual([400, { error: "bad_request", message: "The request URL is malformed." }]);
  });
});

describe("the stream with a web root", () => {
  it("still streams with its own headers and no content-length", async () => {
    const { app, events } = await rig({ webRoot: fakeBuild(), streamTiming: { heartbeatMs: 50, pollMs: 50 } });
    addStory(events, demoStory().events);
    await app.listen({ port: 0, host: "127.0.0.1" });
    try {
      const ctrl = new AbortController();
      const res = await fetch(`http://127.0.0.1:${(app.server.address() as AddressInfo).port}/api/campaigns/cmp_1/stream`, { headers: { accept: "text/event-stream" }, signal: ctrl.signal });
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toMatch(/^text\/event-stream/);
      expect(res.headers.get("content-length")).toBeNull();
      expect(res.headers.get("content-encoding")).toBeNull();
      expect(res.headers.get("cache-control")).toContain("no-cache");
      expect(res.headers.get("x-accel-buffering")).toBe("no");
      const { value } = await res.body!.getReader().read();
      expect(new TextDecoder().decode(value)).toContain("event: snapshot");
      ctrl.abort();
    } finally {
      await app.close();
    }
  });
});

/** A raw request: fetch and inject normalise dot segments, node:http sends the path exactly as written. */
function raw(port: number, path: string, headers: Record<string, string> = {}): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, headers }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on("error", reject);
    req.end();
  });
}

describe("path traversal over real HTTP", () => {
  it("never returns a file from outside the build folder, with the dot segments sent raw", async () => {
    const { app } = await rig({ webRoot: fakeBuild() });
    await app.listen({ port: 0, host: "127.0.0.1" });
    try {
      const port = (app.server.address() as AddressInfo).port;
      for (const url of ["/../package.json", "/%2e%2e/package.json", "/%2E%2E/%2E%2E/package.json", "/assets/..%2f..%2fpackage.json", "/assets/../../package.json", "/assets/%2e%2e%2f%2e%2e%2fsecret.txt", "/assets/a%00.js", "/assets/..%5c..%5csecret.txt", "/fonts/%00", "/fonts/../../secret.txt"]) {
        const res = await raw(port, url);
        expect([url, res.status === 404 || res.body.includes("<title>app</title>" ) || res.body.includes("<title>landing</title>")], url).toEqual([url, true]);
        expect(res.body, url).not.toContain("TOP SECRET");
        expect(res.body, url).not.toContain('"name": "covered"');
      }
    } finally {
      await app.close();
    }
  });
});

describe("malformed URLs", () => {
  it("carry nosniff and no-referrer on the API's 400", async () => {
    const { app } = await rig({ webRoot: fakeBuild() });
    const res = await app.inject({ method: "GET", url: "/api/campaigns/%E0%A4%A/stream" });
    expect(res.statusCode).toBe(400);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
  });
});

function bigBuild() {
  const root = fakeBuild();
  const js = "export const a = \"" + "covered ".repeat(2000) + "\";\n";
  writeFileSync(join(root, "assets", "big-Zz9.js"), js);
  return { root, js };
}

describe("compression and conditional requests", () => {
  it("serves brotli, gzip or identity that decompress to the exact file, with Vary", async () => {
    const { root, js } = bigBuild();
    const { app } = await rig({ webRoot: root });
    const get = (enc?: string) => app.inject({ method: "GET", url: "/assets/big-Zz9.js", headers: enc ? { "accept-encoding": enc } : {} });
    const br = await get("gzip, br");
    expect(br.headers["content-encoding"]).toBe("br");
    expect(brotliDecompressSync(br.rawPayload).toString()).toBe(js);
    expect(br.rawPayload.length).toBeLessThan(js.length / 4);
    const gz = await get("gzip, deflate");
    expect(gz.headers["content-encoding"]).toBe("gzip");
    expect(gunzipSync(gz.rawPayload).toString()).toBe(js);
    const id = await get();
    expect(id.headers["content-encoding"]).toBeUndefined();
    expect(id.body).toBe(js);
    for (const r of [br, gz, id]) expect(r.headers.vary).toBe("Accept-Encoding");
    expect(br.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    const html = await app.inject({ method: "GET", url: "/status", headers: { "accept-encoding": "br" } });
    expect(html.headers["content-encoding"]).toBe("br");
    expect(brotliDecompressSync(html.rawPayload).toString()).toBe("<!doctype html><title>app</title>");
    expect(html.headers["content-security-policy"]).toContain("default-src");
  });

  it("never compresses woff2", async () => {
    const { app } = await rig({ webRoot: fakeBuild() });
    const res = await app.inject({ method: "GET", url: "/assets/geist-latin-600-normal-XyZ.woff2", headers: { "accept-encoding": "br, gzip" } });
    expect(res.headers["content-encoding"]).toBeUndefined();
    expect(res.body).toBe("wOF2");
  });

  it("answers If-None-Match with 304 and an empty body, for assets, pages and fonts", async () => {
    const { app } = await rig({ webRoot: fakeBuild() });
    for (const url of ["/assets/index-AbC123.js", "/", "/status", "/fonts/OFL-geist.txt", "/favicon.svg", "/robots.txt"]) {
      const first = await app.inject({ method: "GET", url, headers: { "accept-encoding": "br" } });
      const etag = first.headers.etag as string;
      expect([url, /^"[0-9a-f]+"$/.test(etag)], url).toEqual([url, true]);
      const again = await app.inject({ method: "GET", url, headers: { "if-none-match": etag, "accept-encoding": "br" } });
      expect([url, again.statusCode, again.rawPayload.length], url).toEqual([url, 304, 0]);
      expect(again.headers.etag, url).toBe(etag);
      const other = await app.inject({ method: "GET", url, headers: { "if-none-match": '"nope"' } });
      expect([url, other.statusCode], url).toEqual([url, 200]);
    }
  });

  it("recompresses after the file changes", async () => {
    const { root, js } = bigBuild();
    const { app } = await rig({ webRoot: root });
    const get = () => app.inject({ method: "GET", url: "/assets/big-Zz9.js", headers: { "accept-encoding": "br" } });
    const before = await get();
    expect(brotliDecompressSync(before.rawPayload).toString()).toBe(js);
    const next = js.replace("covered", "changed");
    const file = join(root, "assets", "big-Zz9.js");
    writeFileSync(file, next);
    utimesSync(file, new Date(), new Date(Date.now() + 5000));
    const after = await get();
    expect(brotliDecompressSync(after.rawPayload).toString()).toBe(next);
    expect(after.headers.etag).not.toBe(before.headers.etag);
  });

  it("leaves the stream uncompressed even when the client accepts br and gzip", async () => {
    const { app, events } = await rig({ webRoot: bigBuild().root, streamTiming: { heartbeatMs: 50, pollMs: 50 } });
    addStory(events, demoStory().events);
    await app.listen({ port: 0, host: "127.0.0.1" });
    try {
      const ctrl = new AbortController();
      const res = await fetch(`http://127.0.0.1:${(app.server.address() as AddressInfo).port}/api/campaigns/cmp_1/stream`, { headers: { accept: "text/event-stream", "accept-encoding": "br, gzip" }, signal: ctrl.signal });
      expect(res.headers.get("content-type")).toMatch(/^text\/event-stream/);
      expect(res.headers.get("content-encoding")).toBeNull();
      expect(res.headers.get("content-length")).toBeNull();
      const { value } = await res.body!.getReader().read();
      expect(new TextDecoder().decode(value)).toContain("event: snapshot");
      ctrl.abort();
    } finally {
      await app.close();
    }
  });
});

describe("the invite page's logs", () => {
  it("never carry the invite token from the page URL", async () => {
    const lines: string[] = [];
    const log = pino({ level: "trace" }, { write: (line: string) => { lines.push(line); } });
    const { app } = await rig({ webRoot: fakeBuild(), depsFor: () => ({ log }) });
    const token = "Zq9_-".repeat(8) + "abc"; // 43 url-safe characters
    for (const url of [`/invite/${token}`, `/invite/${token}?x=1`, `/invite/${token}/extra`]) await app.inject({ url });
    const page = await app.inject({ url: `/invite/${token}` });
    expect([page.statusCode, page.body]).toEqual([200, "<!doctype html><title>app</title>"]);
    expect((await app.inject({ url: "/invite/short" })).statusCode).toBe(404);
    const all = lines.join("");
    expect(all).toContain("incoming request"); // the logs were captured at all
    expect(all).toContain("/invite/:token");
    expect(all).not.toContain(token);
  });
});

describe("the Try it page knows phone mode before its first paint", () => {
  const tryBuild = () => {
    const root = fakeBuild();
    writeFileSync(join(root, "try.html"), `<!doctype html><html lang="en"><title>try</title>`);
    return root;
  };

  it("marks /try's <html> with data-try-phone when phone mode is on, and only /try", async () => {
    const { app } = await rig({ webRoot: tryBuild(), depsFor: () => ({ config: liveTestConfig({ TRY_PHONE_ACCESS_CODE: "c".repeat(16) }) }) });
    const page = await app.inject({ method: "GET", url: "/try" });
    expect(page.body).toBe(`<!doctype html><html data-try-phone lang="en"><title>try</title>`);
    const zipped = await app.inject({ method: "GET", url: "/try", headers: { "accept-encoding": "br" } });
    expect(brotliDecompressSync(zipped.rawPayload).toString()).toBe(page.body);
    expect((await app.inject({ method: "GET", url: "/" })).body).toBe("<!doctype html><title>landing</title>");
  });

  it("serves /try unchanged when phone mode is off", async () => {
    const { app } = await rig({ webRoot: tryBuild() });
    expect((await app.inject({ method: "GET", url: "/try" })).body).toBe(`<!doctype html><html lang="en"><title>try</title>`);
  });
});
