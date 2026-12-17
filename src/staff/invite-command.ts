import { parseArgs } from "node:util";
import type { Db } from "../domain/db.js";
import { StaffStore, type StaffRole } from "./store.js";

/** A refusal the CLI prints as one sentence that says what to do, then exits 1. */
export class InviteRefused extends Error {}

export const INVITE_USAGE = "--sandbox <id> --name <name> [--role owner|scheduler] | --sandbox <id> --recover <staffId>";

/**
 * The staff:invite command (src/staff/cli.ts) without its process: makes a one-time 24 h sign-up link and returns the
 * text to print. A new person gets --role (default owner). `--recover <staffId>` gives an existing person a new passkey
 * link with their own name and role; a disabled person is refused (enrolment would refuse them anyway).
 */
export function inviteCommand(args: string[], deps: { db: Db; sessionSecret: string; baseUrl: string; now: Date }): string {
  let values: { sandbox?: string; name?: string; role?: string; recover?: string };
  try {
    ({ values } = parseArgs({ args, options: { sandbox: { type: "string" }, name: { type: "string" }, role: { type: "string" }, recover: { type: "string" } } }));
  } catch (err) {
    throw new InviteRefused(`${(err as Error).message}. Use: ${INVITE_USAGE}`);
  }
  if (values.role !== undefined && values.role !== "owner" && values.role !== "scheduler") throw new InviteRefused("--role must be owner or scheduler");
  const sandboxId = values.sandbox;
  if (!sandboxId) throw new InviteRefused("Say which agency: --sandbox demo");
  if (!deps.db.prepare("SELECT id FROM sandboxes WHERE id = ?").get(sandboxId)) throw new InviteRefused(`No sandbox named "${sandboxId}". Run npm run seed first, or check the name.`);
  const store = new StaffStore(deps.db, deps.sessionSecret);

  let name: string;
  let role: StaffRole;
  if (values.recover !== undefined) {
    const staff = store.staffById(sandboxId, values.recover);
    if (!staff) throw new InviteRefused(`Nobody with id ${values.recover} in "${sandboxId}".`);
    if (staff.disabledAt) throw new InviteRefused(`${staff.name} is disabled in "${sandboxId}". An owner must re-enable them first, or send a new invite.`);
    if (values.role !== undefined && values.role !== staff.role) throw new InviteRefused(`A recovery keeps ${staff.name}'s role (${staff.role}). Leave out --role.`);
    name = staff.name;
    role = staff.role;
  } else {
    name = (values.name ?? "").trim();
    if (name.length === 0 || name.length > 60) throw new InviteRefused("Give a name of 1 to 60 characters: --name Dana");
    role = (values.role ?? "owner") as StaffRole;
  }
  const { token, expiresAt } = store.createInvite({ sandboxId, name, role, staffId: values.recover ?? null, now: deps.now });
  return `Invite for ${name} (${role}${values.recover ? ", new passkey" : ""}):\n${deps.baseUrl}/invite/${token}\nExpires ${expiresAt}. It works once.\n`;
}
