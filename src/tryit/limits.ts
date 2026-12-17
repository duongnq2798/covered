import { createHash } from "node:crypto";

/** A stable, non-reversible key for an IP (the runs table never stores the address itself). */
export const ipHash = (secret: string, ip: string): string => createHash("sha256").update(`${secret}:${ip}`).digest("base64url");
