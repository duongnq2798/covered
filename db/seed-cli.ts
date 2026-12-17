import "dotenv/config";
import { loadConfig } from "../src/config.js";
import { openDb } from "../src/domain/db.js";
import { applyDemoCallerLanguage } from "./demo-language.js";
import { applyDemoPhones } from "./demo-phones.js";
import { seedSandbox } from "./seed.js";

const config = loadConfig();
const db = openDb(config.DB_PATH);
seedSandbox(db, { sandboxId: config.DEMO_SANDBOX_ID, now: new Date(), callerPhone: config.DEMO_CALLER_PHONE });
const onRealPhones = applyDemoPhones(db, { sandboxId: config.DEMO_SANDBOX_ID, phones: config, twilioNumber: config.TWILIO_PHONE_NUMBER });
applyDemoCallerLanguage(db, { sandboxId: config.DEMO_SANDBOX_ID, language: config.DEMO_CALLER_LANGUAGE });
console.log(`Seeded sandbox "${config.DEMO_SANDBOX_ID}" in ${config.DB_PATH}`);
if (onRealPhones.length > 0) console.log(`On real phones: ${onRealPhones.join(", ")}`);
