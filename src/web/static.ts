import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import { brotliCompress, constants, gzip } from "node:zlib";
import { promisify } from "node:util";
import type { ApiError } from "../shared/api.js";
import { matchPage, pageFile, type PageRoute } from "../shared/routes.js";
import { redactedUrlSerializers } from "./redact.js";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

/**
 * No third-party origin but one: fonts, scripts, styles and the API are all ours (privacy: no trackers, no CDN). The one
 * exception is the demo video's player, framed from youtube-nocookie.com, and only once someone opens it.
 */
export const SECURITY_HEADERS: Record<string, string> = {
  "content-security-policy": [
    "default-src 'self'", "script-src 'self'", "style-src 'self'", "style-src-attr 'unsafe-inline'", "img-src 'self' data:",
    "font-src 'self'", "connect-src 'self'", "frame-src https://www.youtube-nocookie.com", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join("; "),
  "cross-origin-opener-policy": "same-origin",
  "permissions-policy": "camera=(), geolocation=(), payment=(), usb=(), microphone=()",
};

/** The file `relPath` names inside `dir`, or null when it is malformed or would leave `dir`. */
export function resolveInside(dir: string, relPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(relPath);
  } catch {
    return null;
  }
  if (decoded === "" || decoded.endsWith("/") || decoded.includes("\0")) return null;
  const base = resolve(dir);
  const target = resolve(base, `.${sep}${decoded}`);
  return target.startsWith(base + sep) ? target : null;
}

const COMPRESSIBLE = new Set([".js", ".css", ".html", ".svg", ".txt", ".json"]);
const brotli = promisify(brotliCompress);
const deflate = promisify(gzip);

type Encoding = "br" | "gzip" | "identity";
interface Entry { mtimeMs: number; size: number; body: Buffer; hash: string; variants: Map<Encoding, Promise<Buffer>> }
/** Per-process cache of file bytes and their compressed forms, keyed by absolute path (plus the page mark); an entry is dropped when mtime or size change. */
const cache = new Map<string, Entry>();

/** Adds a boolean attribute to the first <html> tag, so CSS can lay the page out right on its first paint. */
export function markHtml(body: Buffer, attr: string): Buffer {
  return Buffer.from(body.toString("utf8").replace(/<html(?=[\s>])/i, `<html ${attr}`), "utf8");
}

function entryFor(file: string, mark?: string): Entry {
  const st = statSync(file);
  const key = mark ? `${file}#${mark}` : file;
  const hit = cache.get(key);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit;
  const raw = readFileSync(file);
  const body = mark ? markHtml(raw, mark) : raw;
  const entry: Entry = { mtimeMs: st.mtimeMs, size: st.size, body, hash: createHash("sha256").update(body).digest("hex"), variants: new Map() };
  cache.set(key, entry);
  return entry;
}

function chooseEncoding(header: string | undefined): Encoding {
  const accepted = new Set<string>();
  for (const part of (header ?? "").split(",")) {
    const [name, ...params] = part.trim().toLowerCase().split(";");
    const q = params.map((p) => /^\s*q=([0-9.]+)\s*$/.exec(p)).find(Boolean);
    if (name && !(q && Number(q[1]) === 0)) accepted.add(name);
  }
  return accepted.has("br") ? "br" : accepted.has("gzip") ? "gzip" : "identity";
}

function variant(e: Entry, enc: Encoding): Promise<Buffer> {
  let v = e.variants.get(enc);
  if (!v) {
    v = enc === "br"
      ? brotli(e.body, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: e.body.length } })
      : enc === "gzip" ? deflate(e.body, { level: 9 }) : Promise.resolve(e.body);
    e.variants.set(enc, v);
  }
  return v;
}

const etagMatches = (header: string | undefined, etag: string): boolean =>
  header !== undefined && header.split(",").some((t) => t.trim() === "*" || t.trim().replace(/^W\//, "") === etag);

async function serve(req: FastifyRequest, reply: FastifyReply, file: string, o: { cache: string; status?: number; headers?: Record<string, string>; mark?: string }) {
  const ext = extname(file);
  const e = entryFor(file, o.mark);
  const compressible = COMPRESSIBLE.has(ext);
  const enc = compressible ? chooseEncoding(req.headers["accept-encoding"]) : "identity";
  const etag = `"${createHash("sha256").update(e.hash).update(enc).digest("hex").slice(0, 32)}"`;
  reply.type(TYPES[ext] ?? "application/octet-stream").headers({ ...o.headers, "cache-control": o.cache, etag });
  if (compressible) reply.header("vary", "Accept-Encoding");
  const status = o.status ?? 200;
  if (status === 200 && etagMatches(req.headers["if-none-match"], etag)) return reply.code(304).send();
  if (enc !== "identity") reply.header("content-encoding", enc);
  return reply.code(status).send(await variant(e, enc));
}

const NOT_BUILT = "The web app is not built yet. Run: npm run web:build";
/** Paths owned by the API and the telephony webhooks: an unknown one is a JSON 404, never the app shell. */
const SERVER_PREFIXES = ["/api/", "/twilio/", "/twiml/", "/relay/"];

/**
 * tryPhone: phone mode is on (spec: Try it phone). /try then carries data-try-phone on <html>, so its phone choices ("Call Covered")
 * is laid out on the first paint instead of pushing the page down when /api/try/options answers (layout shift).
 */
export function registerWebApp(app: FastifyInstance, o: { root: string; tryPhone?: boolean }): void {
  const root = resolve(o.root);

  // Plain header sets only: the campaign stream hijacks its response and writes its own headers, so no hook touches it.
  app.addHook("onSend", async (_req, reply) => {
    reply.header("x-content-type-options", "nosniff");
    reply.header("referrer-policy", "no-referrer");
  });

  const send = (req: FastifyRequest, reply: FastifyReply, file: string, so: { cache: string; status?: number; headers?: Record<string, string>; mark?: string }) =>
    serve(req, reply, file, so);

  const sendFile = (req: FastifyRequest, reply: FastifyReply, file: string | null, cache: string) => {
    if (!file || !existsSync(file) || !statSync(file).isFile()) return reply.code(404).type("text/plain; charset=utf-8").send("Not found");
    return send(req, reply, file, { cache });
  };

  /** The page's own HTML (prerendered, or a shell that preloads its chunk), else the bare shell, else the landing. */
  const sendPage = (req: FastifyRequest, reply: FastifyReply, route: PageRoute | null, status: number) => {
    const file = [join(root, pageFile(route)), join(root, "app.html"), join(root, "index.html")].find((f) => existsSync(f));
    if (!file) return reply.code(503).type("text/plain; charset=utf-8").send(NOT_BUILT);
    const mark = o.tryPhone && route?.name === "try" && extname(file) === ".html" ? "data-try-phone" : undefined;
    return send(req, reply, file, { cache: "no-cache", status, headers: SECURITY_HEADERS, mark });
  };

  const year = "public, max-age=31536000, immutable";
  app.get("/assets/*", async (req, reply) => sendFile(req, reply, resolveInside(join(root, "assets"), (req.params as { "*": string })["*"]), year));
  app.get("/fonts/*", async (req, reply) => sendFile(req, reply, resolveInside(join(root, "fonts"), (req.params as { "*": string })["*"]), "public, max-age=86400"));
  for (const name of ["favicon.svg", "robots.txt"]) {
    app.get(`/${name}`, async (req, reply) => sendFile(req, reply, join(root, name), "public, max-age=86400"));
  }

  // The invite page's URL is the invite token, and Fastify logs the URL: this route exists so its log lines carry the pattern, never the token.
  app.get("/invite/*", { logSerializers: redactedUrlSerializers("/invite/:token") }, async (req, reply) => {
    const route = matchPage(req.url.split("?")[0]!);
    return sendPage(req, reply, route, route ? 200 : 404);
  });

  app.setNotFoundHandler(async (req, reply) => {
    const path = req.url.split("?")[0]!;
    const serverOwned = SERVER_PREFIXES.some((p) => path.startsWith(p));
    if (serverOwned || (req.method !== "GET" && req.method !== "HEAD")) {
      const body: ApiError = { error: "not_found", message: path.startsWith("/api/") ? "No such API route." : "Not found." };
      return reply.code(404).send(body);
    }
    const route = matchPage(path);
    return sendPage(req, reply, route, route ? 200 : 404);
  });
}
