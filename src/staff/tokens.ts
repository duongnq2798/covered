import { createHmac, randomBytes, randomUUID } from "node:crypto";

/** Invite and session tokens: 32 random bytes, 43 url-safe characters. */
export const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;
export const newToken = (): string => randomBytes(32).toString("base64url");
/** What the database keeps instead of a token: a leaked table cannot be replayed as cookies or invite links. */
export const hashToken = (secret: string, token: string): string => createHmac("sha256", secret).update(token, "utf8").digest("base64url");
export const newStaffId = (): string => `st_${randomUUID()}`;
/** The WebAuthn user handle: random, never the name or an id that means something (W3C WebAuthn §14.6.1). */
export const newUserHandle = (): string => randomBytes(16).toString("base64url");
