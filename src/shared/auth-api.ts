// Staff sign-in shapes, shared by /api/auth/* (src/web/auth-routes.ts) and the web screens.

export type StaffRoleName = "owner" | "scheduler";
export type AuthErrorCode =
  | "invite_unknown" | "invite_expired" | "invite_used" | "ceremony_expired" | "passkey_rejected" | "passkey_unknown"
  | "sign_in_required" | "owner_only" | "forbidden" | "bad_request";
export interface AuthError { error: AuthErrorCode; message: string }
export interface SignedIn { name: string; role: StaffRoleName; sandboxId: string }
export interface AuthSessionResponse { session: SignedIn | null }
/** `invitedBy`: the inviting owner's name (spec §3.6 "who invited you"); null for an invite made by the CLI. */
export interface InviteInfo { name: string; role: StaffRoleName; expiresAt: string; recovery: boolean; invitedBy: string | null }
/** `options` is @simplewebauthn's options JSON; the web types it from @simplewebauthn/browser. */
export interface CeremonyStart { ceremonyId: string; options: unknown }
export interface CreatedInvite { url: string; expiresAt: string }
export interface StaffListResponse { staff: { id: string; name: string; role: StaffRoleName; passkeys: number; createdAt: string }[] }
