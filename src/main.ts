import "dotenv/config";
import { buildLive } from "./app/live.js";
import { liveConfigProblems, loadConfig } from "./config.js";
import { openDb } from "./domain/db.js";
import { createLogger } from "./observability/log.js";
import { StaffStore } from "./staff/store.js";
import { PasskeyStaffAuth } from "./web/passkey-auth.js";

const config = loadConfig();
const log = createLogger(config.LOG_LEVEL);
if (config.telephony === "twilio") {
  // Real calls need every setting right; the messages name settings, never their values.
  const problems = liveConfigProblems(config);
  if (problems.length > 0) {
    for (const p of problems) log.error(p);
    log.error("refusing to start with TELEPHONY=twilio; fix the settings above or set TELEPHONY=fake");
    process.exit(1);
  }
}
// The db is opened here so staff sign-in shares it; buildLive then leaves closing it to this file (preflight M4).
const db = openDb(config.DB_PATH);
const staffStore = new StaffStore(db, config.sessionSecret);
const staffAuth = new PasskeyStaffAuth(staffStore);
// The relying party is the public site: passkeys are bound to its host name and accepted only from its origin.
const base = new URL(config.baseUrl);
const passkeys = { store: staffStore, auth: staffAuth, rp: { id: base.hostname, name: "Covered", origin: base.origin } };
const live = await buildLive(config, { log, db, serverDeps: { staffAuth, passkeys } });
await live.app.listen({ port: config.PORT, host: "0.0.0.0" });
log.info({ wsUrl: config.wsUrl, model: config.LLM_MODEL, voiceModel: config.voiceModel, telephony: config.telephony }, "Covered is listening");

let stopping = false;
const shutdown = async (signal: string) => {
  if (stopping) return;
  stopping = true;
  log.info({ signal }, "shutting down");
  await live.stop();
  db.close();
  process.exit(0);
};
process.once("SIGTERM", () => void shutdown("SIGTERM"));
process.once("SIGINT", () => void shutdown("SIGINT"));
