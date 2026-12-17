import type { FastifyRequest } from "fastify";
import type { SandboxKind } from "../domain/types.js";

/** A signed-in staff member (the web track's passkey sessions produce these). */
export interface StaffSession { staffId: string; sandboxId: string; name: string; role: "owner" | "scheduler" }
/** `touch: false` re-checks a session without counting as activity (an open Board's stream is not the person at work). */
export interface SessionRead { touch?: boolean }
export interface StaffAuth { sessionFor(req: FastifyRequest, o?: SessionRead): StaffSession | null }
/** No sign-in at all: agency sandboxes stay closed, demo stays open (masked). */
export const noStaffAuth: StaffAuth = { sessionFor: () => null };

/**
 * Spec §2.7: an agency sandbox's transcripts need a session of that sandbox. The demo (and judge) sandbox shows them
 * to anyone with names kept and phone numbers masked; its own staff see them in full.
 */
export function canReadTranscripts(kind: SandboxKind, session: StaffSession | null, sandboxId: string): "full" | "masked" | "denied" {
  if (session?.sandboxId === sandboxId) return "full";
  return kind === "agency" ? "denied" : "masked";
}

/** Spec §2.7: approving needs a session of that sandbox for an agency; the demo stays open (and rate-limited, ruling 8). */
export function canApprove(kind: SandboxKind, session: StaffSession | null, sandboxId: string): boolean {
  if (session?.sandboxId === sandboxId) return true;
  return kind !== "agency";
}
