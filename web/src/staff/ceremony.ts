import type { AuthErrorCode, SignedIn } from "@shared/auth-api";
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from "@simplewebauthn/browser";

export type CeremonyOutcome =
  | { kind: "signed_in"; session: SignedIn }
  | { kind: "unsupported" }
  | { kind: "cancelled" }
  | { kind: "already_registered" }
  | { kind: "refused"; error: AuthErrorCode; message: string }
  | { kind: "network" };

export interface CeremonyDeps {
  fetch: typeof fetch;
  supports: () => boolean;
  startRegistration: typeof startRegistration;
  startAuthentication: typeof startAuthentication;
}
const browserDeps = (): CeremonyDeps => ({ fetch: (...a) => fetch(...a), supports: browserSupportsWebAuthn, startRegistration, startAuthentication });
export const passkeysSupported = (d: Pick<CeremonyDeps, "supports"> = browserDeps()): boolean => d.supports();

type Step<T> = { ok: true; value: T } | { ok: false; outcome: CeremonyOutcome };
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null;

async function post<T>(d: CeremonyDeps, url: string, body: unknown, read: (x: Record<string, unknown>) => T | null): Promise<Step<T>> {
  let res: Response;
  try {
    res = await d.fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });
  } catch {
    return { ok: false, outcome: { kind: "network" } };
  }
  const json: unknown = await res.json().catch(() => null);
  if (!isObj(json)) return { ok: false, outcome: { kind: "network" } };
  if (!res.ok) {
    return typeof json.error === "string" && typeof json.message === "string"
      ? { ok: false, outcome: { kind: "refused", error: json.error as AuthErrorCode, message: json.message } }
      : { ok: false, outcome: { kind: "network" } };
  }
  const value = read(json);
  return value === null ? { ok: false, outcome: { kind: "network" } } : { ok: true, value };
}

const readStart = (x: Record<string, unknown>) => (typeof x.ceremonyId === "string" && isObj(x.options) ? { ceremonyId: x.ceremonyId, options: x.options } : null);
const readSession = (x: Record<string, unknown>): SignedIn | null => {
  const s = x.session;
  return isObj(s) && typeof s.name === "string" && (s.role === "owner" || s.role === "scheduler") && typeof s.sandboxId === "string"
    ? { name: s.name, role: s.role, sandboxId: s.sandboxId } : null;
};

/** What the browser's own prompt said, in the screen's states. A closed prompt and a timeout are the same to a person. */
function fromBrowser(err: unknown): CeremonyOutcome {
  const name = err instanceof Error ? err.name : "";
  const code = isObj(err) && typeof err.code === "string" ? err.code : "";
  if (code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED") return { kind: "already_registered" };
  if (name === "NotAllowedError" || name === "AbortError" || code === "ERROR_CEREMONY_ABORTED") return { kind: "cancelled" };
  if (err instanceof Error && /not supported/i.test(err.message)) return { kind: "unsupported" };
  return { kind: "refused", error: "passkey_rejected", message: "This device couldn't use a passkey. Try again, or use another device." };
}

type Options<F extends (a: { optionsJSON: never }) => unknown> = Parameters<F>[0]["optionsJSON"];

export async function enroll(token: string, d: CeremonyDeps = browserDeps()): Promise<CeremonyOutcome> {
  if (!d.supports()) return { kind: "unsupported" };
  const start = await post(d, "/api/auth/register/options", { token }, readStart);
  if (!start.ok) return start.outcome;
  let response: unknown;
  try {
    response = await d.startRegistration({ optionsJSON: start.value.options as unknown as Options<typeof startRegistration> });
  } catch (err) {
    return fromBrowser(err);
  }
  const done = await post(d, "/api/auth/register/verify", { ceremonyId: start.value.ceremonyId, response }, readSession);
  return done.ok ? { kind: "signed_in", session: done.value } : done.outcome;
}

export async function signIn(d: CeremonyDeps = browserDeps()): Promise<CeremonyOutcome> {
  if (!d.supports()) return { kind: "unsupported" };
  const start = await post(d, "/api/auth/sign-in/options", {}, readStart);
  if (!start.ok) return start.outcome;
  let response: unknown;
  try {
    response = await d.startAuthentication({ optionsJSON: start.value.options as unknown as Options<typeof startAuthentication> });
  } catch (err) {
    return fromBrowser(err);
  }
  const done = await post(d, "/api/auth/sign-in/verify", { ceremonyId: start.value.ceremonyId, response }, readSession);
  return done.ok ? { kind: "signed_in", session: done.value } : done.outcome;
}
