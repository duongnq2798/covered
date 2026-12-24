import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { openDb } from "../../src/domain/db.js";
import { InviteRefused, inviteCommand } from "../../src/staff/invite-command.js";
import { StaffStore, type Staff } from "../../src/staff/store.js";
import { newUserHandle } from "../../src/staff/tokens.js";
import { DEV_SESSION_SECRET } from "../../src/config.js";

const run = (dbPath: string, args: string[]) =>
  execFileSync("npx", ["tsx", "src/staff/cli.ts", ...args], { env: { ...process.env, DB_PATH: dbPath, SESSION_SECRET: "", PUBLIC_BASE_URL: "http://localhost:8080" }, encoding: "utf8", shell: process.platform === "win32" });

describe("npm run staff:invite (src/staff/cli.ts, built to dist/src/staff/cli.js)", () => {
  it("prints a 24 h link the server can open", () => {
    const dbPath = join(mkdtempSync(join(tmpdir(), "covered-cli-")), "c.db");
    seedSandbox(openDb(dbPath), { sandboxId: "demo", now: new Date() });
    const out = run(dbPath, ["--sandbox", "demo", "--name", "Dana"]);
    const token = /\/invite\/([A-Za-z0-9_-]{43})/.exec(out)?.[1];
    expect(token).toBeDefined();
    expect(out).toMatch(/expires/i);
    expect(new StaffStore(openDb(dbPath), DEV_SESSION_SECRET).lookupInvite(token!, new Date()).kind).toBe("open");
  }, 90_000); // starts a real process: slow on a cold disk

  it("refuses an unknown sandbox and a bad role, with a sentence that says what to do", () => {
    const dbPath = join(mkdtempSync(join(tmpdir(), "covered-cli-")), "c.db");
    openDb(dbPath);
    expect(() => run(dbPath, ["--sandbox", "nope", "--name", "Dana"])).toThrow(/No sandbox named "nope"/);
    expect(() => run(dbPath, ["--sandbox", "demo", "--name", "Dana", "--role", "admin"])).toThrow(/--role must be owner or scheduler/);
  }, 90_000); // starts a real process: slow on a cold disk
});

describe("inviteCommand: roles (final review I3)", () => {
  const NOW = new Date("2026-12-11T10:00:00Z");
  function world() {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: NOW });
    const store = new StaffStore(db, DEV_SESSION_SECRET);
    const enrol = (name: string, role: Staff["role"]): Staff => {
      const inv = store.lookupInvite(store.createInvite({ sandboxId: "demo", name, role, now: NOW }).token, NOW);
      if (inv.kind !== "open") throw new Error("invite not open");
      return store.enroll({ invite: inv.invite, userHandle: newUserHandle(), passkey: { id: `k-${name}`, publicKey: new Uint8Array([1]), counter: 0, transports: [], deviceType: "multiDevice", backedUp: true }, now: NOW })!;
    };
    const cmd = (args: string[]) => inviteCommand(args, { db, sessionSecret: DEV_SESSION_SECRET, baseUrl: "http://localhost:8080", now: NOW });
    const inviteOf = (out: string) => {
      const token = /\/invite\/([A-Za-z0-9_-]{43})/.exec(out)![1]!;
      const found = store.lookupInvite(token, NOW);
      if (found.kind !== "open") throw new Error("invite not open");
      return found.invite;
    };
    return { db, store, enrol, cmd, inviteOf };
  }

  it("a new person is an owner unless --role says scheduler", () => {
    const { cmd, inviteOf } = world();
    expect(inviteOf(cmd(["--sandbox", "demo", "--name", "Dana"])).role).toBe("owner");
    expect(inviteOf(cmd(["--sandbox", "demo", "--name", "Sam", "--role", "scheduler"])).role).toBe("scheduler");
  });

  it("--recover keeps the person's own role and name: a scheduler's recovery invite is a scheduler's", () => {
    const { enrol, cmd, inviteOf } = world();
    const sam = enrol("Sam", "scheduler");
    const out = cmd(["--sandbox", "demo", "--recover", sam.id]);
    expect(out).toContain("Invite for Sam (scheduler, new passkey)");
    expect(inviteOf(out)).toMatchObject({ role: "scheduler", name: "Sam", staffId: sam.id });
    const dana = enrol("Dana", "owner");
    expect(inviteOf(cmd(["--sandbox", "demo", "--recover", dana.id, "--role", "owner"]))).toMatchObject({ role: "owner", staffId: dana.id });
  });

  it("--recover refuses a different --role, a disabled person and an unknown id, and writes no invite", () => {
    const { db, enrol, cmd } = world();
    const sam = enrol("Sam", "scheduler");
    const invites = () => (db.prepare("SELECT count(*) AS n FROM staff_invites").get() as { n: number }).n;
    const before = invites();
    expect(() => cmd(["--sandbox", "demo", "--recover", sam.id, "--role", "owner"])).toThrow(/keeps Sam's role \(scheduler\)/);
    db.prepare("UPDATE staff SET disabled_at = ? WHERE id = ?").run(NOW.toISOString(), sam.id);
    expect(() => cmd(["--sandbox", "demo", "--recover", sam.id])).toThrow(InviteRefused);
    expect(() => cmd(["--sandbox", "demo", "--recover", sam.id])).toThrow(/Sam is disabled/);
    expect(() => cmd(["--sandbox", "demo", "--recover", "st_nobody"])).toThrow(/Nobody with id st_nobody/);
    expect(invites()).toBe(before);
  });
});
