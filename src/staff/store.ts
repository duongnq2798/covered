import { inTransaction, type Db } from "../domain/db.js";
import { hashToken, newStaffId, newToken } from "./tokens.js";

export type StaffRole = "owner" | "scheduler";
export interface Staff { id: string; sandboxId: string; name: string; role: StaffRole; webauthnUserId: string; createdAt: string; disabledAt: string | null }
export interface Passkey {
  id: string; staffId: string; sandboxId: string; publicKey: Uint8Array; counter: number; transports: string[];
  deviceType: "singleDevice" | "multiDevice"; backedUp: boolean; createdAt: string; lastUsedAt: string | null;
}
export type NewPasskey = Pick<Passkey, "id" | "publicKey" | "counter" | "transports" | "deviceType" | "backedUp">;
export interface Invite { tokenHash: string; sandboxId: string; name: string; role: StaffRole; staffId: string | null; createdBy: string | null; createdAt: string; expiresAt: string; usedAt: string | null }
export interface SessionRow { idHash: string; staffId: string; sandboxId: string; createdAt: string; lastSeenAt: string; expiresAt: string; endedAt: string | null }
export type InviteLookup = { kind: "open"; invite: Invite } | { kind: "expired" } | { kind: "used" } | { kind: "unknown" };

export const INVITE_TTL_MS = 24 * 60 * 60 * 1000;
export const SESSION_IDLE_MS = 12 * 60 * 60 * 1000;
export const SESSION_ABSOLUTE_MS = 7 * 24 * 60 * 60 * 1000;

type Row = Record<string, unknown>;
const str = (v: unknown) => String(v);
const opt = (v: unknown) => (v === null || v === undefined ? null : String(v));
const toStaff = (r: Row): Staff => ({
  id: str(r.id), sandboxId: str(r.sandbox_id), name: str(r.name), role: str(r.role) as StaffRole,
  webauthnUserId: str(r.webauthn_user_id), createdAt: str(r.created_at), disabledAt: opt(r.disabled_at),
});
const toPasskey = (r: Row): Passkey => ({
  id: str(r.id), staffId: str(r.staff_id), sandboxId: str(r.sandbox_id), publicKey: new Uint8Array(r.public_key as Uint8Array),
  counter: Number(r.counter), transports: JSON.parse(str(r.transports)) as string[], deviceType: str(r.device_type) as Passkey["deviceType"],
  backedUp: Number(r.backed_up) === 1, createdAt: str(r.created_at), lastUsedAt: opt(r.last_used_at),
});
const toInvite = (r: Row): Invite => ({
  tokenHash: str(r.token_hash), sandboxId: str(r.sandbox_id), name: str(r.name), role: str(r.role) as StaffRole, staffId: opt(r.staff_id),
  createdBy: opt(r.created_by), createdAt: str(r.created_at), expiresAt: str(r.expires_at), usedAt: opt(r.used_at),
});
const toSession = (r: Row): SessionRow => ({
  idHash: str(r.id_hash), staffId: str(r.staff_id), sandboxId: str(r.sandbox_id), createdAt: str(r.created_at),
  lastSeenAt: str(r.last_seen_at), expiresAt: str(r.expires_at), endedAt: opt(r.ended_at),
});

/** A recovery invite whose person is missing, in another sandbox or disabled: nothing is written, the invite stays unused. */
export class RecoveryRefused extends Error {
  constructor(reason: "missing" | "disabled") {
    super(reason === "disabled"
      ? "This recovery invite is for a staff member who has been disabled; an owner must re-enable them or send a new invite."
      : "This recovery invite names a staff member who does not exist in its agency; an owner must send a new invite.");
    this.name = "RecoveryRefused";
  }
}

/**
 * The only SQL for staff sign-in. Reads that take an id also take the sandbox. Reads by invite or session token hash
 * do not: the token is the secret (only its HMAC is stored) and the row carries its sandbox. Reads by credential id do
 * not either, but a credential id is a public identifier, not a secret: trust a passkey row only after its signature
 * has been verified, and take the sandbox from the row.
 */
export class StaffStore {
  constructor(private readonly db: Db, private readonly secret: string) {}

  hash(token: string): string { return hashToken(this.secret, token); }

  createInvite(o: { sandboxId: string; name: string; role: StaffRole; staffId?: string | null; createdBy?: string | null; now: Date; token?: string }): { token: string; expiresAt: string } {
    const token = o.token ?? newToken();
    const expiresAt = new Date(o.now.getTime() + INVITE_TTL_MS).toISOString();
    this.db.prepare(`INSERT INTO staff_invites (token_hash, sandbox_id, name, role, staff_id, created_by, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(this.hash(token), o.sandboxId, o.name, o.role, o.staffId ?? null, o.createdBy ?? null, o.now.toISOString(), expiresAt);
    return { token, expiresAt };
  }

  lookupInvite(token: string, now: Date): InviteLookup {
    const r = this.db.prepare("SELECT * FROM staff_invites WHERE token_hash = ?").get(this.hash(token)) as Row | undefined;
    if (!r) return { kind: "unknown" };
    const invite = toInvite(r);
    if (invite.usedAt) return { kind: "used" };
    if (Date.parse(invite.expiresAt) <= now.getTime()) return { kind: "expired" };
    return { kind: "open", invite };
  }

  /**
   * Uses the invite and stores the passkey in one transaction. Null when the invite was used or expired in the
   * meantime: the UPDATE flips used_at for exactly one caller (Review Focus 2). Only `invite.tokenHash` is read from the
   * argument; sandbox, name, role and the recovery staff id come from the row that UPDATE … RETURNING consumed.
   * Throws RecoveryRefused (and rolls everything back) when a recovery invite's person is missing, elsewhere or disabled.
   */
  enroll(o: { invite: Invite; userHandle: string; passkey: NewPasskey; now: Date }): Staff | null {
    const now = o.now.toISOString();
    return inTransaction(this.db, () => {
      const row = this.db.prepare("UPDATE staff_invites SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ? RETURNING *")
        .get(now, o.invite.tokenHash, now) as Row | undefined;
      if (!row) return null;
      const invite = toInvite(row);
      let staff: Staff;
      if (invite.staffId) {
        const found = this.staffById(invite.sandboxId, invite.staffId);
        if (!found) throw new RecoveryRefused("missing");
        if (found.disabledAt) throw new RecoveryRefused("disabled");
        staff = found;
      } else {
        staff = { id: newStaffId(), sandboxId: invite.sandboxId, name: invite.name, role: invite.role, webauthnUserId: o.userHandle, createdAt: now, disabledAt: null };
        this.db.prepare("INSERT INTO staff (id, sandbox_id, name, role, webauthn_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?)")
          .run(staff.id, staff.sandboxId, staff.name, staff.role, staff.webauthnUserId, now);
      }
      const p = o.passkey;
      this.db.prepare(`INSERT INTO passkeys (id, staff_id, sandbox_id, public_key, counter, transports, device_type, backed_up, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(p.id, staff.id, staff.sandboxId, p.publicKey, p.counter, JSON.stringify(p.transports), p.deviceType, p.backedUp ? 1 : 0, now);
      return staff;
    });
  }

  staffById(sandboxId: string, id: string): Staff | null {
    const r = this.db.prepare("SELECT * FROM staff WHERE sandbox_id = ? AND id = ?").get(sandboxId, id) as Row | undefined;
    return r ? toStaff(r) : null;
  }

  listStaff(sandboxId: string): (Staff & { passkeys: number })[] {
    const rows = this.db.prepare(`SELECT s.*, (SELECT count(*) FROM passkeys p WHERE p.staff_id = s.id AND p.sandbox_id = s.sandbox_id) AS n
      FROM staff s WHERE s.sandbox_id = ? AND s.disabled_at IS NULL ORDER BY s.created_at, s.id`).all(sandboxId) as Row[];
    return rows.map((r) => ({ ...toStaff(r), passkeys: Number(r.n) }));
  }

  passkeyById(id: string): Passkey | null {
    const r = this.db.prepare("SELECT * FROM passkeys WHERE id = ?").get(id) as Row | undefined;
    return r ? toPasskey(r) : null;
  }

  passkeysFor(sandboxId: string, staffId: string): Passkey[] {
    return (this.db.prepare("SELECT * FROM passkeys WHERE sandbox_id = ? AND staff_id = ? ORDER BY created_at").all(sandboxId, staffId) as Row[]).map(toPasskey);
  }

  touchPasskey(id: string, counter: number, now: Date): void {
    this.db.prepare("UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ?").run(counter, now.toISOString(), id);
  }

  createSession(staff: Staff, now: Date): string {
    const token = newToken();
    this.db.prepare(`INSERT INTO staff_sessions (id_hash, staff_id, sandbox_id, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(this.hash(token), staff.id, staff.sandboxId, now.toISOString(), now.toISOString(), new Date(now.getTime() + SESSION_ABSOLUTE_MS).toISOString());
    return token;
  }

  sessionByToken(token: string): SessionRow | null {
    const r = this.db.prepare("SELECT * FROM staff_sessions WHERE id_hash = ?").get(this.hash(token)) as Row | undefined;
    return r ? toSession(r) : null;
  }

  touchSession(idHash: string, now: Date): void {
    this.db.prepare("UPDATE staff_sessions SET last_seen_at = ? WHERE id_hash = ? AND ended_at IS NULL").run(now.toISOString(), idHash);
  }

  endSession(token: string, now: Date): void {
    this.db.prepare("UPDATE staff_sessions SET ended_at = ? WHERE id_hash = ? AND ended_at IS NULL").run(now.toISOString(), this.hash(token));
  }
}
