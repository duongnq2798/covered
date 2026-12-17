import type { FastifyReply, FastifyRequest } from "fastify";
import { SESSION_ABSOLUTE_MS, SESSION_IDLE_MS, type Staff, type StaffStore } from "../staff/store.js";
import { TOKEN_SHAPE } from "../staff/tokens.js";
import type { SessionRead, StaffAuth, StaffSession } from "./staff-auth.js";

/** __Host-: Secure, Path=/ and no Domain, so no subdomain can set or read it (spec §3.6). Browsers accept Secure on http://localhost. */
export const SESSION_COOKIE = "__Host-covered_staff";
/** last_seen is written at most once a minute per session, so a busy Board is not a write per request. */
const TOUCH_EVERY_MS = 60_000;

export function readCookie(req: FastifyRequest, name: string): string | null {
  const header = req.headers.cookie;
  if (typeof header !== "string") return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

const cookie = (value: string, maxAgeS: number) => `${SESSION_COOKIE}=${value}; Path=/; Max-Age=${maxAgeS}; HttpOnly; Secure; SameSite=Strict`;

/**
 * Server-side sessions behind one HttpOnly cookie: 12 h idle, 7 days absolute (spec §3.6). Synchronous, as StaffAuth requires.
 * Every request re-checks everything: an ended session, either expiry and a disabled person all read as signed out.
 */
export class PasskeyStaffAuth implements StaffAuth {
  constructor(private readonly store: StaffStore, private readonly now: () => Date = () => new Date()) {}

  sessionFor(req: FastifyRequest, o: SessionRead = {}): StaffSession | null {
    const token = readCookie(req, SESSION_COOKIE);
    if (!token || !TOKEN_SHAPE.test(token)) return null;
    const row = this.store.sessionByToken(token);
    if (!row || row.endedAt) return null;
    const now = this.now().getTime();
    const idle = now - Date.parse(row.lastSeenAt);
    if (now >= Date.parse(row.expiresAt) || idle >= SESSION_IDLE_MS) return null;
    const staff = this.store.staffById(row.sandboxId, row.staffId);
    if (!staff || staff.disabledAt) return null;
    if (o.touch !== false && idle >= TOUCH_EVERY_MS) this.store.touchSession(row.idHash, new Date(now));
    return { staffId: staff.id, sandboxId: staff.sandboxId, name: staff.name, role: staff.role };
  }

  start(staff: Staff, reply: FastifyReply): void {
    reply.header("set-cookie", cookie(this.store.createSession(staff, this.now()), SESSION_ABSOLUTE_MS / 1000));
  }

  end(req: FastifyRequest, reply: FastifyReply): void {
    const token = readCookie(req, SESSION_COOKIE);
    if (token && TOKEN_SHAPE.test(token)) this.store.endSession(token, this.now());
    reply.header("set-cookie", cookie("", 0));
  }
}
