// Prints a one-time sign-up link (24 h). The first owner of an agency gets their link here; later links come from an owner in the app.
//   local:      npm run staff:invite -- --sandbox demo --name Dana [--role owner|scheduler]
//               npm run staff:invite -- --sandbox demo --recover <staffId>
//   production: node dist/src/staff/cli.js --sandbox <id> --name <name>   (it is in the image's build output)
import "dotenv/config";
import { loadConfig } from "../config.js";
import { openDb } from "../domain/db.js";
import { InviteRefused, inviteCommand } from "./invite-command.js";

try {
  const config = loadConfig();
  const db = openDb(config.DB_PATH);
  try {
    process.stdout.write(inviteCommand(process.argv.slice(2), { db, sessionSecret: config.sessionSecret, baseUrl: config.baseUrl, now: new Date() }));
  } finally {
    db.close();
  }
} catch (err) {
  process.stderr.write(`${err instanceof InviteRefused ? err.message : String(err)}\n`);
  process.exitCode = 1;
}
