import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { coordinatorOnError } from "../src/app/coordinator-deps.js";
import { loadConfig } from "../src/config.js";
import { CampaignCoordinator } from "../src/coordination/campaign.js";
import { EventStore } from "../src/coordination/events.js";
import { recoverCampaigns } from "../src/coordination/recovery.js";
import { openDb } from "../src/domain/db.js";
import { Repo } from "../src/domain/repo.js";
import type { SandboxKind } from "../src/domain/types.js";
import { FakeLlm } from "../src/llm/fake.js";
import { ScriptLlm } from "../src/llm/script.js";
import { pricesFrom, SpendGovernor } from "../src/ops/spend.js";
import { RoutingDialer } from "../src/telephony/routing-dialer.js";
import { RunService } from "../src/tryit/runs.js";
import { RunsRepo } from "../src/tryit/runs-repo.js";
import { createTryitWiring } from "../src/tryit/wiring.js";
import { createLogger } from "../src/observability/log.js";
import { buildServer } from "../src/server.js";
import { DEMO_RUN_INPUT } from "../src/sim/demo-run.js";
import { FakeDialer } from "../src/telephony/fake-dialer.js";
import { StaffStore } from "../src/staff/store.js";
import { toApproveResult } from "../src/web/approve.js";
import { PasskeyStaffAuth } from "../src/web/passkey-auth.js";
import { E2E_CLOSED_PORT_OFFSET, E2E_INVITES, E2E_OTHER_AGENCY } from "./e2e-invites.js";
import { buildE2eWorld, continuingClock, E2E_SANDBOX_ID } from "./e2e-world.js";

// npm run e2e:server: the server Playwright and Lighthouse run against (Task 17).
// A throwaway SIM database, a real campaign coordinator, the built web app. No network, no keys, nothing paid.
const port = Number(process.env.E2E_PORT ?? 4173);
// One fixed folder, emptied at boot: a killed run leaves one folder behind, never a new one each time.
const dir = join(tmpdir(), "covered-e2e");
try {
  rmSync(dir, { recursive: true, force: true });
} catch (err) {
  // Windows refuses to delete a database another process holds open: say so, never fall back to another folder.
  console.error(`e2e server: ${dir} is in use (is another e2e server still running? stop it, or end the stray node process) [${(err as NodeJS.ErrnoException).code ?? "error"}]`);
  process.exit(1);
}
mkdirSync(dir, { recursive: true });
const db = openDb(join(dir, "e2e.db"));
const world = await buildE2eWorld(db);

const last = db.prepare("SELECT MAX(at) AS at FROM events").get() as { at: string };
const clock = continuingClock(last.at);
const log = createLogger(process.env.E2E_LOG ?? "warn");
// The approve route and the coordinator emit through this one store, so a booking reaches every open stream.
const events = new EventStore(db, (err) => log.error({ err }, "event listener failed"));
// Nobody answers a live dial here: the e2e world only books through approvals.
const dialer = new FakeDialer({ clock, script: () => ({ kind: "no_answer" }) });

// ── Try it (text mode): the judge wiring is live.ts's own (src/tryit/wiring.ts). A judge sandbox's legs go to their own fake
// phone, never to `dialer`; every other leg still goes to the old no_answer dialer, so the e2e worlds above are unchanged.
// Minh rings until the judge answers; Rosa declines and Grace's voicemail picks up; the model is scripted (no keys, no network).
// Try it's limits are production defaults everywhere but here: one e2e run starts more runs than a visitor's three a day.
const config = loadConfig({ DEMO_SANDBOX_ID: E2E_SANDBOX_ID, VALIDATE_TWILIO_SIGNATURE: "false", TRY_RUNS_PER_IP_PER_DAY: "1000", TRY_RUNS_AT_ONCE: "50" });
const repo = new Repo(db);
const runsRepo = new RunsRepo(db);
const onError = coordinatorOnError(log);
const wiring = createTryitWiring({ db, repo, config, clock, log, onError, coordinator: () => coordinator });
const spend = new SpendGovernor({ repo, clock, prices: pricesFrom(config), dailyCeilingUsd: config.DAILY_SPEND_CEILING_USD, campaignCapUsd: config.CAMPAIGN_SPEND_CAP_USD });
const router = new RoutingDialer({ judge: wiring.judgeFake, other: dialer, isJudge: wiring.isJudge, sandboxOf: wiring.attemptSandbox });
const coordinator: CampaignCoordinator = new CampaignCoordinator({
  db, events, dialer: router, clock, tz: DEMO_RUN_INPUT.tz ?? "America/New_York", onError,
  sourceFor: () => "sim",
  turnText: wiring.turnText,
  playedByAi: (cg) => wiring.judgePlayedByAi(cg) ?? true,
  onAnswered: (lane) => { if (wiring.isJudge(lane.sandboxId)) return wiring.judgeAnswered(lane); },
  onLaneEnded: (attemptId) => wiring.laneEnded(router, attemptId),
});
/** The scripted model: a "yes" from the judge books the shift (accept_shift), then confirms and hangs up; anything else is "Okay.". */
// Every step reports the tokens a turn costs, so the judge's spend and its per-run cap are exercised as in production.
const usage = { inputTokens: 300, outputTokens: 30 };
const scripted = new ScriptLlm(Array.from({ length: 200 }, () => (items) => {
  const last = items[items.length - 1];
  if (last?.kind === "tool_results") {
    // Once the booking is confirmed Covered hangs up, as the model does (end_call); after that tool's result it only says goodbye.
    const hungUp = items.some((i) => i.kind === "assistant" && i.toolCalls.some((c) => c.name === "end_call"));
    return hungUp ? { text: ["Goodbye."], usage } : { text: ["You're booked."], toolCalls: [{ id: "t2", name: "end_call", input: { outcome: "booked Lan's shift" } }], usage };
  }
  if (last?.kind === "user" && /\byes\b/i.test(last.text)) return { toolCalls: [{ id: "t1", name: "accept_shift", input: {} }], usage };
  return { text: ["Okay."], usage };
}));
const lanes = wiring.buildLanes({ llm: new FakeLlm([]), llmFor: () => scripted, onUsage: (s, u) => { spend.recordLlm({ sandboxId: s.sandboxId, campaignId: s.campaignId, inputTokens: u.inputTokens, outputTokens: u.outputTokens }); } });
const runs = new RunService({ db, repo, runs: runsRepo, coordinator, events, clock, spend, lanes, config, onError });
await recoverCampaigns({ db, coordinator, onError: coordinatorOnError(log) });

// Staff sign-in: one open, one expired and one used invite at fixed tokens (scripts/e2e-invites.ts), for the passkey e2e.
const staffStore = new StaffStore(db, config.sessionSecret);
const staffAuth = new PasskeyStaffAuth(staffStore);
const now = new Date();
staffStore.createInvite({ sandboxId: E2E_SANDBOX_ID, name: "Dana", role: "owner", now, token: E2E_INVITES.open });
staffStore.createInvite({ sandboxId: E2E_SANDBOX_ID, name: "Old link", role: "scheduler", now: new Date(now.getTime() - 25 * 3_600_000), token: E2E_INVITES.expired });
const used = staffStore.createInvite({ sandboxId: E2E_SANDBOX_ID, name: "Used link", role: "scheduler", now, token: E2E_INVITES.used });
db.prepare("UPDATE staff_invites SET used_at = ? WHERE token_hash = ?").run(now.toISOString(), staffStore.hash(used.token));
// Staff of another agency (no campaigns of its own): signed in, they must be told a Board is not theirs (403).
db.prepare("INSERT INTO sandboxes (id, kind, created_at) VALUES (?, 'agency', ?)").run(E2E_OTHER_AGENCY, now.toISOString());
staffStore.createInvite({ sandboxId: E2E_OTHER_AGENCY, name: "Priya", role: "owner", now, token: E2E_INVITES.otherAgency });
// WebAuthn refuses an IP as relying party (ruling B12): passkey tests open http://localhost:<port>.
const passkeys = { store: staffStore, auth: staffAuth, rp: { id: "localhost", name: "Covered", origin: `http://localhost:${port}` } };

const app = await buildServer({
  config, repo, llm: new FakeLlm([]), log,
  events, now: () => clock.now(), tryit: { runs, lanes, runsRepo },
  approve: async (campaignId) => toApproveResult(await coordinator.approve({ campaignId })),
  staffAuth, passkeys,
});

/**
 * The first brotli request for a file costs about 0.6 s (static.ts compresses on demand and caches). Compress every page and asset
 * once before the server reports ready, so the first Playwright or Lighthouse request is not the one that pays, and LCP is not skewed.
 */
async function warmCompression(server: FastifyInstance): Promise<number> {
  const urls = ["/", "/status", "/try", ...readdirSync(join(process.cwd(), "dist", "web", "assets")).map((f) => `/assets/${f}`)];
  for (const url of urls) {
    for (const encoding of ["br", "gzip"]) {
      const res = await server.inject({ method: "GET", url, headers: { "accept-encoding": encoding } });
      if (res.statusCode !== 200) throw new Error(`warm-up GET ${url} answered ${res.statusCode}: run npm run build first`);
    }
  }
  return urls.length;
}

/** The same campaigns, served the way an agency's sandbox is: nobody reads them without that sandbox's session (spec §2.7). */
class ClosedRepo extends Repo {
  override sandboxKind(id: string): SandboxKind | null { return id === E2E_SANDBOX_ID ? "agency" : super.sandboxKind(id); }
}
// A second listener for the signed-out (401) and not-yours (403) e2e: the real gates over real campaigns with real names, so a
// leak would show. Same database, same staff sessions (a cookie is per host, not per port), no approvals.
const closedPort = port + E2E_CLOSED_PORT_OFFSET;
const closed = await buildServer({
  config, repo: new ClosedRepo(db), llm: new FakeLlm([]), log, events, now: () => clock.now(), staffAuth,
  passkeys: { ...passkeys, rp: { ...passkeys.rp, origin: `http://localhost:${closedPort}` } },
});

const warmed = await warmCompression(app);
await closed.listen({ port: closedPort, host: "127.0.0.1" });
await app.listen({ port, host: "127.0.0.1" });
// The e2e world's ids go in the line: Lighthouse CI waits for "e2e server on".
console.log(`e2e server on http://127.0.0.1:${port} ${JSON.stringify(world)} (${warmed} files warmed)`);

const stop = async () => {
  runs.stop();
  await runs.drain();
  coordinator.stop();
  await closed.close();
  await app.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
