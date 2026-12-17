import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AuthError, AuthErrorCode, AuthSessionResponse, CeremonyStart, CreatedInvite, InviteInfo, SignedIn, StaffListResponse } from "../shared/auth-api.js";
import { RecoveryRefused, type Invite, type Staff, type StaffStore } from "../staff/store.js";
import { newToken, newUserHandle, TOKEN_SHAPE } from "../staff/tokens.js";
import { isSameOrigin } from "./approve.js";
import { redactedUrlSerializers } from "./redact.js";
import type { PasskeyStaffAuth } from "./passkey-auth.js";
import type { StaffSession } from "./staff-auth.js";

export interface RelyingParty { id: string; name: string; origin: string }
export interface PasskeyDeps { store: StaffStore; auth: PasskeyStaffAuth; rp: RelyingParty; now?: () => Date }

const CEREMONY_TTL_MS = 5 * 60_000;
const CEREMONY_CAP = 1_000;
type Ceremony =
  | { kind: "register"; challenge: string; inviteToken: string; userHandle: string; expiresAt: number }
  | { kind: "sign-in"; challenge: string; expiresAt: number };

/** Challenges live in memory for five minutes and are used once; the oldest go first past the cap. */
class Ceremonies {
  private readonly open = new Map<string, Ceremony>();
  put(c: Ceremony): string {
    if (this.open.size >= CEREMONY_CAP) this.open.delete(this.open.keys().next().value!);
    const id = newToken();
    this.open.set(id, c);
    return id;
  }
  take<K extends Ceremony["kind"]>(id: string, kind: K, now: number): Extract<Ceremony, { kind: K }> | null {
    const c = this.open.get(id);
    this.open.delete(id);
    return c && c.kind === kind && c.expiresAt > now ? (c as Extract<Ceremony, { kind: K }>) : null;
  }
}

const MESSAGE: Record<AuthErrorCode, string> = {
  invite_unknown: "This invite link isn't one Covered made.",
  invite_expired: "This invite link has expired.",
  invite_used: "This invite link has already been used.",
  ceremony_expired: "That took too long. Start again.",
  passkey_rejected: "Your passkey couldn't be checked. Try again.",
  passkey_unknown: "Covered doesn't know this passkey.",
  sign_in_required: "Sign in first.",
  owner_only: "Only an owner can do this.",
  forbidden: "Sign-in must come from this site.",
  bad_request: "Covered couldn't read this request.",
};
const fail = (reply: FastifyReply, status: number, error: AuthErrorCode) => reply.code(status).send({ error, message: MESSAGE[error] } satisfies AuthError);
const JSON_TYPE = /^application\/json\s*(?:;|$)/i;
const signedIn = (s: Staff | StaffSession): SignedIn => ({ name: s.name, role: s.role, sandboxId: s.sandboxId });
const credential = z.object({ id: z.string().min(1).max(1024), rawId: z.string().max(1024), type: z.literal("public-key") }).loose();
const VERIFY = z.object({ ceremonyId: z.string().regex(TOKEN_SHAPE), response: credential }).strict();
const TOKEN_BODY = z.object({ token: z.string().regex(TOKEN_SHAPE) }).strict();
const NEW_INVITE = z.union([
  z.object({ name: z.string().trim().min(1).max(60), role: z.enum(["owner", "scheduler"]) }).strict(),
  z.object({ staffId: z.string().min(1).max(80) }).strict(),
]);

/**
 * Why a WebAuthn check failed, safe to log: @simplewebauthn's messages quote the challenge it got and the one it expected,
 * so quoted values and anything token-shaped are cut out.
 */
const whyRejected = (err: unknown): string =>
  err instanceof Error ? err.message.replace(/"[^"]*"/g, '"…"').replace(/[A-Za-z0-9_-]{16,}/g, "…").slice(0, 200) : "not an Error";

/** The invite route's URL is the token: its request logs name the route, never the URL. */
const inviteLogSerializers = redactedUrlSerializers("/api/auth/invite/:token");

type Usable = { kind: "open"; invite: Invite; existing: Staff | null } | { kind: "expired" | "used" | "unknown" };

export function registerAuthRoutes(app: FastifyInstance, deps: PasskeyDeps & { publicOrigin?: string }): void {
  const { store, auth, rp } = deps;
  const now = deps.now ?? (() => new Date());
  const ceremonies = new Ceremonies();

  /**
   * An invite that can still be used. A recovery invite whose person is gone or disabled reads as expired: the store
   * would refuse it at enrolment anyway (RecoveryRefused), and the person needs a new link from an owner either way.
   */
  const usable = (token: string): Usable => {
    const found = store.lookupInvite(token, now());
    if (found.kind !== "open") return found;
    const { invite } = found;
    if (!invite.staffId) return { kind: "open", invite, existing: null };
    const existing = store.staffById(invite.sandboxId, invite.staffId);
    return existing && !existing.disabledAt ? { kind: "open", invite, existing } : { kind: "expired" };
  };
  const inviteFailure = (reply: FastifyReply, kind: Exclude<Usable["kind"], "open">) => fail(reply, kind === "unknown" ? 404 : 410, `invite_${kind}`);

  // Every route under /api/auth: never cached; every POST is same-origin JSON (the 2a approve guard, reused).
  app.register(async (scope) => {
    scope.addHook("onRequest", async (req, reply) => {
      reply.header("cache-control", "no-store");
      if (req.method !== "POST") return;
      if (!isSameOrigin(req, deps.publicOrigin)) return fail(reply, 403, "forbidden");
      if (!JSON_TYPE.test(req.headers["content-type"] ?? "")) return reply.code(415).send({ error: "bad_request", message: "Send JSON." } satisfies AuthError);
    });
    // Only the body parser's own errors blame the client; anything else is ours, logged, and answered with fixed text.
    scope.setErrorHandler((error, req, reply) => {
      const code = (error as { code?: unknown } | null)?.code;
      if (typeof code === "string" && code.startsWith("FST_ERR_CTP_")) return fail(reply, code === "FST_ERR_CTP_BODY_TOO_LARGE" ? 413 : 400, "bad_request");
      if (error instanceof SyntaxError) return fail(reply, 400, "bad_request");
      req.log.error({ err: error instanceof Error ? error : new Error(String(error)) }, "auth route failed");
      return reply.code(500).send({ error: "bad_request", message: "Covered hit an error. Try again." } satisfies AuthError);
    });

    scope.get("/api/auth/session", async (req): Promise<AuthSessionResponse> => {
      const s = auth.sessionFor(req);
      return { session: s ? signedIn(s) : null };
    });

    scope.get("/api/auth/invite/:token", { logSerializers: inviteLogSerializers }, async (req, reply) => {
      const { token } = req.params as { token: string };
      if (!TOKEN_SHAPE.test(token)) return fail(reply, 404, "invite_unknown");
      const found = usable(token);
      if (found.kind !== "open") return inviteFailure(reply, found.kind);
      const { invite } = found;
      const by = invite.createdBy ? store.staffById(invite.sandboxId, invite.createdBy) : null;
      return { name: invite.name, role: invite.role, expiresAt: invite.expiresAt, recovery: invite.staffId !== null, invitedBy: by?.name ?? null } satisfies InviteInfo;
    });

    scope.post("/api/auth/register/options", { bodyLimit: 1024 }, async (req, reply) => {
      const body = TOKEN_BODY.safeParse(req.body);
      if (!body.success) return fail(reply, 400, "bad_request");
      const found = usable(body.data.token);
      if (found.kind !== "open") return inviteFailure(reply, found.kind);
      const { invite, existing } = found;
      // A recovery passkey joins the person's existing WebAuthn user; a new person gets a random handle (never the name).
      const userHandle = existing?.webauthnUserId ?? newUserHandle();
      const options = await generateRegistrationOptions({
        rpName: rp.name, rpID: rp.id, userName: invite.name, userDisplayName: invite.name,
        userID: new Uint8Array(Buffer.from(userHandle, "base64url")), attestationType: "none",
        excludeCredentials: existing ? store.passkeysFor(existing.sandboxId, existing.id).map((p) => ({ id: p.id, transports: p.transports })) : [],
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
      });
      const ceremonyId = ceremonies.put({ kind: "register", challenge: options.challenge, inviteToken: body.data.token, userHandle, expiresAt: now().getTime() + CEREMONY_TTL_MS });
      return { ceremonyId, options } satisfies CeremonyStart;
    });

    scope.post("/api/auth/register/verify", { bodyLimit: 16 * 1024 }, async (req, reply) => {
      const body = VERIFY.safeParse(req.body);
      if (!body.success) return fail(reply, 400, "bad_request");
      const c = ceremonies.take(body.data.ceremonyId, "register", now().getTime());
      if (!c) return fail(reply, 400, "ceremony_expired");
      const found = usable(c.inviteToken);
      if (found.kind !== "open") return inviteFailure(reply, found.kind);
      let info;
      try {
        const v = await verifyRegistrationResponse({
          response: body.data.response as unknown as RegistrationResponseJSON, expectedChallenge: c.challenge,
          expectedOrigin: rp.origin, expectedRPID: rp.id, requireUserVerification: true,
        });
        if (!v.verified || !v.registrationInfo) return fail(reply, 400, "passkey_rejected");
        info = v.registrationInfo;
      } catch (err) {
        req.log.warn({ why: whyRejected(err) }, "registration did not verify");
        return fail(reply, 400, "passkey_rejected");
      }
      let staff: Staff | null;
      try {
        staff = store.enroll({
          invite: found.invite, userHandle: c.userHandle, now: now(),
          passkey: {
            id: info.credential.id, publicKey: info.credential.publicKey, counter: info.credential.counter,
            transports: info.credential.transports ?? [], deviceType: info.credentialDeviceType, backedUp: info.credentialBackedUp,
          },
        });
      } catch (err) {
        // The recovery person was disabled or removed between the start and now: nothing was written, the invite stays unused.
        if (err instanceof RecoveryRefused) return fail(reply, 410, "invite_expired");
        throw err;
      }
      if (!staff) return fail(reply, 410, "invite_used");
      auth.start(staff, reply);
      return { session: signedIn(staff) } satisfies AuthSessionResponse;
    });

    scope.post("/api/auth/sign-in/options", { bodyLimit: 256 }, async () => {
      // No allowCredentials: the passkey is discoverable, so the browser offers it and nobody types a name.
      const options = await generateAuthenticationOptions({ rpID: rp.id, userVerification: "required" });
      const ceremonyId = ceremonies.put({ kind: "sign-in", challenge: options.challenge, expiresAt: now().getTime() + CEREMONY_TTL_MS });
      return { ceremonyId, options } satisfies CeremonyStart;
    });

    scope.post("/api/auth/sign-in/verify", { bodyLimit: 16 * 1024 }, async (req, reply) => {
      const body = VERIFY.safeParse(req.body);
      if (!body.success) return fail(reply, 400, "bad_request");
      const c = ceremonies.take(body.data.ceremonyId, "sign-in", now().getTime());
      if (!c) return fail(reply, 400, "ceremony_expired");
      // A credential id is public: the row is trusted (and its sandbox taken) only after the signature verifies below.
      const key = store.passkeyById(body.data.response.id);
      const staff = key ? store.staffById(key.sandboxId, key.staffId) : null;
      if (!key || !staff || staff.disabledAt) return fail(reply, 400, "passkey_unknown");
      try {
        const v = await verifyAuthenticationResponse({
          response: body.data.response as unknown as AuthenticationResponseJSON, expectedChallenge: c.challenge,
          expectedOrigin: rp.origin, expectedRPID: rp.id, requireUserVerification: true,
          credential: { id: key.id, publicKey: key.publicKey as never, counter: key.counter, transports: key.transports as never },
        });
        if (!v.verified) return fail(reply, 400, "passkey_rejected");
        store.touchPasskey(key.id, v.authenticationInfo.newCounter, now());
      } catch (err) {
        req.log.warn({ why: whyRejected(err) }, "sign-in did not verify");
        return fail(reply, 400, "passkey_rejected");
      }
      auth.start(staff, reply);
      return { session: signedIn(staff) } satisfies AuthSessionResponse;
    });

    scope.post("/api/auth/sign-out", { bodyLimit: 256 }, async (req, reply) => {
      auth.end(req, reply);
      return { session: null } satisfies AuthSessionResponse;
    });

    // Owner routes settle sign-in before the body is read (ruling PF10), so a malformed body never masks a 401 or 403.
    const owners = new WeakMap<FastifyRequest, StaffSession>();
    const ownerOnly = async (req: FastifyRequest, reply: FastifyReply) => {
      const s = auth.sessionFor(req);
      if (!s) return fail(reply, 401, "sign_in_required");
      if (s.role !== "owner") return fail(reply, 403, "owner_only");
      owners.set(req, s);
    };
    const ownerOf = (req: FastifyRequest): StaffSession => {
      const s = owners.get(req);
      if (!s) throw new Error("owner route ran without its onRequest gate");
      return s;
    };

    scope.post("/api/auth/invites", { bodyLimit: 1024, onRequest: ownerOnly }, async (req, reply) => {
      const s = ownerOf(req);
      const body = NEW_INVITE.safeParse(req.body);
      if (!body.success) return fail(reply, 400, "bad_request");
      let name: string, role: Staff["role"], staffId: string | null = null;
      if ("staffId" in body.data) {
        // A new passkey for someone in this agency who can still sign in; anyone else is not the owner's to recover.
        const who = store.staffById(s.sandboxId, body.data.staffId);
        if (!who || who.disabledAt) return fail(reply, 400, "bad_request");
        ({ name, role } = who);
        staffId = who.id;
      } else ({ name, role } = body.data);
      const { token, expiresAt } = store.createInvite({ sandboxId: s.sandboxId, name, role, staffId, createdBy: s.staffId, now: now() });
      return { url: `${rp.origin}/invite/${token}`, expiresAt } satisfies CreatedInvite;
    });

    scope.get("/api/auth/staff", { onRequest: ownerOnly }, async (req) => {
      const s = ownerOf(req);
      return { staff: store.listStaff(s.sandboxId).map((x) => ({ id: x.id, name: x.name, role: x.role, passkeys: x.passkeys, createdAt: x.createdAt })) } satisfies StaffListResponse;
    });
  });
}
