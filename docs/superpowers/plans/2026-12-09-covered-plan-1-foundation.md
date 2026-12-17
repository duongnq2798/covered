# Covered — Plan 1: Foundation & First Real Call — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A caregiver phones the Twilio number, talks to Claude through ConversationRelay, and Covered records a real call-out in the database (with barge-in, silence handling, latency metrics, and a text-mode simulator for cheap iteration).

**Architecture:** One Node 22 TypeScript service (Fastify). Twilio hits `/twiml/inbound`, receives `<Connect><ConversationRelay>` TwiML, and opens a WebSocket to `/relay`. A `RelaySession` translates the ConversationRelay protocol into calls on a provider-agnostic `ConversationEngine`, which streams Claude tokens straight back to Twilio and executes zod-validated tools against a SQLite domain (`node:sqlite`). Outbound fan-out, web UI and deployment are later plans (see `2026-12-09-covered-roadmap.md`).

**Tech Stack:** Node ≥ 22.13 (built-in `node:sqlite`), TypeScript (NodeNext ESM), Fastify 5 + `@fastify/websocket` + `@fastify/formbody`, `twilio` (signature validation only), `@anthropic-ai/sdk`, `zod` v4, `pino`, `vitest`, `tsx`.

**Spec:** `docs/superpowers/specs/2026-12-09-covered-design.md` (+ `docs/CONVERSATION_DESIGN.md`, `docs/AGENT_PERSONA.md`, `docs/VOICE_TEST_CASES.md`, `docs/TWILIO_ARCHITECTURE.md`).

## Global Constraints

- Primary Twilio technology: **ConversationRelay, used directly** (no Agent Connect, no Media Streams).
- LLM behind the `LlmAdapter` interface; Anthropic is one implementation. Default model `claude-opus-5-5`, `output_config.effort: "low"`; final model choice is the **user's** after Task 12.
- Every tool: zod input schema, role authorization, timeout (default 3000 ms), audit row in `tool_calls`, result shape `{ok:true,data,say?} | {ok:false,error,say,retryable}`.
- The agent never claims an action happened unless a tool returned `ok: true`.
- Validate `X-Twilio-Signature` on every Twilio webhook and on the WebSocket upgrade (`VALIDATE_TWILIO_SIGNATURE=true` by default).
- Secrets only in environment variables; `.env` is git-ignored; never log Auth Token, API keys, or full phone numbers (mask to last 4 digits).
- Only synthetic demo data (fictional agency *Northfield Home Care*, `555-01xx` numbers), except the user's own phone bound to demo caregiver Lan via `DEMO_CALLER_PHONE`.
- Spoken output: no markdown, no IDs read aloud, one question per turn, explicit confirmation before `report_callout` / `cancel_callout`.
- Silence: reprompt after 7 s of silence following the agent's speech, end politely after a second 7 s.
- No SMS anywhere.
- No real-money action (Twilio upgrade, number purchase, Anthropic credit) without the user's explicit approval.

## Review Focus

1. **Interrupt with no turn running** (caller talks over the welcome greeting) → no crash; the next turn tells the model what was heard. Test in Task 6.
2. **`prompt`/`dtmf` before `setup`, or frames after the socket closed** → ignored silently. Test in Task 8.
3. **Caller ID that is anonymous, `client:…`, or malformed** → generic greeting, no shift data exposed. Test in Task 10.
4. **Model passes another caregiver's `shift_id`** → `not_your_shift`, database unchanged. Test in Task 4.
5. **Malformed or unknown WebSocket frames** → ignored; 10 consecutive bad frames close the socket. Test in Task 8.

---

### Task 1: Project scaffold, config, logger

**Files:**
- Create: `package.json`, `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts`, `.gitignore`, `.env.example`
- Create: `src/config.ts`, `src/observability/log.ts`
- Test: `test/config.test.ts`, `test/observability/log.test.ts`

**Interfaces:**
- Produces: `loadConfig(env?): Config` (fields below + `wsUrl`), `createLogger(level): Logger`, `maskPhone(v): string`, type `Logger`.

- [ ] **Step 1: Initialise git and package files**

Run:
```bash
git init
```
Create `package.json`:
```json
{
  "name": "covered",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "engines": { "node": ">=22.13" },
  "scripts": {
    "dev": "tsx watch src/main.ts",
    "build": "tsc -p tsconfig.build.json && node -e \"require('node:fs').cpSync('db/schema.sql','dist/db/schema.sql')\"",
    "start": "node dist/src/main.js",
    "test": "vitest run",
    "typecheck": "tsc --noEmit -p tsconfig.json",
    "seed": "tsx db/seed-cli.ts",
    "sim": "tsx src/sim/cli.ts",
    "bench": "tsx scripts/bench-llm.ts",
    "report:latency": "tsx scripts/latency-report.ts"
  }
}
```
Run:
```bash
npm install fastify @fastify/websocket @fastify/formbody @anthropic-ai/sdk twilio zod pino dotenv
npm install -D typescript tsx vitest @types/node @types/ws pino-pretty
```
Expected: installs without errors; `zod` resolves to v4.x (check `npm ls zod`). If it resolves to v3, run `npm install zod@^4`.

`tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2023",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "types": ["node"],
    "rootDir": ".",
    "outDir": "dist",
    "noEmit": true
  },
  "include": ["src", "db", "scripts", "test", "vitest.config.ts"]
}
```
`tsconfig.build.json`:
```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": { "noEmit": false },
  "include": ["src", "db"],
  "exclude": ["test", "scripts"]
}
```
`vitest.config.ts`:
```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["test/**/*.test.ts"], environment: "node" },
});
```
`.gitignore`:
```
node_modules/
dist/
data/
coverage/
.env
*.db
*.db-*
```
`.env.example`:
```bash
# Server
PORT=8080
PUBLIC_BASE_URL=https://your-subdomain.ngrok-free.app
LOG_LEVEL=info
DB_PATH=./data/covered.db

# Twilio (Console > Account Info). Never commit real values.
TWILIO_ACCOUNT_SID=
TWILIO_AUTH_TOKEN=
TWILIO_PHONE_NUMBER=
VALIDATE_TWILIO_SIGNATURE=true

# Anthropic (or run `ant auth login` locally instead of setting a key)
ANTHROPIC_API_KEY=
LLM_MODEL=claude-opus-5-5
LLM_EFFORT=low
LLM_FALLBACKS=false

# Demo agency
AGENCY_NAME=Northfield Home Care
AGENCY_TZ=America/New_York
DEMO_SANDBOX_ID=demo
# Your own phone in E.164 (e.g. +84...), bound to demo caregiver "Lan"
DEMO_CALLER_PHONE=

# Voice (ConversationRelay)
TTS_PROVIDER=ElevenLabs
TTS_VOICE=
```

- [ ] **Step 2: Write the failing tests**

`test/config.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

describe("loadConfig", () => {
  it("derives the wss relay URL from PUBLIC_BASE_URL", () => {
    const c = loadConfig({ PUBLIC_BASE_URL: "https://abc.ngrok-free.app/" });
    expect(c.wsUrl).toBe("wss://abc.ngrok-free.app/relay");
  });

  it("applies safe defaults", () => {
    const c = loadConfig({});
    expect(c.PORT).toBe(8080);
    expect(c.LLM_MODEL).toBe("claude-opus-5-5");
    expect(c.LLM_EFFORT).toBe("low");
    expect(c.VALIDATE_TWILIO_SIGNATURE).toBe(true);
    expect(c.AGENCY_TZ).toBe("America/New_York");
  });

  it("parses boolean flags", () => {
    const c = loadConfig({ VALIDATE_TWILIO_SIGNATURE: "false", LLM_FALLBACKS: "true" });
    expect(c.VALIDATE_TWILIO_SIGNATURE).toBe(false);
    expect(c.LLM_FALLBACKS).toBe(true);
  });

  it("rejects an invalid effort level", () => {
    expect(() => loadConfig({ LLM_EFFORT: "turbo" })).toThrow();
  });
});
```
`test/observability/log.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { maskPhone } from "../../src/observability/log.js";

describe("maskPhone", () => {
  it("keeps only the last four digits", () => {
    expect(maskPhone("+84900000000")).toBe("***0000");
  });
  it("leaves browser client identities readable", () => {
    expect(maskPhone("client:demo-minh")).toBe("client:demo-minh");
  });
  it("handles empty and short values", () => {
    expect(maskPhone(undefined)).toBe("");
    expect(maskPhone("123")).toBe("***");
  });
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `npx vitest run test/config.test.ts test/observability/log.test.ts`
Expected: FAIL — cannot resolve `../src/config.js` / `log.js`.

- [ ] **Step 4: Implement**

`src/config.ts`:
```ts
import { z } from "zod";

const bool = (def: "true" | "false") =>
  z.enum(["true", "false"]).default(def).transform((v) => v === "true");

const Env = z.object({
  PORT: z.coerce.number().int().positive().default(8080),
  PUBLIC_BASE_URL: z.url().default("http://localhost:8080"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  DB_PATH: z.string().default("./data/covered.db"),
  TWILIO_ACCOUNT_SID: z.string().default(""),
  TWILIO_AUTH_TOKEN: z.string().default(""),
  TWILIO_PHONE_NUMBER: z.string().default(""),
  VALIDATE_TWILIO_SIGNATURE: bool("true"),
  ANTHROPIC_API_KEY: z.string().optional(),
  LLM_MODEL: z.string().default("claude-opus-5-5"),
  LLM_EFFORT: z.enum(["low", "medium", "high"]).default("low"),
  LLM_FALLBACKS: bool("false"),
  AGENCY_NAME: z.string().default("Northfield Home Care"),
  AGENCY_TZ: z.string().default("America/New_York"),
  DEMO_SANDBOX_ID: z.string().default("demo"),
  DEMO_CALLER_PHONE: z.string().optional(),
  TTS_PROVIDER: z.enum(["ElevenLabs", "Google", "Amazon"]).default("ElevenLabs"),
  TTS_VOICE: z.string().optional(),
});

export type Config = z.infer<typeof Env> & { wsUrl: string; baseUrl: string };

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const cleaned = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v !== ""));
  const parsed = Env.parse(cleaned);
  const baseUrl = parsed.PUBLIC_BASE_URL.replace(/\/+$/, "");
  const wsUrl = baseUrl.replace(/^http/, "ws") + "/relay";
  return { ...parsed, baseUrl, wsUrl };
}
```
`src/observability/log.ts`:
```ts
import { pino } from "pino";

export type Logger = pino.Logger;

export function createLogger(level: string): Logger {
  return pino({
    level,
    redact: {
      paths: ['req.headers["x-twilio-signature"]', "req.headers.authorization", "*.authToken", "*.apiKey"],
      remove: true,
    },
  });
}

export function maskPhone(v: string | null | undefined): string {
  if (!v) return "";
  if (v.startsWith("client:")) return v;
  const digits = v.replace(/\D/g, "");
  return digits.length <= 4 ? "***" : `***${digits.slice(-4)}`;
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run test/config.test.ts test/observability/log.test.ts && npm run typecheck`
Expected: PASS, typecheck clean.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json tsconfig.json tsconfig.build.json vitest.config.ts .gitignore .env.example src test
git commit -m "chore: scaffold Covered service with config and logger"
```

---

### Task 2: SQLite schema and demo seed

**Files:**
- Create: `db/schema.sql`, `src/domain/db.ts`, `db/seed.ts`, `db/seed-cli.ts`
- Test: `test/domain/seed.test.ts`

**Interfaces:**
- Consumes: `loadConfig` (seed-cli only).
- Produces: `openDb(path): Db` (type `Db = DatabaseSync`), `seedSandbox(db, opts: { sandboxId: string; now: Date; callerPhone?: string }): void`, `roundUpToHour(d: Date): Date`. Seed IDs used by later tasks: caregivers `cg_lan`, `cg_minh`, `cg_rosa`, `cg_grace`, `cg_tuan`; scheduler `st_dana`; clients `cl_alvarez`, `cl_okafor`; Lan's shifts `sh_lan_1` (starts `roundUpToHour(now + 2h)`, 4 h, Mrs. Alvarez) and `sh_lan_2` (starts `sh_lan_1.start + 30h`, 4 h, Mr. Okafor). Default Lan phone `+15550100001`.

- [ ] **Step 1: Write the failing test**

`test/domain/seed.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { openDb } from "../../src/domain/db.js";
import { roundUpToHour, seedSandbox } from "../../db/seed.js";

const NOW = new Date("2026-12-10T10:02:00Z");

describe("seedSandbox", () => {
  it("creates the demo roster, clients and Lan's two upcoming shifts", () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: NOW });
    const count = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
    expect(count("SELECT COUNT(*) n FROM caregivers WHERE sandbox_id='demo'")).toBe(6);
    expect(count("SELECT COUNT(*) n FROM clients WHERE sandbox_id='demo'")).toBe(2);
    const lan1 = db.prepare("SELECT start_at, end_at, assignee_id, status FROM shifts WHERE id='sh_lan_1'").get() as Record<string, string>;
    expect(lan1.start_at).toBe("2026-12-10T13:00:00.000Z");
    expect(lan1.end_at).toBe("2026-12-10T17:00:00.000Z");
    expect(lan1.assignee_id).toBe("cg_lan");
    expect(lan1.status).toBe("scheduled");
  });

  it("binds the caller phone to Lan when provided", () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: NOW, callerPhone: "+84900000000" });
    const row = db.prepare("SELECT id FROM caregivers WHERE phone='+84900000000'").get() as { id: string };
    expect(row.id).toBe("cg_lan");
  });

  it("is idempotent", () => {
    const db = openDb(":memory:");
    seedSandbox(db, { sandboxId: "demo", now: NOW });
    seedSandbox(db, { sandboxId: "demo", now: NOW });
    const n = (db.prepare("SELECT COUNT(*) n FROM shifts").get() as { n: number }).n;
    expect(n).toBe(8);
  });

  it("rounds up to the next whole hour", () => {
    expect(roundUpToHour(new Date("2026-12-10T12:02:00Z")).toISOString()).toBe("2026-12-10T13:00:00.000Z");
    expect(roundUpToHour(new Date("2026-12-10T12:00:00Z")).toISOString()).toBe("2026-12-10T12:00:00.000Z");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/domain/seed.test.ts`
Expected: FAIL — modules not found.

- [ ] **Step 3: Implement**

`db/schema.sql`:
```sql
CREATE TABLE IF NOT EXISTS sandboxes (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('demo','judge')),
  created_at TEXT NOT NULL,
  expires_at TEXT
);

CREATE TABLE IF NOT EXISTS caregivers (
  id TEXT PRIMARY KEY,
  sandbox_id TEXT NOT NULL REFERENCES sandboxes(id),
  kind TEXT NOT NULL DEFAULT 'caregiver' CHECK (kind IN ('caregiver','scheduler')),
  first_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  skills TEXT NOT NULL DEFAULT '[]',
  home_lat REAL NOT NULL DEFAULT 0,
  home_lng REAL NOT NULL DEFAULT 0,
  preferred_language TEXT NOT NULL DEFAULT 'en-US',
  weekly_hours_scheduled REAL NOT NULL DEFAULT 0,
  reliability REAL NOT NULL DEFAULT 0.9,
  calls_opt_in INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS caregivers_phone ON caregivers(sandbox_id, phone);

CREATE TABLE IF NOT EXISTS clients (
  id TEXT PRIMARY KEY,
  sandbox_id TEXT NOT NULL REFERENCES sandboxes(id),
  display_name TEXT NOT NULL,
  street TEXT NOT NULL,
  full_address TEXT NOT NULL,
  lat REAL NOT NULL DEFAULT 0,
  lng REAL NOT NULL DEFAULT 0,
  required_skills TEXT NOT NULL DEFAULT '[]',
  language TEXT NOT NULL DEFAULT 'en-US',
  notes_pre_accept TEXT NOT NULL DEFAULT '',
  notes_post_accept TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS shifts (
  id TEXT PRIMARY KEY,
  sandbox_id TEXT NOT NULL REFERENCES sandboxes(id),
  client_id TEXT NOT NULL REFERENCES clients(id),
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  assignee_id TEXT REFERENCES caregivers(id),
  status TEXT NOT NULL CHECK (status IN ('scheduled','open','covered','cancelled')),
  covered_at TEXT
);

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  sandbox_id TEXT NOT NULL REFERENCES sandboxes(id),
  shift_id TEXT NOT NULL REFERENCES shifts(id),
  callout_caregiver_id TEXT NOT NULL REFERENCES caregivers(id),
  reason_category TEXT NOT NULL,
  handover_note TEXT,
  status TEXT NOT NULL CHECK (status IN ('CREATED','RANKING','DIALING','FILLED','ESCALATED','HANDED_OFF','CANCELLED','UNFILLED')),
  followup_preference TEXT CHECK (followup_preference IN ('stay','callback')),
  wave INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  filled_at TEXT,
  filled_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS campaigns_one_active_per_shift
  ON campaigns(shift_id) WHERE status IN ('CREATED','RANKING','DIALING');

CREATE TABLE IF NOT EXISTS attempts (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  caregiver_id TEXT NOT NULL REFERENCES caregivers(id),
  call_sid TEXT,
  wave INTEGER NOT NULL,
  rank INTEGER NOT NULL,
  rank_reasons TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL,
  decline_reason TEXT
);

CREATE TABLE IF NOT EXISTS partial_offers (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  caregiver_id TEXT NOT NULL REFERENCES caregivers(id),
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  status TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS calls (
  id TEXT PRIMARY KEY,
  sandbox_id TEXT NOT NULL REFERENCES sandboxes(id),
  call_sid TEXT UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('callout','candidate','scheduler')),
  direction TEXT NOT NULL CHECK (direction IN ('inbound','outbound')),
  person_id TEXT,
  from_number TEXT,
  to_number TEXT,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  end_reason TEXT
);

CREATE TABLE IF NOT EXISTS turns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  call_id TEXT NOT NULL REFERENCES calls(id),
  idx INTEGER NOT NULL,
  user_text TEXT NOT NULL,
  spoken TEXT NOT NULL,
  interrupted INTEGER NOT NULL DEFAULT 0,
  t_prompt INTEGER NOT NULL,
  t_first_delta INTEGER,
  t_first_send INTEGER,
  t_done INTEGER NOT NULL,
  tool_ms TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS tool_calls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  call_id TEXT NOT NULL,
  name TEXT NOT NULL,
  input TEXT NOT NULL,
  result TEXT NOT NULL,
  ok INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sandbox_id TEXT NOT NULL,
  campaign_id TEXT,
  call_id TEXT,
  type TEXT NOT NULL,
  payload TEXT NOT NULL DEFAULT '{}',
  at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS demo_bindings (
  phone TEXT PRIMARY KEY,
  sandbox_id TEXT NOT NULL,
  caregiver_id TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
```
`src/domain/db.ts`:
```ts
import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export type Db = DatabaseSync;

const SCHEMA = readFileSync(new URL("../../db/schema.sql", import.meta.url), "utf8");

export function openDb(path: string): Db {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA);
  return db;
}

export function inTransaction<T>(db: Db, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
```
`db/seed.ts`:
```ts
import { inTransaction, type Db } from "../src/domain/db.js";

const HOUR = 3_600_000;

export function roundUpToHour(d: Date): Date {
  return new Date(Math.ceil(d.getTime() / HOUR) * HOUR);
}

export function seedSandbox(db: Db, opts: { sandboxId: string; now: Date; callerPhone?: string }): void {
  const sb = opts.sandboxId;
  const iso = (d: Date) => d.toISOString();
  const start1 = roundUpToHour(new Date(opts.now.getTime() + 2 * HOUR));
  const start2 = new Date(start1.getTime() + 30 * HOUR);

  inTransaction(db, () => {
    const callIds = `(SELECT id FROM calls WHERE sandbox_id = '${sb.replace(/'/g, "''")}')`;
    db.prepare(`DELETE FROM turns WHERE call_id IN ${callIds}`).run();
    db.prepare(`DELETE FROM tool_calls WHERE call_id IN ${callIds}`).run();
    db.prepare("DELETE FROM events WHERE sandbox_id = ?").run(sb);
    db.prepare("DELETE FROM calls WHERE sandbox_id = ?").run(sb);
    db.prepare("DELETE FROM partial_offers WHERE campaign_id IN (SELECT id FROM campaigns WHERE sandbox_id = ?)").run(sb);
    db.prepare("DELETE FROM attempts WHERE campaign_id IN (SELECT id FROM campaigns WHERE sandbox_id = ?)").run(sb);
    db.prepare("DELETE FROM campaigns WHERE sandbox_id = ?").run(sb);
    db.prepare("DELETE FROM shifts WHERE sandbox_id = ?").run(sb);
    db.prepare("DELETE FROM clients WHERE sandbox_id = ?").run(sb);
    db.prepare("DELETE FROM demo_bindings WHERE sandbox_id = ?").run(sb);
    db.prepare("DELETE FROM caregivers WHERE sandbox_id = ?").run(sb);
    db.prepare("DELETE FROM sandboxes WHERE id = ?").run(sb);

    db.prepare("INSERT INTO sandboxes (id, kind, created_at) VALUES (?, 'demo', ?)").run(sb, iso(opts.now));

    const cg = db.prepare(`INSERT INTO caregivers
      (id, sandbox_id, kind, first_name, phone, skills, home_lat, home_lng, preferred_language, weekly_hours_scheduled, reliability)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    cg.run("cg_lan", sb, "caregiver", "Lan", opts.callerPhone ?? "+15550100001", '["personal_care"]', 42.651, -73.755, "en-US", 28, 0.92);
    cg.run("cg_minh", sb, "caregiver", "Minh", "+15550100002", '["personal_care","meds_reminder"]', 42.66, -73.77, "en-US", 24, 0.95);
    cg.run("cg_rosa", sb, "caregiver", "Rosa", "+15550100003", '["personal_care","hoyer_lift"]', 42.7, -73.8, "en-US", 30, 0.9);
    cg.run("cg_grace", sb, "caregiver", "Grace", "+15550100004", '["personal_care"]', 42.64, -73.74, "es-US", 16, 0.85);
    cg.run("cg_tuan", sb, "caregiver", "Tuan", "+15550100005", '["personal_care","meds_reminder"]', 42.67, -73.76, "en-US", 38, 0.9);
    cg.run("st_dana", sb, "scheduler", "Dana", "+15550100009", "[]", 42.65, -73.75, "en-US", 0, 1);

    const cl = db.prepare(`INSERT INTO clients
      (id, sandbox_id, display_name, street, full_address, lat, lng, required_skills, notes_pre_accept, notes_post_accept)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    cl.run("cl_alvarez", sb, "Mrs. Alvarez", "Pine Street", "214 Pine Street", 42.655, -73.76, '["personal_care"]',
      "Friendly dog named Biscuit. Needs help with breakfast and a medication reminder.",
      "Key is in the lockbox; the office gives the code. She prefers tea, not coffee.");
    cl.run("cl_okafor", sb, "Mr. Okafor", "Elm Avenue", "38 Elm Avenue", 42.662, -73.781, '["personal_care","meds_reminder"]',
      "Uses a walker. Lunch preparation and a short walk outside if the weather is good.",
      "Ring twice; he takes a moment to reach the door. Medication list is on the fridge.");

    const sh = db.prepare(`INSERT INTO shifts (id, sandbox_id, client_id, start_at, end_at, assignee_id, status)
      VALUES (?, ?, ?, ?, ?, ?, 'scheduled')`);
    sh.run("sh_lan_1", sb, "cl_alvarez", iso(start1), iso(new Date(start1.getTime() + 4 * HOUR)), "cg_lan");
    sh.run("sh_lan_2", sb, "cl_okafor", iso(start2), iso(new Date(start2.getTime() + 4 * HOUR)), "cg_lan");
    for (let i = 1; i <= 6; i++) {
      const past = new Date(start1.getTime() - i * 7 * 24 * HOUR);
      sh.run(`sh_hist_minh_${i}`, sb, "cl_alvarez", iso(past), iso(new Date(past.getTime() + 4 * HOUR)), "cg_minh");
    }
  });
}
```
`db/seed-cli.ts`:
```ts
import "dotenv/config";
import { loadConfig } from "../src/config.js";
import { openDb } from "../src/domain/db.js";
import { seedSandbox } from "./seed.js";

const config = loadConfig();
const db = openDb(config.DB_PATH);
seedSandbox(db, { sandboxId: config.DEMO_SANDBOX_ID, now: new Date(), callerPhone: config.DEMO_CALLER_PHONE });
console.log(`Seeded sandbox "${config.DEMO_SANDBOX_ID}" in ${config.DB_PATH}`);
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run test/domain/seed.test.ts`
Expected: PASS (4 tests). An `ExperimentalWarning` for `node:sqlite` on some Node versions is acceptable.

- [ ] **Step 5: Commit**

```bash
git add db src/domain/db.ts test/domain/seed.test.ts
git commit -m "feat: SQLite schema and synthetic demo agency seed"
```

---

### Task 3: Domain repository (callers, shifts, call-outs, calls, audit)

**Files:**
- Create: `src/domain/types.ts`, `src/domain/repo.ts`
- Test: `test/domain/repo.test.ts`

**Interfaces:**
- Consumes: `openDb`, `inTransaction`, `seedSandbox`.
- Produces (all on `class Repo`, constructed `new Repo(db)`):
  - `findPersonByPhone(sandboxId: string, phone: string): Person | null`
  - `getPerson(id: string): Person | null`
  - `upcomingShifts(personId: string, from: Date, hours: number): ShiftView[]`
  - `createCallout(i: { sandboxId: string; shiftId: string; caregiverId: string; reason: ReasonCategory; note: string | null; now: Date }): CalloutResult`
  - `cancelCallout(i: { campaignId: string; caregiverId: string; now: Date }): CancelResult`
  - `setFollowupPreference(campaignId: string, caregiverId: string, pref: "stay" | "callback"): boolean`
  - `logLateArrival(i: { shiftId: string; caregiverId: string; etaMinutes: number; callId: string; now: Date }): boolean`
  - `addEvent(e: { sandboxId: string; type: string; payload?: unknown; campaignId?: string | null; callId?: string | null; now: Date }): void`
  - `getCampaign(id: string): Campaign | null`
  - `createCall(c: Omit<CallRecord, "id"> & { now: Date }): string` (returns `call_…` id)
  - `getCall(id: string): CallRecord | null`
  - `endCall(id: string, reason: string, now: Date): void`
  - `recordTurn(callId: string, t: TurnRecord): void`
  - `lastTurn(callId: string): (TurnRecord & { idx: number }) | null`
  - `recordToolCall(r: { callId: string; name: string; input: unknown; result: unknown; ok: boolean; durationMs: number; now: Date }): void`
  - `latencyRows(): { tPrompt: number; tFirstDelta: number | null; tFirstSend: number | null }[]`
  - `sandboxExists(id: string): boolean`
  - Types: `Role`, `Person`, `ShiftView`, `ShiftStatus`, `Campaign`, `CampaignStatus`, `ReasonCategory`, `CalloutResult`, `CancelResult`, `CallRecord`, `TurnRecord`.

- [ ] **Step 1: Write the failing tests**

`test/domain/repo.test.ts`:
```ts
import { beforeEach, describe, expect, it } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { openDb, type Db } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";

const NOW = new Date("2026-12-10T10:02:00Z");
let db: Db;
let repo: Repo;

beforeEach(() => {
  db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: NOW, callerPhone: "+84900000001" });
  repo = new Repo(db);
});

const shiftStatus = (id: string) =>
  db.prepare("SELECT status, assignee_id FROM shifts WHERE id = ?").get(id) as { status: string; assignee_id: string | null };

describe("people and shifts", () => {
  it("finds a caregiver by phone within the sandbox", () => {
    expect(repo.findPersonByPhone("demo", "+84900000001")?.firstName).toBe("Lan");
    expect(repo.findPersonByPhone("other", "+84900000001")).toBeNull();
    expect(repo.findPersonByPhone("demo", "+10000000000")).toBeNull();
  });

  it("lists Lan's upcoming shifts in order with client names", () => {
    const shifts = repo.upcomingShifts("cg_lan", NOW, 36);
    expect(shifts.map((s) => s.id)).toEqual(["sh_lan_1", "sh_lan_2"]);
    expect(shifts[0]?.clientName).toBe("Mrs. Alvarez");
    expect(shifts[0]?.street).toBe("Pine Street");
    expect(shifts[0]?.activeCampaignId).toBeNull();
  });
});

describe("createCallout", () => {
  it("opens the shift and creates a CREATED campaign", () => {
    const r = repo.createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: "Dog is friendly", now: NOW });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.alreadyExisted).toBe(false);
    expect(r.campaign.status).toBe("CREATED");
    expect(shiftStatus("sh_lan_1")).toEqual({ status: "open", assignee_id: null });
    expect(repo.upcomingShifts("cg_lan", NOW, 36)[0]?.activeCampaignId).toBe(r.campaign.id);
  });

  it("is idempotent for a duplicate report", () => {
    const a = repo.createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW });
    const b = repo.createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW });
    expect(a.ok && b.ok && b.alreadyExisted && a.campaign.id === b.campaign.id).toBe(true);
  });

  it("refuses another caregiver's shift and changes nothing", () => {
    const r = repo.createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_minh", reason: "sick", note: null, now: NOW });
    expect(r).toEqual({ ok: false, error: "not_your_shift" });
    expect(shiftStatus("sh_lan_1")).toEqual({ status: "scheduled", assignee_id: "cg_lan" });
  });

  it("refuses unknown, other-sandbox and past shifts", () => {
    expect(repo.createCallout({ sandboxId: "demo", shiftId: "nope", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW }))
      .toEqual({ ok: false, error: "shift_not_found" });
    expect(repo.createCallout({ sandboxId: "other", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW }))
      .toEqual({ ok: false, error: "shift_not_found" });
    const later = new Date("2026-12-20T00:00:00Z");
    expect(repo.createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: later }))
      .toEqual({ ok: false, error: "shift_in_past" });
  });
});

describe("cancelCallout", () => {
  it("restores the shift to the original caregiver", () => {
    const r = repo.createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW });
    if (!r.ok) throw new Error("setup failed");
    expect(repo.cancelCallout({ campaignId: r.campaign.id, caregiverId: "cg_lan", now: NOW })).toEqual({ ok: true });
    expect(shiftStatus("sh_lan_1")).toEqual({ status: "scheduled", assignee_id: "cg_lan" });
    expect(repo.getCampaign(r.campaign.id)?.status).toBe("CANCELLED");
  });

  it("refuses when someone already covered it, or when it isn't yours", () => {
    const r = repo.createCallout({ sandboxId: "demo", shiftId: "sh_lan_1", caregiverId: "cg_lan", reason: "sick", note: null, now: NOW });
    if (!r.ok) throw new Error("setup failed");
    expect(repo.cancelCallout({ campaignId: r.campaign.id, caregiverId: "cg_minh", now: NOW })).toEqual({ ok: false, error: "not_yours" });
    db.prepare("UPDATE shifts SET status='covered', assignee_id='cg_minh' WHERE id='sh_lan_1'").run();
    expect(repo.cancelCallout({ campaignId: r.campaign.id, caregiverId: "cg_lan", now: NOW })).toEqual({ ok: false, error: "too_late" });
  });
});

describe("calls and metrics", () => {
  it("records calls, turns and tool calls", () => {
    const callId = repo.createCall({ sandboxId: "demo", callSid: "CA1", role: "callout", direction: "inbound", personId: "cg_lan", from: "+84900000001", to: "+15550000000", now: NOW });
    expect(repo.getCall(callId)?.personId).toBe("cg_lan");
    repo.recordTurn(callId, { userText: "hi", spoken: "Hello", interrupted: false, tPrompt: 1000, tFirstDelta: 1400, tFirstSend: 1410, tDone: 2000, toolMs: {} });
    expect(repo.lastTurn(callId)?.idx).toBe(0);
    expect(repo.latencyRows()).toEqual([{ tPrompt: 1000, tFirstDelta: 1400, tFirstSend: 1410 }]);
    repo.recordToolCall({ callId, name: "end_call", input: { outcome: "x" }, result: { ok: true }, ok: true, durationMs: 3, now: NOW });
    expect((db.prepare("SELECT COUNT(*) n FROM tool_calls").get() as { n: number }).n).toBe(1);
    repo.endCall(callId, "completed", NOW);
    expect((db.prepare("SELECT end_reason FROM calls WHERE id=?").get(callId) as { end_reason: string }).end_reason).toBe("completed");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run test/domain/repo.test.ts`
Expected: FAIL — `../../src/domain/repo.js` not found.

- [ ] **Step 3: Implement**

`src/domain/types.ts`:
```ts
export type Role = "callout" | "candidate" | "scheduler";
export type ShiftStatus = "scheduled" | "open" | "covered" | "cancelled";
export type CampaignStatus =
  | "CREATED" | "RANKING" | "DIALING" | "FILLED" | "ESCALATED" | "HANDED_OFF" | "CANCELLED" | "UNFILLED";
export const ACTIVE_CAMPAIGN_STATUSES: readonly CampaignStatus[] = ["CREATED", "RANKING", "DIALING"];
export type ReasonCategory = "sick" | "family" | "transport" | "other";

export interface Person {
  id: string;
  sandboxId: string;
  kind: "caregiver" | "scheduler";
  firstName: string;
  phone: string;
  preferredLanguage: string;
}

export interface ShiftView {
  id: string;
  clientId: string;
  clientName: string;
  street: string;
  startAt: Date;
  endAt: Date;
  status: ShiftStatus;
  assigneeId: string | null;
  activeCampaignId: string | null;
}

export interface Campaign {
  id: string;
  sandboxId: string;
  shiftId: string;
  calloutCaregiverId: string;
  reasonCategory: ReasonCategory;
  handoverNote: string | null;
  status: CampaignStatus;
  followupPreference: "stay" | "callback" | null;
  createdAt: Date;
}

export type CalloutResult =
  | { ok: true; campaign: Campaign; alreadyExisted: boolean }
  | { ok: false; error: "shift_not_found" | "not_your_shift" | "shift_in_past" | "shift_not_scheduled" };

export type CancelResult = { ok: true } | { ok: false; error: "not_found" | "not_yours" | "too_late" };

export interface CallRecord {
  id: string;
  sandboxId: string;
  callSid: string | null;
  role: Role;
  direction: "inbound" | "outbound";
  personId: string | null;
  from: string | null;
  to: string | null;
}

export interface TurnRecord {
  userText: string;
  spoken: string;
  interrupted: boolean;
  tPrompt: number;
  tFirstDelta: number | null;
  tFirstSend: number | null;
  tDone: number;
  toolMs: Record<string, number>;
}
```
`src/domain/repo.ts`:
```ts
import { randomUUID } from "node:crypto";
import { inTransaction, type Db } from "./db.js";
import type {
  CallRecord, CalloutResult, Campaign, CampaignStatus, CancelResult, Person, ReasonCategory,
  Role, ShiftStatus, ShiftView, TurnRecord,
} from "./types.js";

type Row = Record<string, unknown>;
const ACTIVE_SQL = "('CREATED','RANKING','DIALING')";

function toPerson(r: Row): Person {
  return {
    id: String(r.id), sandboxId: String(r.sandbox_id), kind: r.kind as Person["kind"],
    firstName: String(r.first_name), phone: String(r.phone), preferredLanguage: String(r.preferred_language),
  };
}

function toCampaign(r: Row): Campaign {
  return {
    id: String(r.id), sandboxId: String(r.sandbox_id), shiftId: String(r.shift_id),
    calloutCaregiverId: String(r.callout_caregiver_id), reasonCategory: r.reason_category as ReasonCategory,
    handoverNote: (r.handover_note as string | null) ?? null, status: r.status as CampaignStatus,
    followupPreference: (r.followup_preference as Campaign["followupPreference"]) ?? null,
    createdAt: new Date(String(r.created_at)),
  };
}

export class Repo {
  constructor(private readonly db: Db) {}

  sandboxExists(id: string): boolean {
    return this.db.prepare("SELECT 1 FROM sandboxes WHERE id = ?").get(id) !== undefined;
  }

  findPersonByPhone(sandboxId: string, phone: string): Person | null {
    const r = this.db.prepare("SELECT * FROM caregivers WHERE sandbox_id = ? AND phone = ? AND active = 1").get(sandboxId, phone) as Row | undefined;
    return r ? toPerson(r) : null;
  }

  getPerson(id: string): Person | null {
    const r = this.db.prepare("SELECT * FROM caregivers WHERE id = ?").get(id) as Row | undefined;
    return r ? toPerson(r) : null;
  }

  upcomingShifts(personId: string, from: Date, hours: number): ShiftView[] {
    const until = new Date(from.getTime() + hours * 3_600_000).toISOString();
    const rows = this.db.prepare(`
      SELECT s.id, s.client_id, c.display_name, c.street, s.start_at, s.end_at, s.status, s.assignee_id,
        (SELECT k.id FROM campaigns k WHERE k.shift_id = s.id AND k.callout_caregiver_id = ? AND k.status IN ${ACTIVE_SQL}) AS active_campaign_id
      FROM shifts s JOIN clients c ON c.id = s.client_id
      WHERE (s.assignee_id = ? OR EXISTS (SELECT 1 FROM campaigns k2 WHERE k2.shift_id = s.id
               AND k2.callout_caregiver_id = ? AND k2.status IN ${ACTIVE_SQL}))
        AND s.end_at > ? AND s.start_at < ?
      ORDER BY s.start_at`).all(personId, personId, personId, from.toISOString(), until) as Row[];
    return rows.map((r) => ({
      id: String(r.id), clientId: String(r.client_id), clientName: String(r.display_name), street: String(r.street),
      startAt: new Date(String(r.start_at)), endAt: new Date(String(r.end_at)), status: r.status as ShiftStatus,
      assigneeId: (r.assignee_id as string | null) ?? null, activeCampaignId: (r.active_campaign_id as string | null) ?? null,
    }));
  }

  getCampaign(id: string): Campaign | null {
    const r = this.db.prepare("SELECT * FROM campaigns WHERE id = ?").get(id) as Row | undefined;
    return r ? toCampaign(r) : null;
  }

  createCallout(i: { sandboxId: string; shiftId: string; caregiverId: string; reason: ReasonCategory; note: string | null; now: Date }): CalloutResult {
    return inTransaction(this.db, () => {
      const shift = this.db.prepare("SELECT * FROM shifts WHERE id = ? AND sandbox_id = ?").get(i.shiftId, i.sandboxId) as Row | undefined;
      if (!shift) return { ok: false, error: "shift_not_found" } as const;
      const existing = this.db.prepare(
        `SELECT * FROM campaigns WHERE shift_id = ? AND callout_caregiver_id = ? AND status IN ${ACTIVE_SQL}`,
      ).get(i.shiftId, i.caregiverId) as Row | undefined;
      if (existing) return { ok: true, campaign: toCampaign(existing), alreadyExisted: true } as const;
      if (shift.assignee_id !== i.caregiverId) return { ok: false, error: "not_your_shift" } as const;
      if (new Date(String(shift.end_at)).getTime() <= i.now.getTime()) return { ok: false, error: "shift_in_past" } as const;
      if (shift.status !== "scheduled") return { ok: false, error: "shift_not_scheduled" } as const;

      const id = `cmp_${randomUUID()}`;
      this.db.prepare("UPDATE shifts SET status = 'open', assignee_id = NULL WHERE id = ?").run(i.shiftId);
      this.db.prepare(`INSERT INTO campaigns (id, sandbox_id, shift_id, callout_caregiver_id, reason_category, handover_note, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 'CREATED', ?)`).run(id, i.sandboxId, i.shiftId, i.caregiverId, i.reason, i.note, i.now.toISOString());
      this.insertEvent({ sandboxId: i.sandboxId, campaignId: id, type: "callout.reported", payload: { shiftId: i.shiftId, reason: i.reason }, now: i.now });
      const campaign = toCampaign(this.db.prepare("SELECT * FROM campaigns WHERE id = ?").get(id) as Row);
      return { ok: true, campaign, alreadyExisted: false } as const;
    });
  }

  cancelCallout(i: { campaignId: string; caregiverId: string; now: Date }): CancelResult {
    return inTransaction(this.db, () => {
      const c = this.db.prepare("SELECT * FROM campaigns WHERE id = ?").get(i.campaignId) as Row | undefined;
      if (!c) return { ok: false, error: "not_found" } as const;
      if (c.callout_caregiver_id !== i.caregiverId) return { ok: false, error: "not_yours" } as const;
      const shift = this.db.prepare("SELECT status FROM shifts WHERE id = ?").get(String(c.shift_id)) as { status: string };
      if (!["CREATED", "RANKING", "DIALING"].includes(String(c.status)) || shift.status !== "open") {
        return { ok: false, error: "too_late" } as const;
      }
      this.db.prepare("UPDATE shifts SET status = 'scheduled', assignee_id = ? WHERE id = ?").run(i.caregiverId, String(c.shift_id));
      this.db.prepare("UPDATE campaigns SET status = 'CANCELLED' WHERE id = ?").run(i.campaignId);
      this.insertEvent({ sandboxId: String(c.sandbox_id), campaignId: i.campaignId, type: "campaign.cancelled", payload: {}, now: i.now });
      return { ok: true } as const;
    });
  }

  setFollowupPreference(campaignId: string, caregiverId: string, pref: "stay" | "callback"): boolean {
    const r = this.db.prepare("UPDATE campaigns SET followup_preference = ? WHERE id = ? AND callout_caregiver_id = ?").run(pref, campaignId, caregiverId);
    return Number(r.changes) === 1;
  }

  logLateArrival(i: { shiftId: string; caregiverId: string; etaMinutes: number; callId: string; now: Date }): boolean {
    const s = this.db.prepare("SELECT sandbox_id FROM shifts WHERE id = ? AND assignee_id = ?").get(i.shiftId, i.caregiverId) as Row | undefined;
    if (!s) return false;
    this.insertEvent({ sandboxId: String(s.sandbox_id), callId: i.callId, type: "shift.late_arrival", payload: { shiftId: i.shiftId, etaMinutes: i.etaMinutes }, now: i.now });
    return true;
  }

  addEvent(e: { sandboxId: string; type: string; payload?: unknown; campaignId?: string | null; callId?: string | null; now: Date }): void {
    this.insertEvent(e);
  }

  private insertEvent(e: { sandboxId: string; type: string; payload?: unknown; campaignId?: string | null; callId?: string | null; now: Date }): void {
    this.db.prepare("INSERT INTO events (sandbox_id, campaign_id, call_id, type, payload, at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(e.sandboxId, e.campaignId ?? null, e.callId ?? null, e.type, JSON.stringify(e.payload ?? {}), e.now.toISOString());
  }

  createCall(c: Omit<CallRecord, "id"> & { now: Date }): string {
    const id = `call_${randomUUID()}`;
    this.db.prepare(`INSERT INTO calls (id, sandbox_id, call_sid, role, direction, person_id, from_number, to_number, started_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, c.sandboxId, c.callSid, c.role, c.direction, c.personId, c.from, c.to, c.now.toISOString());
    return id;
  }

  getCall(id: string): CallRecord | null {
    const r = this.db.prepare("SELECT * FROM calls WHERE id = ?").get(id) as Row | undefined;
    if (!r) return null;
    return {
      id: String(r.id), sandboxId: String(r.sandbox_id), callSid: (r.call_sid as string | null) ?? null, role: r.role as Role,
      direction: r.direction as CallRecord["direction"], personId: (r.person_id as string | null) ?? null,
      from: (r.from_number as string | null) ?? null, to: (r.to_number as string | null) ?? null,
    };
  }

  endCall(id: string, reason: string, now: Date): void {
    this.db.prepare("UPDATE calls SET ended_at = ?, end_reason = ? WHERE id = ? AND ended_at IS NULL").run(now.toISOString(), reason, id);
  }

  recordTurn(callId: string, t: TurnRecord): void {
    const idx = (this.db.prepare("SELECT COUNT(*) n FROM turns WHERE call_id = ?").get(callId) as { n: number }).n;
    this.db.prepare(`INSERT INTO turns (call_id, idx, user_text, spoken, interrupted, t_prompt, t_first_delta, t_first_send, t_done, tool_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(callId, idx, t.userText, t.spoken, t.interrupted ? 1 : 0, t.tPrompt,
      t.tFirstDelta, t.tFirstSend, t.tDone, JSON.stringify(t.toolMs));
  }

  lastTurn(callId: string): (TurnRecord & { idx: number }) | null {
    const r = this.db.prepare("SELECT * FROM turns WHERE call_id = ? ORDER BY idx DESC LIMIT 1").get(callId) as Row | undefined;
    if (!r) return null;
    return {
      idx: Number(r.idx), userText: String(r.user_text), spoken: String(r.spoken), interrupted: r.interrupted === 1,
      tPrompt: Number(r.t_prompt), tFirstDelta: r.t_first_delta == null ? null : Number(r.t_first_delta),
      tFirstSend: r.t_first_send == null ? null : Number(r.t_first_send), tDone: Number(r.t_done),
      toolMs: JSON.parse(String(r.tool_ms)) as Record<string, number>,
    };
  }

  recordToolCall(r: { callId: string; name: string; input: unknown; result: unknown; ok: boolean; durationMs: number; now: Date }): void {
    this.db.prepare("INSERT INTO tool_calls (call_id, name, input, result, ok, duration_ms, at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(r.callId, r.name, JSON.stringify(r.input ?? null), JSON.stringify(r.result ?? null), r.ok ? 1 : 0, r.durationMs, r.now.toISOString());
  }

  latencyRows(): { tPrompt: number; tFirstDelta: number | null; tFirstSend: number | null }[] {
    const rows = this.db.prepare("SELECT t_prompt, t_first_delta, t_first_send FROM turns WHERE t_first_send IS NOT NULL ORDER BY id").all() as Row[];
    return rows.map((r) => ({
      tPrompt: Number(r.t_prompt),
      tFirstDelta: r.t_first_delta == null ? null : Number(r.t_first_delta),
      tFirstSend: r.t_first_send == null ? null : Number(r.t_first_send),
    }));
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run test/domain && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/domain test/domain
git commit -m "feat: domain repository for callers, shifts, call-outs and call audit"
```

---

### Task 4: Tool registry and call-out tools

**Files:**
- Create: `src/tools/registry.ts`, `src/tools/callout.ts`, `src/llm/types.ts` (only the `LlmToolDef` type is needed here; Task 5 extends the file)
- Test: `test/tools/registry.test.ts`, `test/tools/callout.test.ts`

**Interfaces:**
- Consumes: `Repo`, `Role`.
- Produces:
  - `type ToolResult = { ok: true; data: unknown; say?: string } | { ok: false; error: string; say: string; retryable: boolean }`
  - `interface ToolContext { sandboxId: string; callId: string; role: Role; personId: string | null; now(): Date; repo: Repo; requestEnd(reason: string): void }`
  - `interface ToolSpec<S extends z.ZodType> { name; description; input: S; roles: Role[]; timeoutMs?: number; run(input: z.infer<S>, ctx: ToolContext): ToolResult | Promise<ToolResult> }`
  - `defineTool(spec)`; `class ToolRegistry { constructor(specs: ToolSpec<any>[]); definitionsFor(role: Role): LlmToolDef[]; execute(name: string, rawInput: unknown, ctx: ToolContext): Promise<ToolResult> }`
  - `calloutTools(deps?: CalloutToolDeps): ToolSpec<any>[]` where `CalloutToolDeps = { startCampaign?: (campaignId: string, ctx: ToolContext) => Promise<{ calling: string[] }> }` — tool names: `report_callout`, `cancel_callout`, `set_followup_preference`, `log_late_arrival`, `leave_note`, `escalate_to_scheduler`, `end_call`.
  - `src/llm/types.ts`: `interface LlmToolDef { name: string; description: string; inputSchema: Record<string, unknown> }`.

- [ ] **Step 1: Write the failing tests**

`test/tools/registry.test.ts`:
```ts
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { seedSandbox } from "../../db/seed.js";
import { openDb, type Db } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import { defineTool, ToolRegistry, type ToolContext } from "../../src/tools/registry.js";

let db: Db;
let ctx: ToolContext;

beforeEach(() => {
  db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: new Date("2026-12-10T10:00:00Z") });
  const repo = new Repo(db);
  ctx = { sandboxId: "demo", callId: "call_x", role: "callout", personId: "cg_lan", now: () => new Date(), repo, requestEnd: () => {} };
});

const echo = defineTool({
  name: "echo", description: "Echo text.", roles: ["callout"],
  input: z.strictObject({ text: z.string().min(1) }),
  run: ({ text }) => ({ ok: true, data: { text } }),
});
const slow = defineTool({
  name: "slow", description: "Never finishes.", roles: ["callout"], timeoutMs: 20,
  input: z.strictObject({}), run: () => new Promise(() => {}),
});
const boom = defineTool({
  name: "boom", description: "Throws.", roles: ["callout"],
  input: z.strictObject({}), run: () => { throw new Error("kaput"); },
});
const candidateOnly = defineTool({
  name: "candidate_only", description: "x", roles: ["candidate"],
  input: z.strictObject({}), run: () => ({ ok: true, data: null }),
});

describe("ToolRegistry", () => {
  const registry = new ToolRegistry([echo, slow, boom, candidateOnly]);

  it("exposes JSON-schema definitions only for the role", () => {
    const defs = registry.definitionsFor("callout");
    expect(defs.map((d) => d.name)).toEqual(["echo", "slow", "boom"]);
    expect(defs[0]?.inputSchema).toMatchObject({ type: "object", properties: { text: { type: "string" } }, required: ["text"] });
    expect(defs[0]?.inputSchema).not.toHaveProperty("$schema");
  });

  it("executes valid input and audits it", async () => {
    expect(await registry.execute("echo", { text: "hi" }, ctx)).toEqual({ ok: true, data: { text: "hi" } });
    const n = (db.prepare("SELECT COUNT(*) n FROM tool_calls WHERE name='echo' AND ok=1").get() as { n: number }).n;
    expect(n).toBe(1);
  });

  it("rejects invalid input, unknown tools and wrong roles", async () => {
    expect(await registry.execute("echo", { text: "" }, ctx)).toMatchObject({ ok: false, error: "invalid_input", retryable: true });
    expect(await registry.execute("nope", {}, ctx)).toMatchObject({ ok: false, error: "unknown_tool" });
    expect(await registry.execute("candidate_only", {}, ctx)).toMatchObject({ ok: false, error: "unknown_tool" });
  });

  it("times out and converts exceptions", async () => {
    expect(await registry.execute("slow", {}, ctx)).toMatchObject({ ok: false, error: "timeout", retryable: true });
    expect(await registry.execute("boom", {}, ctx)).toMatchObject({ ok: false, error: "internal_error" });
  });
});
```
`test/tools/callout.test.ts`:
```ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { openDb, type Db } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import { calloutTools } from "../../src/tools/callout.js";
import { ToolRegistry, type ToolContext } from "../../src/tools/registry.js";

const NOW = new Date("2026-12-10T10:02:00Z");
let db: Db;
let ctx: ToolContext;
let registry: ToolRegistry;

beforeEach(() => {
  db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: NOW });
  const repo = new Repo(db);
  ctx = { sandboxId: "demo", callId: "call_x", role: "callout", personId: "cg_lan", now: () => NOW, repo, requestEnd: vi.fn() };
  registry = new ToolRegistry(calloutTools());
});

const status = (id: string) => (db.prepare("SELECT status FROM shifts WHERE id=?").get(id) as { status: string }).status;

describe("report_callout", () => {
  it("opens the caller's shift and is honest that auto-calling is off in this build", async () => {
    const r = await registry.execute("report_callout", { shift_id: "sh_lan_1", reason_category: "sick", handover_note: null }, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toMatchObject({ already_reported: false, finding_cover: false, calling: [] });
    expect(r.say).toMatch(/on-call scheduler/);
    expect(status("sh_lan_1")).toBe("open");
  });

  it("uses startCampaign when provided", async () => {
    const reg = new ToolRegistry(calloutTools({ startCampaign: async () => ({ calling: ["Minh", "Rosa"] }) }));
    const r = await reg.execute("report_callout", { shift_id: "sh_lan_1", reason_category: "sick", handover_note: null }, ctx);
    expect(r).toMatchObject({ ok: true, data: { finding_cover: true, calling: ["Minh", "Rosa"] } });
  });

  it("refuses another caregiver's shift and leaves it untouched", async () => {
    const minhCtx = { ...ctx, personId: "cg_minh" };
    const r = await registry.execute("report_callout", { shift_id: "sh_lan_1", reason_category: "sick", handover_note: null }, minhCtx);
    expect(r).toMatchObject({ ok: false, error: "not_your_shift" });
    expect(status("sh_lan_1")).toBe("scheduled");
  });

  it("refuses unknown callers", async () => {
    const r = await registry.execute("report_callout", { shift_id: "sh_lan_1", reason_category: "sick", handover_note: null }, { ...ctx, personId: null });
    expect(r).toMatchObject({ ok: false, error: "unknown_caller" });
  });
});

describe("other call-out tools", () => {
  it("cancel_callout restores the shift", async () => {
    const r = await registry.execute("report_callout", { shift_id: "sh_lan_1", reason_category: "sick", handover_note: null }, ctx);
    if (!r.ok) throw new Error("setup");
    const campaignId = (r.data as { campaign_id: string }).campaign_id;
    expect(await registry.execute("cancel_callout", { campaign_id: campaignId }, ctx)).toMatchObject({ ok: true });
    expect(status("sh_lan_1")).toBe("scheduled");
  });

  it("log_late_arrival only works on the caller's own shift", async () => {
    expect(await registry.execute("log_late_arrival", { shift_id: "sh_lan_1", eta_minutes: 30 }, ctx)).toMatchObject({ ok: true });
    expect(await registry.execute("log_late_arrival", { shift_id: "sh_lan_1", eta_minutes: 30 }, { ...ctx, personId: "cg_minh" }))
      .toMatchObject({ ok: false, error: "not_your_shift" });
  });

  it("escalate_to_scheduler records an event and does not pretend to dial", async () => {
    const r = await registry.execute("escalate_to_scheduler", { reason: "safety", summary: "Client fell" }, ctx);
    expect(r).toMatchObject({ ok: true, data: { dialing_scheduler: false } });
    const n = (db.prepare("SELECT COUNT(*) n FROM events WHERE type='escalation.requested'").get() as { n: number }).n;
    expect(n).toBe(1);
  });

  it("end_call asks the session to end", async () => {
    await registry.execute("end_call", { outcome: "reported" }, ctx);
    expect(ctx.requestEnd).toHaveBeenCalledWith("reported");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run test/tools`
Expected: FAIL — modules not found.

- [ ] **Step 3: Implement**

`src/llm/types.ts` (initial content; Task 5 appends):
```ts
export interface LlmToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}
```
`src/tools/registry.ts`:
```ts
import { z } from "zod";
import type { Repo } from "../domain/repo.js";
import type { Role } from "../domain/types.js";
import type { LlmToolDef } from "../llm/types.js";

export type ToolResult =
  | { ok: true; data: unknown; say?: string }
  | { ok: false; error: string; say: string; retryable: boolean };

export interface ToolContext {
  sandboxId: string;
  callId: string;
  role: Role;
  personId: string | null;
  now(): Date;
  repo: Repo;
  requestEnd(reason: string): void;
}

export interface ToolSpec<S extends z.ZodType = z.ZodType> {
  name: string;
  description: string;
  input: S;
  roles: Role[];
  timeoutMs?: number;
  run(input: z.infer<S>, ctx: ToolContext): ToolResult | Promise<ToolResult>;
}

export function defineTool<S extends z.ZodType>(spec: ToolSpec<S>): ToolSpec<S> {
  return spec;
}

const DEFAULT_TIMEOUT_MS = 3000;

export class ToolRegistry {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(private readonly specs: ToolSpec<any>[]) {}

  definitionsFor(role: Role): LlmToolDef[] {
    return this.specs
      .filter((s) => s.roles.includes(role))
      .map((s) => {
        const schema = z.toJSONSchema(s.input) as Record<string, unknown>;
        delete schema.$schema;
        return { name: s.name, description: s.description, inputSchema: schema };
      });
  }

  async execute(name: string, rawInput: unknown, ctx: ToolContext): Promise<ToolResult> {
    const started = Date.now();
    const result = await this.run(name, rawInput, ctx);
    ctx.repo.recordToolCall({
      callId: ctx.callId, name, input: rawInput, result, ok: result.ok, durationMs: Date.now() - started, now: ctx.now(),
    });
    return result;
  }

  private async run(name: string, rawInput: unknown, ctx: ToolContext): Promise<ToolResult> {
    const spec = this.specs.find((s) => s.name === name && s.roles.includes(ctx.role));
    if (!spec) return { ok: false, error: "unknown_tool", say: "", retryable: false };
    const parsed = spec.input.safeParse(rawInput);
    if (!parsed.success) {
      return { ok: false, error: "invalid_input", say: `Invalid input: ${z.prettifyError(parsed.error)}`, retryable: true };
    }
    let timer: NodeJS.Timeout | undefined;
    try {
      const timeout = new Promise<ToolResult>((resolve) => {
        timer = setTimeout(
          () => resolve({ ok: false, error: "timeout", say: "That took too long on my end.", retryable: true }),
          spec.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        );
      });
      return await Promise.race([Promise.resolve(spec.run(parsed.data, ctx)), timeout]);
    } catch {
      return { ok: false, error: "internal_error", say: "Something went wrong on my end.", retryable: false };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
```
`src/tools/callout.ts`:
```ts
import { z } from "zod";
import { defineTool, type ToolContext, type ToolResult, type ToolSpec } from "./registry.js";

export interface CalloutToolDeps {
  startCampaign?: (campaignId: string, ctx: ToolContext) => Promise<{ calling: string[] }>;
}

const UNKNOWN_CALLER: ToolResult = {
  ok: false, error: "unknown_caller", retryable: false,
  say: "I can't match this phone number to a caregiver, so I can't change shifts. I can leave a note for the office.",
};

const CALLOUT_ERRORS: Record<string, string> = {
  shift_not_found: "I couldn't find that shift.",
  not_your_shift: "That shift isn't assigned to you, so I can't report it.",
  shift_in_past: "That shift has already ended.",
  shift_not_scheduled: "That shift is already being handled by the office.",
};

const joinNames = (names: string[]) =>
  names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function calloutTools(deps: CalloutToolDeps = {}): ToolSpec<any>[] {
  const reportCallout = defineTool({
    name: "report_callout",
    description:
      "Report that the caller cannot work one of their shifts and start finding a replacement. " +
      "Only call this AFTER the caller clearly said yes to a confirmation question naming the exact shift. " +
      "shift_id must be one of the caller's shifts from the call context.",
    roles: ["callout"],
    timeoutMs: 5000,
    input: z.strictObject({
      shift_id: z.string().min(1),
      reason_category: z.enum(["sick", "family", "transport", "other"]),
      handover_note: z.string().max(200).nullable().describe("Anything the replacement should know, or null"),
    }),
    async run(input, ctx) {
      if (!ctx.personId) return UNKNOWN_CALLER;
      const r = ctx.repo.createCallout({
        sandboxId: ctx.sandboxId, shiftId: input.shift_id, caregiverId: ctx.personId,
        reason: input.reason_category, note: input.handover_note, now: ctx.now(),
      });
      if (!r.ok) return { ok: false, error: r.error, say: CALLOUT_ERRORS[r.error] ?? "I couldn't do that.", retryable: false };
      if (deps.startCampaign && !r.alreadyExisted) {
        const { calling } = await deps.startCampaign(r.campaign.id, ctx);
        return {
          ok: true,
          data: { campaign_id: r.campaign.id, already_reported: false, finding_cover: true, calling },
          say: calling.length ? `I'm calling ${joinNames(calling)} now.` : "I'm looking for cover now.",
        };
      }
      return {
        ok: true,
        data: { campaign_id: r.campaign.id, already_reported: r.alreadyExisted, finding_cover: Boolean(deps.startCampaign), calling: [] },
        say: deps.startCampaign
          ? "That call-out was already logged and I'm working on it."
          : "Your call-out is logged. Automatic calling isn't switched on in this build, so the on-call scheduler will arrange cover.",
      };
    },
  });

  const cancelCallout = defineTool({
    name: "cancel_callout",
    description: "Undo the caller's call-out when they can work the shift after all. Confirm with a yes/no question first.",
    roles: ["callout"],
    input: z.strictObject({ campaign_id: z.string().min(1) }),
    run(input, ctx) {
      if (!ctx.personId) return UNKNOWN_CALLER;
      const r = ctx.repo.cancelCallout({ campaignId: input.campaign_id, caregiverId: ctx.personId, now: ctx.now() });
      if (r.ok) return { ok: true, data: { cancelled: true }, say: "Done, the shift is back with you." };
      const say = r.error === "too_late" ? "Someone has already taken that shift, so you're off it." : "I couldn't find that call-out.";
      return { ok: false, error: r.error, say, retryable: false };
    },
  });

  const setFollowup = defineTool({
    name: "set_followup_preference",
    description: "Record whether the caller wants to stay on the line while cover is found, or get a call back.",
    roles: ["callout"],
    input: z.strictObject({ campaign_id: z.string().min(1), preference: z.enum(["stay", "callback"]) }),
    run(input, ctx) {
      if (!ctx.personId) return UNKNOWN_CALLER;
      const ok = ctx.repo.setFollowupPreference(input.campaign_id, ctx.personId, input.preference);
      return ok
        ? { ok: true, data: { preference: input.preference } }
        : { ok: false, error: "not_found", say: "I couldn't find that call-out.", retryable: false };
    },
  });

  const logLate = defineTool({
    name: "log_late_arrival",
    description: "Record that the caller will be late (not a call-out). eta_minutes is how late they expect to be.",
    roles: ["callout"],
    input: z.strictObject({ shift_id: z.string().min(1), eta_minutes: z.number().int().min(1).max(180) }),
    run(input, ctx) {
      if (!ctx.personId) return UNKNOWN_CALLER;
      const ok = ctx.repo.logLateArrival({ shiftId: input.shift_id, caregiverId: ctx.personId, etaMinutes: input.eta_minutes, callId: ctx.callId, now: ctx.now() });
      return ok
        ? { ok: true, data: { logged: true }, say: "Noted. The office will let the client know." }
        : { ok: false, error: "not_your_shift", say: CALLOUT_ERRORS.not_your_shift ?? "", retryable: false };
    },
  });

  const leaveNote = defineTool({
    name: "leave_note",
    description: "Leave a short note for the office (pay, HR, anything you cannot handle).",
    roles: ["callout", "candidate", "scheduler"],
    input: z.strictObject({ text: z.string().min(1).max(300) }),
    run(input, ctx) {
      ctx.repo.addEvent({ sandboxId: ctx.sandboxId, callId: ctx.callId, type: "note.left", payload: { text: input.text, by: ctx.personId }, now: ctx.now() });
      return { ok: true, data: { noted: true }, say: "I've left that note for the office." };
    },
  });

  const escalate = defineTool({
    name: "escalate_to_scheduler",
    description: "Flag this call to the on-call human scheduler. Use reason 'safety' for any possible emergency.",
    roles: ["callout", "candidate"],
    input: z.strictObject({ reason: z.enum(["safety", "request", "failure"]), summary: z.string().min(1).max(300) }),
    run(input, ctx) {
      ctx.repo.addEvent({ sandboxId: ctx.sandboxId, callId: ctx.callId, type: "escalation.requested", payload: { ...input, by: ctx.personId }, now: ctx.now() });
      return {
        ok: true,
        data: { flagged: true, dialing_scheduler: false },
        say: "I've flagged this for the on-call scheduler.",
      };
    },
  });

  const endCall = defineTool({
    name: "end_call",
    description: "End the phone call after your final goodbye sentence. outcome is a short summary for the log.",
    roles: ["callout", "candidate", "scheduler"],
    input: z.strictObject({ outcome: z.string().min(1).max(200) }),
    run(input, ctx) {
      ctx.requestEnd(input.outcome);
      return { ok: true, data: { ending: true } };
    },
  });

  return [reportCallout, cancelCallout, setFollowup, logLate, leaveNote, escalate, endCall];
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run test/tools && npm run typecheck`
Expected: PASS. If `z.toJSONSchema` output for `z.strictObject` lacks `required`, check zod is v4 (`npm ls zod`).

- [ ] **Step 5: Commit**

```bash
git add src/tools src/llm/types.ts test/tools
git commit -m "feat: validated tool registry and call-out tools"
```

---

### Task 5: Provider-agnostic LLM adapter (Anthropic + fake)

**Files:**
- Modify: `src/llm/types.ts` (append)
- Create: `src/llm/anthropic.ts`, `src/llm/fake.ts`
- Test: `test/llm/anthropic-mapping.test.ts`, `test/llm/fake.test.ts`

**Interfaces:**
- Consumes: `LlmToolDef`.
- Produces:
  - `type ConversationItem = { kind: "user"; text: string } | AssistantItem | { kind: "tool_results"; results: ToolResultItem[] } | { kind: "operator"; text: string }`
  - `interface AssistantItem { kind: "assistant"; spoken: string; native?: unknown[]; toolCalls: LlmToolCall[] }`
  - `interface LlmToolCall { id: string; name: string; input: unknown }`, `interface ToolResultItem { toolCallId: string; content: string; isError: boolean }`
  - `type LlmEvent = { type: "text"; delta: string } | { type: "done"; assistant: AssistantItem; stopReason: string }`
  - `interface LlmTurnRequest { system: string; tools: LlmToolDef[]; items: ConversationItem[]; signal: AbortSignal }`
  - `interface LlmAdapter { streamTurn(req: LlmTurnRequest): AsyncIterable<LlmEvent> }`
  - `toAnthropicMessages(items: ConversationItem[]): AnthropicWireMessage[]` with `AnthropicWireMessage = { role: "user" | "assistant" | "system"; content: string | unknown[] }`
  - `class AnthropicAdapter implements LlmAdapter { constructor(client: Anthropic, opts: { model: string; effort: "low" | "medium" | "high"; maxTokens: number; fallbacks: boolean }) }`
  - `class FakeLlm implements LlmAdapter { constructor(steps: FakeStep[]); requests: ConversationItem[][] }` with `FakeStep = { text?: string[]; toolCalls?: LlmToolCall[]; stopReason?: string; delayMs?: number; throws?: Error }`

- [ ] **Step 1: Write the failing tests**

`test/llm/anthropic-mapping.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { toAnthropicMessages } from "../../src/llm/anthropic.js";

describe("toAnthropicMessages", () => {
  it("maps context, greeting and a caller utterance", () => {
    const out = toAnthropicMessages([
      { kind: "user", text: "[context]" },
      { kind: "assistant", spoken: "Hi Lan", toolCalls: [] },
      { kind: "user", text: "I'm sick" },
    ]);
    expect(out).toEqual([
      { role: "user", content: [{ type: "text", text: "[context]" }] },
      { role: "assistant", content: [{ type: "text", text: "Hi Lan" }] },
      { role: "user", content: [{ type: "text", text: "I'm sick" }] },
    ]);
  });

  it("passes native assistant content through unchanged and maps tool results", () => {
    const native = [{ type: "text", text: "One sec." }, { type: "tool_use", id: "tu_1", name: "report_callout", input: {} }];
    const out = toAnthropicMessages([
      { kind: "user", text: "yes" },
      { kind: "assistant", spoken: "One sec.", native, toolCalls: [{ id: "tu_1", name: "report_callout", input: {} }] },
      { kind: "tool_results", results: [{ toolCallId: "tu_1", content: "{\"ok\":true}", isError: false }] },
    ]);
    expect(out[1]).toEqual({ role: "assistant", content: native });
    expect(out[2]).toEqual({ role: "user", content: [{ type: "tool_result", tool_use_id: "tu_1", content: "{\"ok\":true}", is_error: false }] });
  });

  it("merges a caller utterance into the pending tool-result message", () => {
    const out = toAnthropicMessages([
      { kind: "tool_results", results: [{ toolCallId: "tu_1", content: "ok", isError: false }] },
      { kind: "user", text: "wait, actually" },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]?.content).toEqual([
      { type: "tool_result", tool_use_id: "tu_1", content: "ok", is_error: false },
      { type: "text", text: "wait, actually" },
    ]);
  });

  it("emits a system message only where the API allows it", () => {
    const last = toAnthropicMessages([{ kind: "user", text: "hi" }, { kind: "operator", text: "note" }]);
    expect(last[1]).toEqual({ role: "system", content: "note" });

    const notLast = toAnthropicMessages([{ kind: "user", text: "hi" }, { kind: "operator", text: "note" }, { kind: "user", text: "again" }]);
    expect(notLast).toEqual([
      { role: "user", content: [{ type: "text", text: "hi" }, { type: "text", text: "[Operator note] note" }, { type: "text", text: "again" }] },
    ]);
  });

  it("skips empty assistant items", () => {
    const out = toAnthropicMessages([{ kind: "user", text: "hi" }, { kind: "assistant", spoken: "  ", toolCalls: [] }]);
    expect(out).toHaveLength(1);
  });
});
```
`test/llm/fake.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { FakeLlm } from "../../src/llm/fake.js";

const req = (signal = new AbortController().signal) => ({ system: "s", tools: [], items: [{ kind: "user" as const, text: "hi" }], signal });

describe("FakeLlm", () => {
  it("streams scripted text then done", async () => {
    const llm = new FakeLlm([{ text: ["Hel", "lo"] }]);
    const events = [];
    for await (const e of llm.streamTurn(req())) events.push(e);
    expect(events.slice(0, 2)).toEqual([{ type: "text", delta: "Hel" }, { type: "text", delta: "lo" }]);
    expect(events[2]).toMatchObject({ type: "done", stopReason: "end_turn", assistant: { spoken: "Hello", toolCalls: [] } });
    expect(llm.requests).toHaveLength(1);
  });

  it("stops with an AbortError when aborted", async () => {
    const ac = new AbortController();
    const llm = new FakeLlm([{ text: ["a", "b", "c"], delayMs: 20 }]);
    const it = llm.streamTurn(req(ac.signal))[Symbol.asyncIterator]();
    await it.next();
    ac.abort();
    await expect(it.next()).rejects.toThrow(/abort/i);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run test/llm`
Expected: FAIL — modules not found.

- [ ] **Step 3: Implement**

Append to `src/llm/types.ts`:
```ts
export interface LlmToolCall {
  id: string;
  name: string;
  input: unknown;
}

export interface AssistantItem {
  kind: "assistant";
  spoken: string;
  /** Provider-native content blocks, passed back unchanged (thinking blocks included). */
  native?: unknown[];
  toolCalls: LlmToolCall[];
}

export interface ToolResultItem {
  toolCallId: string;
  content: string;
  isError: boolean;
}

export type ConversationItem =
  | { kind: "user"; text: string }
  | AssistantItem
  | { kind: "tool_results"; results: ToolResultItem[] }
  | { kind: "operator"; text: string };

export type LlmEvent =
  | { type: "text"; delta: string }
  | { type: "done"; assistant: AssistantItem; stopReason: string };

export interface LlmTurnRequest {
  system: string;
  tools: LlmToolDef[];
  items: ConversationItem[];
  signal: AbortSignal;
}

export interface LlmAdapter {
  streamTurn(req: LlmTurnRequest): AsyncIterable<LlmEvent>;
}
```
`src/llm/anthropic.ts`:
```ts
import Anthropic from "@anthropic-ai/sdk";
import type { AssistantItem, ConversationItem, LlmAdapter, LlmEvent, LlmToolCall, LlmTurnRequest } from "./types.js";

export interface AnthropicWireMessage {
  role: "user" | "assistant" | "system";
  content: string | unknown[];
}

/**
 * Maps provider-neutral items to Anthropic messages.
 * Rules: consecutive user-side content merges into one user message (tool_result blocks first);
 * an operator item becomes a mid-conversation system message only when it follows a user message
 * and is last or followed by an assistant item — otherwise it is inlined as "[Operator note]" text.
 */
export function toAnthropicMessages(items: ConversationItem[]): AnthropicWireMessage[] {
  const out: AnthropicWireMessage[] = [];
  const pushUserBlocks = (blocks: unknown[]) => {
    const last = out[out.length - 1];
    if (last && last.role === "user" && Array.isArray(last.content)) last.content.push(...blocks);
    else out.push({ role: "user", content: [...blocks] });
  };

  items.forEach((item, i) => {
    switch (item.kind) {
      case "user":
        pushUserBlocks([{ type: "text", text: item.text }]);
        break;
      case "tool_results":
        pushUserBlocks(item.results.map((r) => ({ type: "tool_result", tool_use_id: r.toolCallId, content: r.content, is_error: r.isError })));
        break;
      case "assistant": {
        if (item.native && item.native.length > 0) {
          out.push({ role: "assistant", content: item.native });
        } else if (item.spoken.trim()) {
          const last = out[out.length - 1];
          if (last && last.role === "assistant" && Array.isArray(last.content)) last.content.push({ type: "text", text: item.spoken });
          else out.push({ role: "assistant", content: [{ type: "text", text: item.spoken }] });
        }
        break;
      }
      case "operator": {
        const prev = out[out.length - 1];
        const next = items[i + 1];
        const legal = prev?.role === "user" && (next === undefined || next.kind === "assistant");
        if (legal) out.push({ role: "system", content: item.text });
        else pushUserBlocks([{ type: "text", text: `[Operator note] ${item.text}` }]);
        break;
      }
    }
  });
  return out;
}

export class AnthropicAdapter implements LlmAdapter {
  constructor(
    private readonly client: Anthropic,
    private readonly opts: { model: string; effort: "low" | "medium" | "high"; maxTokens: number; fallbacks: boolean },
  ) {}

  async *streamTurn(req: LlmTurnRequest): AsyncIterable<LlmEvent> {
    const params = {
      model: this.opts.model,
      max_tokens: this.opts.maxTokens,
      system: [{ type: "text" as const, text: req.system, cache_control: { type: "ephemeral" as const } }],
      tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema })),
      messages: toAnthropicMessages(req.items),
      output_config: { effort: this.opts.effort },
      ...(this.opts.fallbacks ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {}),
    };
    // Server-side refusal fallbacks are opt-in (LLM_FALLBACKS, default off): the scalar "default" form is
    // documented for the Fable family; enable only after a test call on the chosen model returns no 400.
    // If the SDK's types reject a field, fix the type at this boundary only (compile-fix), not the shape.
    const stream = this.client.beta.messages.stream(params as Parameters<typeof this.client.beta.messages.stream>[0], {
      signal: req.signal,
    });
    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        yield { type: "text", delta: event.delta.text };
      }
    }
    const message = await stream.finalMessage();
    const toolCalls: LlmToolCall[] = [];
    let spoken = "";
    for (const block of message.content) {
      if (block.type === "text") spoken += block.text;
      if (block.type === "tool_use") toolCalls.push({ id: block.id, name: block.name, input: block.input });
    }
    const assistant: AssistantItem = { kind: "assistant", spoken, native: message.content as unknown[], toolCalls };
    yield { type: "done", assistant, stopReason: String(message.stop_reason ?? "end_turn") };
  }
}
```
`src/llm/fake.ts`:
```ts
import type { AssistantItem, ConversationItem, LlmAdapter, LlmEvent, LlmToolCall, LlmTurnRequest } from "./types.js";

export interface FakeStep {
  text?: string[];
  toolCalls?: LlmToolCall[];
  stopReason?: string;
  delayMs?: number;
  throws?: Error;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class FakeLlm implements LlmAdapter {
  readonly requests: ConversationItem[][] = [];
  private i = 0;

  constructor(private readonly steps: FakeStep[]) {}

  async *streamTurn(req: LlmTurnRequest): AsyncIterable<LlmEvent> {
    this.requests.push(structuredClone(req.items));
    const step = this.steps[this.i++] ?? { text: ["(no more scripted steps)"] };
    if (step.throws) throw step.throws;
    let spoken = "";
    for (const delta of step.text ?? []) {
      if (step.delayMs) await sleep(step.delayMs);
      if (req.signal.aborted) throw new DOMException("The operation was aborted", "AbortError");
      spoken += delta;
      yield { type: "text", delta };
    }
    if (req.signal.aborted) throw new DOMException("The operation was aborted", "AbortError");
    const assistant: AssistantItem = { kind: "assistant", spoken, toolCalls: step.toolCalls ?? [] };
    yield { type: "done", assistant, stopReason: step.stopReason ?? (step.toolCalls?.length ? "tool_use" : "end_turn") };
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run test/llm && npm run typecheck`
Expected: PASS. If `typecheck` rejects the beta `stream` params type, keep the request shape and adjust only the cast in `anthropic.ts` (e.g. `as unknown as Parameters<…>[0]`).

- [ ] **Step 5: Commit**

```bash
git add src/llm test/llm
git commit -m "feat: provider-agnostic LLM adapter with Anthropic streaming and fake"
```

---

### Task 6: Conversation engine (turn loop, tools, barge-in)

**Files:**
- Create: `src/conversation/engine.ts`
- Test: `test/conversation/engine.test.ts`

**Interfaces:**
- Consumes: `LlmAdapter`, `ConversationItem`, `ToolRegistry`, `ToolContext`, `TurnRecord`.
- Produces:
  - `interface Speaker { say(token: string, last: boolean): void }`
  - `interface EngineOptions { llm: LlmAdapter; system: string; tools: ToolRegistry; toolContext: ToolContext; speaker: Speaker; maxToolRounds?: number; terminalTools?: string[]; refusalLine?: string; errorLine?: string; onTurn?: (t: TurnRecord) => void; onError?: (err: unknown) => void }`
  - `class ConversationEngine { readonly items: ConversationItem[]; constructor(o: EngineOptions); seed(items: ConversationItem[]): void; handleUtterance(text: string): Promise<void>; interrupt(heard: string): void; dispose(): void; get busy(): boolean }`

- [ ] **Step 1: Write the failing tests**

`test/conversation/engine.test.ts`:
```ts
import { beforeEach, describe, expect, it } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { ConversationEngine, type Speaker } from "../../src/conversation/engine.js";
import { openDb } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import type { TurnRecord } from "../../src/domain/types.js";
import { FakeLlm, type FakeStep } from "../../src/llm/fake.js";
import { calloutTools } from "../../src/tools/callout.js";
import { ToolRegistry, type ToolContext } from "../../src/tools/registry.js";

const NOW = new Date("2026-12-10T10:02:00Z");
let ctx: ToolContext;
let sent: { token: string; last: boolean }[];
let turns: TurnRecord[];
const speaker: Speaker = { say: (token, last) => sent.push({ token, last }) };

beforeEach(() => {
  const db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: NOW });
  ctx = { sandboxId: "demo", callId: "call_x", role: "callout", personId: "cg_lan", now: () => NOW, repo: new Repo(db), requestEnd: () => {} };
  sent = [];
  turns = [];
});

function engineWith(steps: FakeStep[]) {
  const llm = new FakeLlm(steps);
  const engine = new ConversationEngine({
    llm, system: "sys", tools: new ToolRegistry(calloutTools()), toolContext: ctx, speaker,
    onTurn: (t) => turns.push(t),
  });
  engine.seed([{ kind: "user", text: "[context]" }, { kind: "assistant", spoken: "Hi Lan", toolCalls: [] }]);
  return { engine, llm };
}

describe("ConversationEngine", () => {
  it("streams tokens and closes the utterance with last=true", async () => {
    const { engine } = engineWith([{ text: ["Sorry ", "to hear."] }]);
    await engine.handleUtterance("I'm sick");
    expect(sent).toEqual([{ token: "Sorry ", last: false }, { token: "to hear.", last: false }, { token: "", last: true }]);
    expect(engine.items.at(-1)).toMatchObject({ kind: "assistant", spoken: "Sorry to hear." });
    expect(turns[0]).toMatchObject({ userText: "I'm sick", spoken: "Sorry to hear.", interrupted: false });
    expect(turns[0]?.tFirstSend).not.toBeNull();
  });

  it("runs tools, feeds results back, and speaks the follow-up", async () => {
    const { engine, llm } = engineWith([
      { text: ["One sec."], toolCalls: [{ id: "tu_1", name: "report_callout", input: { shift_id: "sh_lan_1", reason_category: "sick", handover_note: null } }] },
      { text: ["Logged."] },
    ]);
    await engine.handleUtterance("yes");
    expect(llm.requests[1]?.at(-1)).toMatchObject({ kind: "tool_results", results: [{ toolCallId: "tu_1", isError: false }] });
    expect(sent.map((s) => s.token).join("")).toBe("One sec.Logged.");
    expect(sent.filter((s) => s.last)).toHaveLength(2);
    expect(turns[0]?.toolMs).toHaveProperty("report_callout");
  });

  it("stops on barge-in, keeps what was said, and tells the model what was heard", async () => {
    const { engine, llm } = engineWith([{ text: ["Okay ", "so your ", "shift ", "is ", "at seven"], delayMs: 15 }, { text: ["Got it."] }]);
    const p = engine.handleUtterance("I'm sick");
    await new Promise((r) => setTimeout(r, 25));
    engine.interrupt("Okay");
    await p;
    expect(turns[0]?.interrupted).toBe(true);
    await engine.handleUtterance("the afternoon one");
    const req = llm.requests[1]!;
    expect(req.at(-2)).toEqual({ kind: "user", text: "the afternoon one" });
    expect(req.at(-1)).toMatchObject({ kind: "operator", text: expect.stringContaining('"Okay"') });
  });

  it("handles an interrupt when no turn is running (talking over the greeting)", async () => {
    const { engine, llm } = engineWith([{ text: ["Sure."] }]);
    expect(() => engine.interrupt("Hi La")).not.toThrow();
    await engine.handleUtterance("I can't make my shift");
    expect(llm.requests[0]?.at(-1)).toMatchObject({ kind: "operator", text: expect.stringContaining("Hi La") });
  });

  it("speaks the error line when the LLM fails", async () => {
    const { engine } = engineWith([{ throws: new Error("503") }]);
    await engine.handleUtterance("hello");
    expect(sent.at(-1)?.last).toBe(true);
    expect(sent.map((s) => s.token).join("")).toMatch(/trouble/i);
  });

  it("speaks the refusal line on a refusal stop", async () => {
    const { engine } = engineWith([{ text: [], stopReason: "refusal" }]);
    await engine.handleUtterance("something odd");
    expect(sent.map((s) => s.token).join("")).toMatch(/office/i);
  });

  it("does not call the LLM again after end_call", async () => {
    const { engine, llm } = engineWith([
      { text: ["Bye Lan."], toolCalls: [{ id: "t1", name: "end_call", input: { outcome: "done" } }] },
      { text: ["SHOULD NOT RUN"] },
    ]);
    await engine.handleUtterance("thanks");
    expect(llm.requests).toHaveLength(1);
    expect(sent.map((s) => s.token).join("")).toBe("Bye Lan.");
  });

  it("serialises overlapping utterances", async () => {
    const { engine, llm } = engineWith([{ text: ["A"], delayMs: 10 }, { text: ["B"] }]);
    await Promise.all([engine.handleUtterance("one"), engine.handleUtterance("two")]);
    expect(llm.requests).toHaveLength(2);
    expect(sent.map((s) => s.token).join("")).toBe("AB");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/conversation/engine.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

`src/conversation/engine.ts`:
```ts
import type { TurnRecord } from "../domain/types.js";
import type { AssistantItem, ConversationItem, LlmAdapter } from "../llm/types.js";
import type { ToolContext, ToolRegistry } from "../tools/registry.js";

export interface Speaker {
  say(token: string, last: boolean): void;
}

export interface EngineOptions {
  llm: LlmAdapter;
  system: string;
  tools: ToolRegistry;
  toolContext: ToolContext;
  speaker: Speaker;
  maxToolRounds?: number;
  /** Tools after which the turn ends without another LLM round (default ["end_call"]). */
  terminalTools?: string[];
  refusalLine?: string;
  errorLine?: string;
  onTurn?: (t: TurnRecord) => void;
  onError?: (err: unknown) => void;
}

const DEFAULT_ERROR = "Sorry, I'm having trouble on my end. I'll leave a note for the office so nothing gets missed.";
const DEFAULT_REFUSAL = "That's one for the office, so I'll leave them a note.";

export class ConversationEngine {
  readonly items: ConversationItem[] = [];
  private chain: Promise<void> = Promise.resolve();
  private controller: AbortController | null = null;
  private pendingInterrupt: string | null = null;
  private disposed = false;
  private running = false;

  constructor(private readonly o: EngineOptions) {}

  get busy(): boolean {
    return this.running;
  }

  seed(items: ConversationItem[]): void {
    this.items.push(...items);
  }

  handleUtterance(text: string): Promise<void> {
    this.chain = this.chain.then(() => this.runTurn(text)).catch((err) => this.o.onError?.(err));
    return this.chain;
  }

  interrupt(heard: string): void {
    this.pendingInterrupt = heard;
    this.controller?.abort();
  }

  dispose(): void {
    this.disposed = true;
    this.controller?.abort();
  }

  private async runTurn(text: string): Promise<void> {
    if (this.disposed) return;
    this.running = true;
    this.items.push({ kind: "user", text });
    if (this.pendingInterrupt !== null) {
      const heard = this.pendingInterrupt.trim();
      this.items.push({
        kind: "operator",
        text: heard
          ? `The caller interrupted you. They only heard: "${heard}". Respond to what they just said.`
          : "The caller interrupted you before hearing your last reply. Respond to what they just said.",
      });
      this.pendingInterrupt = null;
    }

    const controller = new AbortController();
    this.controller = controller;
    const rec: TurnRecord = {
      userText: text, spoken: "", interrupted: false, tPrompt: Date.now(),
      tFirstDelta: null, tFirstSend: null, tDone: 0, toolMs: {},
    };
    const { llm, speaker, tools, toolContext } = this.o;
    const maxRounds = this.o.maxToolRounds ?? 4;

    try {
      for (let round = 0; round < maxRounds; round++) {
        let spokenThisRound = "";
        let done: { assistant: AssistantItem; stopReason: string } | null = null;
        try {
          for await (const ev of llm.streamTurn({ system: this.o.system, tools: tools.definitionsFor(toolContext.role), items: this.items, signal: controller.signal })) {
            if (ev.type === "text") {
              if (rec.tFirstDelta === null) rec.tFirstDelta = Date.now();
              if (!ev.delta) continue;
              speaker.say(ev.delta, false);
              if (rec.tFirstSend === null) rec.tFirstSend = Date.now();
              spokenThisRound += ev.delta;
            } else {
              done = ev;
            }
          }
        } catch (err) {
          if (controller.signal.aborted) {
            if (spokenThisRound.trim()) this.items.push({ kind: "assistant", spoken: spokenThisRound, toolCalls: [] });
            rec.spoken += spokenThisRound;
            rec.interrupted = true;
            return;
          }
          throw err;
        }
        if (!done) throw new Error("LLM stream ended without a final message");
        if (spokenThisRound) speaker.say("", true);
        rec.spoken += spokenThisRound;
        this.items.push(done.assistant);

        if (done.stopReason === "refusal") {
          speaker.say(this.o.refusalLine ?? DEFAULT_REFUSAL, true);
          return;
        }
        if (done.assistant.toolCalls.length === 0) return;

        const results = await Promise.all(
          done.assistant.toolCalls.map(async (call) => {
            const t0 = Date.now();
            const r = await tools.execute(call.name, call.input, toolContext);
            rec.toolMs[call.name] = (rec.toolMs[call.name] ?? 0) + (Date.now() - t0);
            return { toolCallId: call.id, content: JSON.stringify(r), isError: !r.ok };
          }),
        );
        this.items.push({ kind: "tool_results", results });
        const terminal = this.o.terminalTools ?? ["end_call"];
        if (done.assistant.toolCalls.every((c) => terminal.includes(c.name))) return;
        if (controller.signal.aborted) {
          rec.interrupted = true;
          return;
        }
      }
      speaker.say(this.o.errorLine ?? DEFAULT_ERROR, true);
    } catch (err) {
      this.o.onError?.(err);
      speaker.say(this.o.errorLine ?? DEFAULT_ERROR, true);
    } finally {
      this.controller = null;
      this.running = false;
      rec.tDone = Date.now();
      this.o.onTurn?.(rec);
    }
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run test/conversation && npm run typecheck`
Expected: PASS (8 tests).

- [ ] **Step 5: Commit**

```bash
git add src/conversation/engine.ts test/conversation/engine.test.ts
git commit -m "feat: conversation engine with streaming, tool loop and barge-in"
```

---

### Task 7: Call-out prompt, call context, spoken time

**Files:**
- Create: `src/domain/time.ts`, `src/conversation/context.ts`, `src/llm/prompts/callout.ts`
- Test: `test/domain/time.test.ts`, `test/conversation/context.test.ts`

**Interfaces:**
- Consumes: `Person`, `ShiftView`.
- Produces:
  - `formatShiftSpoken(start: Date, end: Date, now: Date, tz: string): string` → e.g. `"today 8 AM to 12 PM"`, `"tomorrow 2 PM to 6 PM"`, `"Friday 7 AM to 11 AM"`
  - `formatClock(now: Date, tz: string): string` → e.g. `"Thursday 5:02 AM"`
  - `buildCalloutContext(i: { agencyName: string; now: Date; tz: string; caller: Person | null; shifts: ShiftView[] }): string`
  - `calloutGreeting(agencyName: string, caller: Person | null): string`
  - `calloutSystemPrompt(agencyName: string): string`

- [ ] **Step 1: Write the failing tests**

`test/domain/time.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { formatClock, formatShiftSpoken } from "../../src/domain/time.js";

const TZ = "America/New_York";
const NOW = new Date("2026-12-10T10:02:00Z"); // Thursday 5:02 AM EST

describe("spoken time", () => {
  it("labels today, tomorrow and weekdays", () => {
    expect(formatShiftSpoken(new Date("2026-12-10T13:00:00Z"), new Date("2026-12-10T17:00:00Z"), NOW, TZ)).toBe("today 8 AM to 12 PM");
    expect(formatShiftSpoken(new Date("2026-12-11T19:00:00Z"), new Date("2026-12-11T23:00:00Z"), NOW, TZ)).toBe("tomorrow 2 PM to 6 PM");
    expect(formatShiftSpoken(new Date("2026-12-12T12:00:00Z"), new Date("2026-12-12T16:30:00Z"), NOW, TZ)).toBe("Saturday 7 AM to 11:30 AM");
  });

  it("formats the local clock", () => {
    expect(formatClock(NOW, TZ)).toBe("Thursday 5:02 AM");
  });
});
```
`test/conversation/context.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { buildCalloutContext, calloutGreeting } from "../../src/conversation/context.js";
import type { Person, ShiftView } from "../../src/domain/types.js";
import { calloutSystemPrompt } from "../../src/llm/prompts/callout.js";

const NOW = new Date("2026-12-10T10:02:00Z");
const lan: Person = { id: "cg_lan", sandboxId: "demo", kind: "caregiver", firstName: "Lan", phone: "+84900000001", preferredLanguage: "en-US" };
const shift: ShiftView = {
  id: "sh_lan_1", clientId: "cl_alvarez", clientName: "Mrs. Alvarez", street: "Pine Street",
  startAt: new Date("2026-12-10T13:00:00Z"), endAt: new Date("2026-12-10T17:00:00Z"),
  status: "scheduled", assigneeId: "cg_lan", activeCampaignId: null,
};

describe("call-out context", () => {
  it("lists the caller's shifts with ids, spoken times and clients, without phone numbers", () => {
    const ctx = buildCalloutContext({ agencyName: "Northfield Home Care", now: NOW, tz: "America/New_York", caller: lan, shifts: [shift] });
    expect(ctx).toContain("Caller: Lan");
    expect(ctx).toContain("shift_id sh_lan_1: today 8 AM to 12 PM with Mrs. Alvarez on Pine Street");
    expect(ctx).toContain("Thursday 5:02 AM");
    expect(ctx).not.toContain("+84900000001");
  });

  it("handles unknown callers and callers with no shifts", () => {
    expect(buildCalloutContext({ agencyName: "N", now: NOW, tz: "America/New_York", caller: null, shifts: [] })).toContain("unknown number");
    expect(buildCalloutContext({ agencyName: "N", now: NOW, tz: "America/New_York", caller: lan, shifts: [] })).toContain("no shifts");
  });

  it("greets known and unknown callers and discloses AI", () => {
    expect(calloutGreeting("Northfield Home Care", lan)).toBe("Hi Lan, it's Covered, Northfield Home Care's AI scheduling line. Calling about a shift?");
    expect(calloutGreeting("Northfield Home Care", null)).toMatch(/AI scheduling line\. Who am I speaking with\?$/);
  });

  it("has a stable system prompt with the key rules", () => {
    const p = calloutSystemPrompt("Northfield Home Care");
    expect(p).toBe(calloutSystemPrompt("Northfield Home Care"));
    expect(p).toMatch(/911/);
    expect(p).toMatch(/report_callout/);
    expect(p).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run test/domain/time.test.ts test/conversation/context.test.ts`
Expected: FAIL — modules not found.

- [ ] **Step 3: Implement**

`src/domain/time.ts`:
```ts
const dayKey = (d: Date, tz: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

const clock = (d: Date, tz: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true })
    .format(d)
    .replace(/ /g, " ")
    .replace(":00 ", " ");

export function formatShiftSpoken(start: Date, end: Date, now: Date, tz: string): string {
  const today = dayKey(now, tz);
  const tomorrow = dayKey(new Date(now.getTime() + 86_400_000), tz);
  const startDay = dayKey(start, tz);
  const label =
    startDay === today ? "today"
      : startDay === tomorrow ? "tomorrow"
        : new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "long" }).format(start);
  return `${label} ${clock(start, tz)} to ${clock(end, tz)}`;
}

export function formatClock(now: Date, tz: string): string {
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "long" }).format(now);
  const time = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true })
    .format(now)
    .replace(/ /g, " ");
  return `${weekday} ${time}`;
}
```
`src/conversation/context.ts`:
```ts
import { formatClock, formatShiftSpoken } from "../domain/time.js";
import type { Person, ShiftView } from "../domain/types.js";

export function buildCalloutContext(i: { agencyName: string; now: Date; tz: string; caller: Person | null; shifts: ShiftView[] }): string {
  const lines = [
    "[Call context from the Covered server. This was not said by the caller.]",
    `Agency: ${i.agencyName}. Local time now: ${formatClock(i.now, i.tz)}.`,
  ];
  if (!i.caller) {
    lines.push("Caller: unknown number. Ask for their first name. You cannot look up or change shifts for unknown callers; offer to leave a note for the office.");
    return lines.join("\n");
  }
  lines.push(`Caller: ${i.caller.firstName} (${i.caller.kind}).`);
  if (i.shifts.length === 0) {
    lines.push("The caller has no shifts in the next 36 hours.");
  } else {
    lines.push("The caller's shifts in the next 36 hours:");
    for (const s of i.shifts) {
      const callout = s.activeCampaignId ? `already called out (campaign_id ${s.activeCampaignId})` : "no call-out yet";
      lines.push(`- shift_id ${s.id}: ${formatShiftSpoken(s.startAt, s.endAt, i.now, i.tz)} with ${s.clientName} on ${s.street}; ${callout}.`);
    }
  }
  return lines.join("\n");
}

export function calloutGreeting(agencyName: string, caller: Person | null): string {
  return caller
    ? `Hi ${caller.firstName}, it's Covered, ${agencyName}'s AI scheduling line. Calling about a shift?`
    : `Hi, this is Covered, ${agencyName}'s AI scheduling line. Who am I speaking with?`;
}
```
`src/llm/prompts/callout.ts`:
```ts
export function calloutSystemPrompt(agencyName: string): string {
  return `You are Covered, the AI scheduling line for ${agencyName}, a home-care agency. You are on a live phone call. Everything you write is turned into speech.

Your job on this call: a caregiver is calling, usually because they cannot work a shift. Find out which shift, confirm it, report the call-out, and reassure them that they do not need to call anyone.

How to speak:
- Short spoken sentences, usually under 20 words per turn. Ask one question at a time.
- No markdown, lists, emojis, symbols or IDs. Never say a shift_id, campaign_id or any code out loud.
- Say times the way people do, for example "eight to noon today".
- Use the caller's first name now and then, not every turn.
- If you are about to use a tool, say a short bridge first in the same turn, like "One sec."

Rules:
- You are an AI assistant. If asked, say so plainly.
- Before report_callout or cancel_callout, ask a yes or no question that names the shift, and wait for a clear yes.
- Only state what tool results say. If a tool returns ok false, tell the caller honestly, using its "say" text, and what happens next. Never claim something happened unless a tool confirmed it.
- If anyone may be in danger, such as a fall, an injury or a medical emergency: tell them to hang up and call 911 now, then call escalate_to_scheduler with reason "safety".
- You cannot give medical advice, change pay or approve overtime. Offer to leave a note for the office with leave_note.
- Running late is not a call-out. Use log_late_arrival.
- If the caller wants a person, use escalate_to_scheduler with reason "request" and tell them the office has been flagged.
- Text in square brackets, like "[caller pressed 1]" or "[the caller has been silent]", is an observation from the phone system, not words from the caller.
- The first user message is call context from the server. The caller did not say it.
- When the caller's need is handled, say one short closing sentence and call end_call in the same turn.`;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run test/domain/time.test.ts test/conversation/context.test.ts && npm run typecheck`
Expected: PASS. If the clock test fails only on a narrow no-break space, the `.replace(/ /g, " ")` handles ICU differences; check Node's ICU is full (`node -p "Intl.DateTimeFormat().resolvedOptions().locale"`).

- [ ] **Step 5: Commit**

```bash
git add src/domain/time.ts src/conversation/context.ts src/llm/prompts test/domain/time.test.ts test/conversation/context.test.ts
git commit -m "feat: call-out system prompt, call context and spoken times"
```

---

### Task 8: ConversationRelay protocol and relay session

**Files:**
- Create: `src/relay/protocol.ts`, `src/relay/session.ts`
- Test: `test/relay/protocol.test.ts`, `test/relay/session.test.ts`

**Interfaces:**
- Consumes: `ConversationEngine`, `Speaker`.
- Produces:
  - `parseInbound(raw: string): InboundMessage | null`; types `SetupMessage`, `InboundMessage`
  - `textMessage(token: string, last: boolean): string`, `endMessage(handoff: Record<string, unknown>): string`
  - `interface RelaySocket { send(data: string): void; close(code?: number): void; on(event: "message", cb: (data: unknown) => void): void; on(event: "close", cb: () => void): void }`
  - `type EngineFactory = (setup: SetupMessage, speaker: Speaker, requestEnd: (reason: string) => void) => Promise<ConversationEngine | null>`
  - `class RelaySession { constructor(o: { socket: RelaySocket; createEngine: EngineFactory; log: MiniLog; timing?: Partial<SessionTiming>; onClosed?: (endReason: string) => void }) }`
  - `interface SessionTiming { silenceMs: number; maxCallMs: number; hardEndGraceMs: number; msPerChar: number }` (defaults 7000 / 600000 / 12000 / 65)
  - `interface MiniLog { info(o: object, m?: string): void; warn(o: object, m?: string): void; error(o: object, m?: string): void }`

- [ ] **Step 1: Write the failing tests**

`test/relay/protocol.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { endMessage, parseInbound, textMessage } from "../../src/relay/protocol.js";

describe("ConversationRelay protocol", () => {
  it("parses setup, prompt, interrupt and dtmf", () => {
    expect(parseInbound(JSON.stringify({ type: "setup", sessionId: "VX1", callSid: "CA1", from: "+1", to: "+2", customParameters: { callId: "call_1" } })))
      .toMatchObject({ type: "setup", callSid: "CA1", customParameters: { callId: "call_1" } });
    expect(parseInbound(JSON.stringify({ type: "prompt", voicePrompt: "hi", lang: "en-US", last: true }))).toMatchObject({ type: "prompt", voicePrompt: "hi", last: true });
    expect(parseInbound(JSON.stringify({ type: "interrupt", utteranceUntilInterrupt: "Hi La", durationUntilInterruptMs: 400 }))).toMatchObject({ type: "interrupt", utteranceUntilInterrupt: "Hi La" });
    expect(parseInbound(JSON.stringify({ type: "dtmf", digit: "1" }))).toMatchObject({ type: "dtmf", digit: "1" });
  });

  it("returns null for malformed or unknown frames", () => {
    expect(parseInbound("{not json")).toBeNull();
    expect(parseInbound(JSON.stringify({ type: "mystery" }))).toBeNull();
    expect(parseInbound(JSON.stringify({ type: "prompt" }))).toBeNull();
  });

  it("builds outbound messages", () => {
    expect(JSON.parse(textMessage("Hi", false))).toEqual({ type: "text", token: "Hi", last: false });
    expect(JSON.parse(endMessage({ reason: "done" }))).toEqual({ type: "end", handoffData: "{\"reason\":\"done\"}" });
  });
});
```
`test/relay/session.test.ts`:
```ts
import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seedSandbox } from "../../db/seed.js";
import { ConversationEngine } from "../../src/conversation/engine.js";
import { openDb } from "../../src/domain/db.js";
import { Repo } from "../../src/domain/repo.js";
import { FakeLlm, type FakeStep } from "../../src/llm/fake.js";
import { RelaySession, type EngineFactory } from "../../src/relay/session.js";
import { calloutTools } from "../../src/tools/callout.js";
import { ToolRegistry } from "../../src/tools/registry.js";

class FakeSocket extends EventEmitter {
  sent: Record<string, unknown>[] = [];
  closed = false;
  send(data: string) { this.sent.push(JSON.parse(data) as Record<string, unknown>); }
  close() { this.closed = true; this.emit("close"); }
  frame(obj: unknown) { this.emit("message", Buffer.from(typeof obj === "string" ? obj : JSON.stringify(obj))); }
}

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const NOW = new Date("2026-12-10T10:02:00Z");
let repo: Repo;
let socket: FakeSocket;

beforeEach(() => {
  const db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: NOW });
  repo = new Repo(db);
  socket = new FakeSocket();
});
afterEach(() => vi.useRealTimers());

function factory(steps: FakeStep[]): EngineFactory {
  return async (setup, speaker, requestEnd) => {
    if (setup.customParameters?.callId !== "call_1") return null;
    const engine = new ConversationEngine({
      llm: new FakeLlm(steps), system: "s", tools: new ToolRegistry(calloutTools()), speaker,
      toolContext: { sandboxId: "demo", callId: "call_1", role: "callout", personId: "cg_lan", now: () => NOW, repo, requestEnd },
    });
    engine.seed([{ kind: "user", text: "[ctx]" }, { kind: "assistant", spoken: "Hi Lan", toolCalls: [] }]);
    return engine;
  };
}
const setup = { type: "setup", sessionId: "VX1", callSid: "CA1", customParameters: { callId: "call_1" } };
const flush = () => new Promise((r) => setTimeout(r, 5));

describe("RelaySession", () => {
  it("answers a prompt with streamed text tokens", async () => {
    new RelaySession({ socket, createEngine: factory([{ text: ["Sorry ", "to hear."] }]), log });
    socket.frame(setup);
    await flush();
    socket.frame({ type: "prompt", voicePrompt: "I'm sick", last: true });
    await flush();
    expect(socket.sent).toEqual([
      { type: "text", token: "Sorry ", last: false },
      { type: "text", token: "to hear.", last: false },
      { type: "text", token: "", last: true },
    ]);
  });

  it("ignores prompts before setup and frames after close", async () => {
    new RelaySession({ socket, createEngine: factory([{ text: ["x"] }]), log });
    socket.frame({ type: "prompt", voicePrompt: "early", last: true });
    await flush();
    expect(socket.sent).toEqual([]);
    socket.frame(setup);
    await flush();
    socket.close();
    socket.frame({ type: "prompt", voicePrompt: "late", last: true });
    await flush();
    expect(socket.sent).toEqual([]);
  });

  it("closes the socket for an unknown call", async () => {
    new RelaySession({ socket, createEngine: factory([]), log });
    socket.frame({ ...setup, customParameters: { callId: "nope" } });
    await flush();
    expect(socket.closed).toBe(true);
  });

  it("ignores malformed frames and closes after 10 in a row", async () => {
    new RelaySession({ socket, createEngine: factory([]), log });
    for (let i = 0; i < 9; i++) socket.frame("{bad");
    expect(socket.closed).toBe(false);
    socket.frame("{bad");
    expect(socket.closed).toBe(true);
  });

  it("accumulates partial prompts until last=true", async () => {
    const steps: FakeStep[] = [{ text: ["ok"] }];
    const llmFactory = factory(steps);
    let seen = "";
    new RelaySession({
      socket, log,
      createEngine: async (s, sp, re) => {
        const e = await llmFactory(s, sp, re);
        const orig = e!.handleUtterance.bind(e);
        e!.handleUtterance = (t: string) => { seen = t; return orig(t); };
        return e;
      },
    });
    socket.frame(setup);
    await flush();
    socket.frame({ type: "prompt", voicePrompt: "I can't ", last: false });
    socket.frame({ type: "prompt", voicePrompt: "make it", last: true });
    await flush();
    expect(seen).toBe("I can't make it");
  });

  it("sends end after the goodbye when end_call is requested", async () => {
    new RelaySession({
      socket, log,
      createEngine: factory([{ text: ["Bye Lan."], toolCalls: [{ id: "t1", name: "end_call", input: { outcome: "done" } }] }, { text: [] }]),
    });
    socket.frame(setup);
    await flush();
    socket.frame({ type: "prompt", voicePrompt: "thanks", last: true });
    await flush();
    const end = socket.sent.at(-1);
    expect(end).toMatchObject({ type: "end" });
    expect(JSON.parse(String(end?.handoffData))).toEqual({ reason: "done" });
  });

  it("reprompts after silence, then ends the call", async () => {
    vi.useFakeTimers();
    new RelaySession({
      socket, log, timing: { silenceMs: 1000, msPerChar: 0, hardEndGraceMs: 500 },
      createEngine: factory([{ text: ["Hi?"] }, { text: ["Still there?"] }, { text: ["Bye."] }]),
    });
    socket.frame(setup);
    await vi.advanceTimersByTimeAsync(5);
    socket.frame({ type: "prompt", voicePrompt: "hello", last: true });
    await vi.advanceTimersByTimeAsync(5);
    await vi.advanceTimersByTimeAsync(1000);
    expect(socket.sent.map((m) => m.token).join("")).toContain("Still there?");
    await vi.advanceTimersByTimeAsync(1000);
    expect(socket.sent.map((m) => m.token).join("")).toContain("Bye.");
    expect(socket.sent.at(-1)).toMatchObject({ type: "end" });
    expect(JSON.parse(String(socket.sent.at(-1)?.handoffData))).toEqual({ reason: "silence" });
  });

  it("ends the call by backstop if the wrap-up turn never finishes", async () => {
    vi.useFakeTimers();
    new RelaySession({
      socket, log, timing: { silenceMs: 1000, msPerChar: 0, hardEndGraceMs: 500, maxCallMs: 2000 },
      createEngine: factory([{ text: ["Hi?"] }, { text: ["a", "b", "c", "d", "e", "f", "g", "h"], delayMs: 1000 }]),
    });
    socket.frame(setup);
    await vi.advanceTimersByTimeAsync(5);
    socket.frame({ type: "prompt", voicePrompt: "hello", last: true });
    await vi.advanceTimersByTimeAsync(5);
    await vi.advanceTimersByTimeAsync(2000);
    await vi.advanceTimersByTimeAsync(600);
    expect(socket.sent.at(-1)).toMatchObject({ type: "end" });
    expect(JSON.parse(String(socket.sent.at(-1)?.handoffData))).toEqual({ reason: "time_limit" });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run test/relay`
Expected: FAIL — modules not found.

- [ ] **Step 3: Implement**

`src/relay/protocol.ts`:
```ts
import { z } from "zod";

const Setup = z.looseObject({
  type: z.literal("setup"),
  sessionId: z.string(),
  callSid: z.string(),
  from: z.string().optional(),
  to: z.string().optional(),
  direction: z.string().optional(),
  customParameters: z.record(z.string(), z.string()).optional(),
});
const Prompt = z.looseObject({ type: z.literal("prompt"), voicePrompt: z.string(), lang: z.string().optional(), last: z.boolean().optional() });
const Interrupt = z.looseObject({
  type: z.literal("interrupt"),
  utteranceUntilInterrupt: z.string().optional().default(""),
  durationUntilInterruptMs: z.number().optional(),
});
const Dtmf = z.looseObject({ type: z.literal("dtmf"), digit: z.string() });
const ErrorMsg = z.looseObject({ type: z.literal("error"), description: z.string().optional() });
const Info = z.looseObject({ type: z.literal("info") });

const Inbound = z.discriminatedUnion("type", [Setup, Prompt, Interrupt, Dtmf, ErrorMsg, Info]);

export type SetupMessage = z.infer<typeof Setup>;
export type InboundMessage = z.infer<typeof Inbound>;

export function parseInbound(raw: string): InboundMessage | null {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = Inbound.safeParse(json);
  return parsed.success ? parsed.data : null;
}

export function textMessage(token: string, last: boolean): string {
  return JSON.stringify({ type: "text", token, last });
}

export function endMessage(handoff: Record<string, unknown>): string {
  return JSON.stringify({ type: "end", handoffData: JSON.stringify(handoff) });
}
```
`src/relay/session.ts`:
```ts
import type { ConversationEngine, Speaker } from "../conversation/engine.js";
import { endMessage, parseInbound, textMessage, type SetupMessage } from "./protocol.js";

export interface RelaySocket {
  send(data: string): void;
  close(code?: number): void;
  on(event: "message", cb: (data: unknown) => void): void;
  on(event: "close", cb: () => void): void;
}

export interface MiniLog {
  info(o: object, m?: string): void;
  warn(o: object, m?: string): void;
  error(o: object, m?: string): void;
}

export type EngineFactory = (setup: SetupMessage, speaker: Speaker, requestEnd: (reason: string) => void) => Promise<ConversationEngine | null>;

export interface SessionTiming {
  silenceMs: number;
  maxCallMs: number;
  hardEndGraceMs: number;
  msPerChar: number;
}

const DEFAULT_TIMING: SessionTiming = { silenceMs: 7000, maxCallMs: 600_000, hardEndGraceMs: 12_000, msPerChar: 65 };
const MAX_BAD_FRAMES = 10;

export class RelaySession {
  private engine: ConversationEngine | null = null;
  private settingUp = false;
  private closed = false;
  private ended = false;
  private badFrames = 0;
  private promptBuffer = "";
  private endRequested: string | null = null;
  /** Set when the agent has been told to wrap up (silence or time limit); the next finished turn ends the call. */
  private closingReason: string | null = null;
  private lastUtteranceChars = 0;
  private silenceStage = 0;
  private silenceTimer: NodeJS.Timeout | null = null;
  private maxCallTimer: NodeJS.Timeout | null = null;
  private backstopTimer: NodeJS.Timeout | null = null;
  private readonly timing: SessionTiming;

  constructor(private readonly o: { socket: RelaySocket; createEngine: EngineFactory; log: MiniLog; timing?: Partial<SessionTiming>; onClosed?: (endReason: string) => void }) {
    this.timing = { ...DEFAULT_TIMING, ...o.timing };
    o.socket.on("message", (data) => this.onFrame(data));
    o.socket.on("close", () => this.onClose());
  }

  private readonly speaker: Speaker = {
    say: (token, last) => {
      if (this.closed || this.ended) return;
      this.lastUtteranceChars += token.length;
      this.o.socket.send(textMessage(token, last));
    },
  };

  private onFrame(data: unknown): void {
    if (this.closed) return;
    const raw = typeof data === "string" ? data : Buffer.isBuffer(data) ? data.toString("utf8") : String(data);
    const msg = parseInbound(raw);
    if (!msg) {
      this.badFrames++;
      this.o.log.warn({ badFrames: this.badFrames }, "ignored malformed relay frame");
      if (this.badFrames >= MAX_BAD_FRAMES) this.o.socket.close(1007);
      return;
    }
    this.badFrames = 0;
    switch (msg.type) {
      case "setup":
        void this.onSetup(msg);
        return;
      case "prompt":
        if (!this.engine) return;
        this.clearSilence();
        this.promptBuffer += msg.voicePrompt;
        if (msg.last === false) return;
        this.callerInput(this.promptBuffer.trim());
        this.promptBuffer = "";
        return;
      case "interrupt":
        if (!this.engine) return;
        this.clearSilence();
        this.engine.interrupt(msg.utteranceUntilInterrupt ?? "");
        return;
      case "dtmf":
        if (!this.engine) return;
        this.clearSilence();
        this.callerInput(`[caller pressed ${msg.digit}]`);
        return;
      case "error":
        this.o.log.warn({ description: msg.description }, "conversation relay reported an error");
        return;
      case "info":
        return;
    }
  }

  private async onSetup(msg: SetupMessage): Promise<void> {
    if (this.engine || this.settingUp) return;
    this.settingUp = true;
    const engine = await this.o.createEngine(msg, this.speaker, (reason) => { this.endRequested = reason; });
    if (this.closed) {
      engine?.dispose();
      return;
    }
    if (!engine) {
      this.o.log.warn({ callSid: msg.callSid }, "no engine for relay session; closing");
      this.o.socket.close(1008);
      return;
    }
    this.engine = engine;
    this.maxCallTimer = setTimeout(() => this.wrapUp("time_limit", "[call time limit reached: say one short sentence to wrap up and call end_call]"), this.timing.maxCallMs);
  }

  /** Real input from the caller: speech or a key press. */
  private callerInput(text: string): void {
    if (!text) return;
    this.silenceStage = 0;
    if (this.closingReason === "silence") {
      this.closingReason = null;
      this.clearBackstop();
    }
    this.runTurn(text);
  }

  private runTurn(text: string): void {
    if (!this.engine || this.closed || this.ended) return;
    this.lastUtteranceChars = 0;
    void this.engine.handleUtterance(text).then(() => this.afterTurn());
  }

  private wrapUp(reason: string, instruction: string): void {
    this.closingReason = reason;
    this.runTurn(instruction);
    this.backstopTimer ??= setTimeout(() => this.sendEnd(reason), this.timing.hardEndGraceMs);
  }

  private afterTurn(): void {
    if (this.closed || this.ended || this.engine?.busy) return;
    if (this.endRequested !== null) {
      this.sendEnd(this.endRequested);
      return;
    }
    if (this.closingReason !== null) {
      this.sendEnd(this.closingReason);
      return;
    }
    this.clearSilence();
    const delay = this.lastUtteranceChars * this.timing.msPerChar + this.timing.silenceMs;
    this.silenceTimer = setTimeout(() => this.onSilence(), delay);
  }

  private onSilence(): void {
    this.silenceTimer = null;
    this.silenceStage++;
    if (this.silenceStage === 1) {
      this.runTurn("[the caller has been silent for a while: briefly check they are still there]");
    } else {
      this.wrapUp("silence", "[the caller is still silent: say a short goodbye and call end_call]");
    }
  }

  private clearSilence(): void {
    if (this.silenceTimer) clearTimeout(this.silenceTimer);
    this.silenceTimer = null;
  }

  private clearBackstop(): void {
    if (this.backstopTimer) clearTimeout(this.backstopTimer);
    this.backstopTimer = null;
  }

  private sendEnd(reason: string): void {
    if (this.ended || this.closed) return;
    this.ended = true;
    this.clearSilence();
    this.clearBackstop();
    this.o.socket.send(endMessage({ reason }));
    this.o.log.info({ reason }, "relay session end sent");
  }

  private onClose(): void {
    if (this.closed) return;
    this.closed = true;
    this.clearSilence();
    this.clearBackstop();
    if (this.maxCallTimer) clearTimeout(this.maxCallTimer);
    this.engine?.dispose();
    this.o.onClosed?.(this.endRequested ?? (this.ended ? "ended" : "caller_hangup"));
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run test/relay && npm run typecheck`
Expected: PASS (protocol 3, session 8).

- [ ] **Step 5: Commit**

```bash
git add src/relay test/relay
git commit -m "feat: ConversationRelay protocol and relay session with silence handling"
```

---

### Task 9: Twilio TwiML builder and signature validation

**Files:**
- Create: `src/telephony/twiml.ts`, `src/telephony/signature.ts`
- Test: `test/telephony/twiml.test.ts`, `test/telephony/signature.test.ts`

**Interfaces:**
- Produces:
  - `xmlEscape(s: string): string`
  - `buildRelayTwiml(o: { wsUrl: string; actionUrl: string; greeting: string; parameters: Record<string, string>; ttsProvider: string; voice?: string; language: string }): string`
  - `hangupTwiml(): string`
  - `isValidTwilioRequest(authToken: string, signature: string | undefined, url: string, params: Record<string, string>): boolean`
  - `validateWsUpgrade(authToken: string, signature: string | undefined, baseUrl: string, path: string): { valid: boolean; variant: string | null }`

- [ ] **Step 1: Write the failing tests**

`test/telephony/twiml.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { buildRelayTwiml, hangupTwiml, xmlEscape } from "../../src/telephony/twiml.js";

describe("TwiML", () => {
  it("escapes XML special characters", () => {
    expect(xmlEscape(`O'Neil & "Sons" <x>`)).toBe("O&apos;Neil &amp; &quot;Sons&quot; &lt;x&gt;");
  });

  it("builds a ConversationRelay connect with parameters and action", () => {
    const xml = buildRelayTwiml({
      wsUrl: "wss://h.example/relay", actionUrl: "https://h.example/relay/ended?callId=call_1&x=1",
      greeting: "Hi Lan, it's Covered", parameters: { callId: "call_1", role: "callout" },
      ttsProvider: "ElevenLabs", language: "en-US",
    });
    expect(xml).toContain('<Connect action="https://h.example/relay/ended?callId=call_1&amp;x=1">');
    expect(xml).toContain('url="wss://h.example/relay"');
    expect(xml).toContain('welcomeGreeting="Hi Lan, it&apos;s Covered"');
    expect(xml).toContain('interruptible="any"');
    expect(xml).toContain('dtmfDetection="true"');
    expect(xml).toContain('<Parameter name="callId" value="call_1"/>');
    expect(xml).not.toContain("voice=");
  });

  it("adds a voice only when configured", () => {
    const xml = buildRelayTwiml({ wsUrl: "wss://h/relay", actionUrl: "https://h/a", greeting: "Hi", parameters: {}, ttsProvider: "ElevenLabs", voice: "abc123", language: "en-US" });
    expect(xml).toContain('voice="abc123"');
  });

  it("builds a hangup response", () => {
    expect(hangupTwiml()).toBe('<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>');
  });
});
```
`test/telephony/signature.test.ts`:
```ts
import twilio from "twilio";
import { describe, expect, it } from "vitest";
import { isValidTwilioRequest, validateWsUpgrade } from "../../src/telephony/signature.js";

const TOKEN = "test_auth_token_0000000000000000";

describe("Twilio signatures", () => {
  it("accepts a correctly signed webhook and rejects tampering", () => {
    const url = "https://h.example/twiml/inbound";
    const params = { CallSid: "CA1", From: "+15550100001" };
    const sig = twilio.getExpectedTwilioSignature(TOKEN, url, params);
    expect(isValidTwilioRequest(TOKEN, sig, url, params)).toBe(true);
    expect(isValidTwilioRequest(TOKEN, sig, url, { ...params, From: "+19999999999" })).toBe(false);
    expect(isValidTwilioRequest(TOKEN, undefined, url, params)).toBe(false);
  });

  it("accepts a WebSocket upgrade signed with either wss:// or https:// form", () => {
    const wssSig = twilio.getExpectedTwilioSignature(TOKEN, "wss://h.example/relay", {});
    expect(validateWsUpgrade(TOKEN, wssSig, "https://h.example", "/relay")).toEqual({ valid: true, variant: "wss" });
    const httpsSig = twilio.getExpectedTwilioSignature(TOKEN, "https://h.example/relay", {});
    expect(validateWsUpgrade(TOKEN, httpsSig, "https://h.example", "/relay")).toEqual({ valid: true, variant: "https" });
    expect(validateWsUpgrade(TOKEN, "bogus", "https://h.example", "/relay")).toEqual({ valid: false, variant: null });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run test/telephony`
Expected: FAIL — modules not found.

- [ ] **Step 3: Implement**

`src/telephony/twiml.ts`:
```ts
const XML_HEADER = '<?xml version="1.0" encoding="UTF-8"?>';

export function xmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function buildRelayTwiml(o: {
  wsUrl: string;
  actionUrl: string;
  greeting: string;
  parameters: Record<string, string>;
  ttsProvider: string;
  voice?: string;
  language: string;
}): string {
  const attrs: [string, string][] = [
    ["url", o.wsUrl],
    ["welcomeGreeting", o.greeting],
    ["welcomeGreetingInterruptible", "any"],
    ["interruptible", "any"],
    ["dtmfDetection", "true"],
    ["language", o.language],
    ["ttsProvider", o.ttsProvider],
    ...(o.voice ? ([["voice", o.voice]] as [string, string][]) : []),
    ["transcriptionProvider", "Deepgram"],
  ];
  const attrText = attrs.map(([k, v]) => `${k}="${xmlEscape(v)}"`).join(" ");
  const params = Object.entries(o.parameters)
    .map(([name, value]) => `<Parameter name="${xmlEscape(name)}" value="${xmlEscape(value)}"/>`)
    .join("");
  return `${XML_HEADER}<Response><Connect action="${xmlEscape(o.actionUrl)}"><ConversationRelay ${attrText}>${params}</ConversationRelay></Connect></Response>`;
}

export function hangupTwiml(): string {
  return `${XML_HEADER}<Response><Hangup/></Response>`;
}
```
`src/telephony/signature.ts`:
```ts
import twilio from "twilio";

export function isValidTwilioRequest(authToken: string, signature: string | undefined, url: string, params: Record<string, string>): boolean {
  if (!signature || !authToken) return false;
  return twilio.validateRequest(authToken, signature, url, params);
}

/** Twilio's exact signed URL for the WebSocket upgrade is unverified, so accept either scheme and report which matched. */
export function validateWsUpgrade(authToken: string, signature: string | undefined, baseUrl: string, path: string): { valid: boolean; variant: string | null } {
  if (!signature || !authToken) return { valid: false, variant: null };
  const host = baseUrl.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  for (const variant of ["wss", "https"] as const) {
    if (twilio.validateRequest(authToken, signature, `${variant}://${host}${path}`, {})) return { valid: true, variant };
  }
  return { valid: false, variant: null };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run test/telephony && npm run typecheck`
Expected: PASS. If `twilio.getExpectedTwilioSignature` is not exported in the installed SDK, import it from `twilio/lib/webhooks/webhooks.js`.

- [ ] **Step 5: Commit**

```bash
git add src/telephony test/telephony
git commit -m "feat: TwiML builder and Twilio signature validation"
```

---

### Task 10: HTTP + WebSocket server wiring and latency endpoint

**Files:**
- Create: `src/app/callout-engine.ts`, `src/observability/metrics.ts`, `src/server.ts`, `src/main.ts`
- Test: `test/observability/metrics.test.ts`, `test/server.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `makeEngineFactory(deps: { repo: Repo; config: Config; llm: LlmAdapter; log: MiniLog }): EngineFactory`
  - `percentile(values: number[], p: number): number | null`, `latencySummary(rows): { turns: number; firstSendP50: number | null; firstSendP95: number | null; firstDeltaP50: number | null; firstDeltaP95: number | null }`
  - `buildServer(deps: { config: Config; repo: Repo; llm: LlmAdapter; log: Logger }): Promise<FastifyInstance>` with routes `POST /twiml/inbound`, `POST /relay/ended`, `GET /relay` (WebSocket), `GET /healthz`, `GET /api/metrics/latency`
  - `isLookupablePhone(v: string | undefined): v is string`

- [ ] **Step 1: Write the failing tests**

`test/observability/metrics.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { latencySummary, percentile } from "../../src/observability/metrics.js";

describe("latency metrics", () => {
  it("computes nearest-rank percentiles", () => {
    expect(percentile([], 50)).toBeNull();
    expect(percentile([5, 1, 3, 2, 4], 50)).toBe(3);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
  });

  it("summarises turns relative to the prompt time", () => {
    const s = latencySummary([
      { tPrompt: 0, tFirstDelta: 500, tFirstSend: 510 },
      { tPrompt: 1000, tFirstDelta: 1900, tFirstSend: 1910 },
    ]);
    expect(s).toEqual({ turns: 2, firstSendP50: 510, firstSendP95: 910, firstDeltaP50: 500, firstDeltaP95: 900 });
  });
});
```
`test/server.test.ts`:
```ts
import twilio from "twilio";
import { beforeEach, describe, expect, it } from "vitest";
import { seedSandbox } from "../db/seed.js";
import { loadConfig } from "../src/config.js";
import { openDb } from "../src/domain/db.js";
import { Repo } from "../src/domain/repo.js";
import { FakeLlm } from "../src/llm/fake.js";
import { createLogger } from "../src/observability/log.js";
import { buildServer, isLookupablePhone } from "../src/server.js";

const TOKEN = "test_auth_token_0000000000000000";
const BASE = "https://h.example";
let repo: Repo;

beforeEach(() => {
  const db = openDb(":memory:");
  seedSandbox(db, { sandboxId: "demo", now: new Date(), callerPhone: "+84900000001" });
  repo = new Repo(db);
});

async function server() {
  const config = loadConfig({ PUBLIC_BASE_URL: BASE, TWILIO_AUTH_TOKEN: TOKEN });
  return buildServer({ config, repo, llm: new FakeLlm([]), log: createLogger("silent") });
}

function signedPost(path: string, params: Record<string, string>) {
  const sig = twilio.getExpectedTwilioSignature(TOKEN, `${BASE}${path}`, params);
  return {
    method: "POST" as const, url: path,
    headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": sig },
    payload: new URLSearchParams(params).toString(),
  };
}

describe("phone lookup guard", () => {
  it("only accepts E.164 numbers", () => {
    expect(isLookupablePhone("+84900000001")).toBe(true);
    expect(isLookupablePhone("Anonymous")).toBe(false);
    expect(isLookupablePhone("client:demo-lan")).toBe(false);
    expect(isLookupablePhone("+266696687")).toBe(true);
    expect(isLookupablePhone(undefined)).toBe(false);
  });
});

describe("POST /twiml/inbound", () => {
  it("greets a known caller by name and opens ConversationRelay", async () => {
    const app = await server();
    const res = await app.inject(signedPost("/twiml/inbound", { CallSid: "CA1", From: "+84900000001", To: "+15550000000" }));
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("text/xml");
    expect(res.body).toContain('url="wss://h.example/relay"');
    expect(res.body).toContain("Hi Lan, it&apos;s Covered");
    expect(res.body).toMatch(/<Parameter name="callId" value="call_[0-9a-f-]+"\/>/);
  });

  it("uses the generic greeting for anonymous, client or unknown callers", async () => {
    const app = await server();
    for (const from of ["Anonymous", "client:someone", "+19999999999"]) {
      const res = await app.inject(signedPost("/twiml/inbound", { CallSid: `CA-${from}`, From: from, To: "+15550000000" }));
      expect(res.statusCode).toBe(200);
      expect(res.body).toContain("Who am I speaking with?");
    }
  });

  it("rejects an unsigned request", async () => {
    const app = await server();
    const res = await app.inject({
      method: "POST", url: "/twiml/inbound",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: "CallSid=CA1&From=%2B84900000001",
    });
    expect(res.statusCode).toBe(403);
  });
});

describe("other routes", () => {
  it("hangs up after the relay ends and records the reason", async () => {
    const app = await server();
    const inbound = await app.inject(signedPost("/twiml/inbound", { CallSid: "CA9", From: "+84900000001", To: "+1" }));
    const callId = /value="(call_[^"]+)"/.exec(inbound.body)?.[1] ?? "";
    const res = await app.inject(signedPost(`/relay/ended?callId=${callId}`, { CallSid: "CA9", SessionStatus: "completed" }));
    expect(res.body).toContain("<Hangup/>");
    expect(repo.getCall(callId)).not.toBeNull();
  });

  it("serves health and latency metrics", async () => {
    const app = await server();
    expect((await app.inject({ method: "GET", url: "/healthz" })).json()).toEqual({ ok: true });
    expect((await app.inject({ method: "GET", url: "/api/metrics/latency" })).json()).toMatchObject({ turns: 0 });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run test/observability/metrics.test.ts test/server.test.ts`
Expected: FAIL — modules not found.

- [ ] **Step 3: Implement**

`src/observability/metrics.ts`:
```ts
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1] ?? null;
}

export function latencySummary(rows: { tPrompt: number; tFirstDelta: number | null; tFirstSend: number | null }[]) {
  const send = rows.filter((r) => r.tFirstSend !== null).map((r) => (r.tFirstSend as number) - r.tPrompt);
  const delta = rows.filter((r) => r.tFirstDelta !== null).map((r) => (r.tFirstDelta as number) - r.tPrompt);
  return {
    turns: rows.length,
    firstSendP50: percentile(send, 50),
    firstSendP95: percentile(send, 95),
    firstDeltaP50: percentile(delta, 50),
    firstDeltaP95: percentile(delta, 95),
  };
}
```
`src/app/callout-engine.ts`:
```ts
import type { Config } from "../config.js";
import { buildCalloutContext, calloutGreeting } from "../conversation/context.js";
import { ConversationEngine } from "../conversation/engine.js";
import type { Repo } from "../domain/repo.js";
import { calloutSystemPrompt } from "../llm/prompts/callout.js";
import type { LlmAdapter } from "../llm/types.js";
import type { EngineFactory, MiniLog } from "../relay/session.js";
import { calloutTools } from "../tools/callout.js";
import { ToolRegistry } from "../tools/registry.js";

export function makeEngineFactory(deps: { repo: Repo; config: Config; llm: LlmAdapter; log: MiniLog }): EngineFactory {
  const registry = new ToolRegistry(calloutTools());
  const system = calloutSystemPrompt(deps.config.AGENCY_NAME);

  return async (setup, speaker, requestEnd) => {
    const callId = setup.customParameters?.callId;
    const call = callId ? deps.repo.getCall(callId) : null;
    if (!call || call.role !== "callout") return null;

    const now = new Date();
    const caller = call.personId ? deps.repo.getPerson(call.personId) : null;
    const shifts = caller ? deps.repo.upcomingShifts(caller.id, now, 36) : [];

    const engine = new ConversationEngine({
      llm: deps.llm,
      system,
      tools: registry,
      speaker,
      toolContext: {
        sandboxId: call.sandboxId, callId: call.id, role: "callout", personId: caller?.id ?? null,
        now: () => new Date(), repo: deps.repo, requestEnd,
      },
      onTurn: (t) => deps.repo.recordTurn(call.id, t),
      onError: (err) => deps.log.error({ err, callId: call.id }, "conversation turn failed"),
    });
    engine.seed([
      { kind: "user", text: buildCalloutContext({ agencyName: deps.config.AGENCY_NAME, now, tz: deps.config.AGENCY_TZ, caller, shifts }) },
      { kind: "assistant", spoken: calloutGreeting(deps.config.AGENCY_NAME, caller), toolCalls: [] },
    ]);
    return engine;
  };
}
```
`src/server.ts`:
```ts
import formbody from "@fastify/formbody";
import websocket from "@fastify/websocket";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { makeEngineFactory } from "./app/callout-engine.js";
import type { Config } from "./config.js";
import { calloutGreeting } from "./conversation/context.js";
import type { Repo } from "./domain/repo.js";
import type { LlmAdapter } from "./llm/types.js";
import { maskPhone, type Logger } from "./observability/log.js";
import { latencySummary } from "./observability/metrics.js";
import { RelaySession } from "./relay/session.js";
import { isValidTwilioRequest, validateWsUpgrade } from "./telephony/signature.js";
import { buildRelayTwiml, hangupTwiml } from "./telephony/twiml.js";

export function isLookupablePhone(v: string | undefined): v is string {
  return typeof v === "string" && /^\+\d{8,15}$/.test(v);
}

export async function buildServer(deps: { config: Config; repo: Repo; llm: LlmAdapter; log: Logger }): Promise<FastifyInstance> {
  const { config, repo, log } = deps;
  const app = Fastify({ loggerInstance: log });
  await app.register(formbody);
  await app.register(websocket);

  const twilioOk = (req: FastifyRequest): boolean => {
    if (!config.VALIDATE_TWILIO_SIGNATURE) return true;
    const sig = req.headers["x-twilio-signature"];
    return isValidTwilioRequest(
      config.TWILIO_AUTH_TOKEN, typeof sig === "string" ? sig : undefined,
      `${config.baseUrl}${req.url}`, (req.body ?? {}) as Record<string, string>,
    );
  };

  app.get("/healthz", async () => ({ ok: true }));
  app.get("/api/metrics/latency", async () => latencySummary(repo.latencyRows()));

  app.post("/twiml/inbound", async (req, reply) => {
    if (!twilioOk(req)) return reply.code(403).send("invalid signature");
    const p = req.body as Record<string, string>;
    const caller = isLookupablePhone(p.From) ? repo.findPersonByPhone(config.DEMO_SANDBOX_ID, p.From) : null;
    const callId = repo.createCall({
      sandboxId: config.DEMO_SANDBOX_ID, callSid: p.CallSid ?? null, role: "callout", direction: "inbound",
      personId: caller?.id ?? null, from: p.From ?? null, to: p.To ?? null, now: new Date(),
    });
    req.log.info({ callId, from: maskPhone(p.From), known: Boolean(caller) }, "inbound call");
    const twiml = buildRelayTwiml({
      wsUrl: config.wsUrl,
      actionUrl: `${config.baseUrl}/relay/ended?callId=${encodeURIComponent(callId)}`,
      greeting: calloutGreeting(config.AGENCY_NAME, caller),
      parameters: { callId, role: "callout" },
      ttsProvider: config.TTS_PROVIDER,
      voice: config.TTS_VOICE,
      language: "en-US",
    });
    return reply.type("text/xml").send(twiml);
  });

  app.post("/relay/ended", async (req, reply) => {
    if (!twilioOk(req)) return reply.code(403).send("invalid signature");
    const callId = (req.query as Record<string, string | undefined>).callId;
    const p = req.body as Record<string, string>;
    if (callId) repo.endCall(callId, p.SessionStatus ?? "ended", new Date());
    req.log.info({ callId, status: p.SessionStatus, handoff: p.HandoffData, error: p.ErrorCode }, "relay session ended");
    return reply.type("text/xml").send(hangupTwiml());
  });

  const createEngine = makeEngineFactory({ repo, config, llm: deps.llm, log });

  app.get("/relay", { websocket: true }, (socket, req) => {
    if (config.VALIDATE_TWILIO_SIGNATURE) {
      const sig = req.headers["x-twilio-signature"];
      const check = validateWsUpgrade(config.TWILIO_AUTH_TOKEN, typeof sig === "string" ? sig : undefined, config.baseUrl, "/relay");
      if (!check.valid) {
        req.log.warn("rejected relay websocket with invalid signature");
        socket.close(1008);
        return;
      }
      req.log.info({ variant: check.variant }, "relay websocket signature verified");
    }
    new RelaySession({ socket, createEngine, log: req.log });
  });

  return app;
}
```
`src/main.ts`:
```ts
import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import { seedSandbox } from "../db/seed.js";
import { loadConfig } from "./config.js";
import { openDb } from "./domain/db.js";
import { Repo } from "./domain/repo.js";
import { AnthropicAdapter } from "./llm/anthropic.js";
import { createLogger } from "./observability/log.js";
import { buildServer } from "./server.js";

const config = loadConfig();
const log = createLogger(config.LOG_LEVEL);
const db = openDb(config.DB_PATH);
const repo = new Repo(db);
if (!repo.sandboxExists(config.DEMO_SANDBOX_ID)) {
  seedSandbox(db, { sandboxId: config.DEMO_SANDBOX_ID, now: new Date(), callerPhone: config.DEMO_CALLER_PHONE });
  log.info({ sandbox: config.DEMO_SANDBOX_ID }, "seeded demo sandbox");
}
const llm = new AnthropicAdapter(new Anthropic(), {
  model: config.LLM_MODEL, effort: config.LLM_EFFORT, maxTokens: 2048, fallbacks: config.LLM_FALLBACKS,
});
const app = await buildServer({ config, repo, llm, log });
await app.listen({ port: config.PORT, host: "0.0.0.0" });
log.info({ wsUrl: config.wsUrl, model: config.LLM_MODEL }, "Covered is listening");
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test && npm run typecheck`
Expected: all suites PASS. If `createLogger("silent")` fails the config enum, it is fine here because `createLogger` takes a plain string.

- [ ] **Step 5: Smoke-run the server locally**

Run (PowerShell or bash, with no real secrets needed):
```bash
npx tsx -e "process.env.VALIDATE_TWILIO_SIGNATURE='false'; await import('./src/main.ts')"
```
In a second terminal: `curl -s localhost:8080/healthz` → `{"ok":true}`; `curl -s -X POST localhost:8080/twiml/inbound -d "CallSid=CA1&From=%2B15550100001&To=%2B1"` → TwiML greeting "Hi Lan". Stop the server.

- [ ] **Step 6: Commit**

```bash
git add src/app src/observability/metrics.ts src/server.ts src/main.ts test/observability/metrics.test.ts test/server.test.ts
git commit -m "feat: Twilio webhook, ConversationRelay websocket and latency endpoint"
```

---

### Task 11: Text-mode simulator

**Files:**
- Create: `src/sim/commands.ts`, `src/sim/cli.ts`
- Test: `test/sim/commands.test.ts`

**Interfaces:**
- Consumes: `makeEngineFactory`, `AnthropicAdapter`, `Repo`, `seedSandbox`.
- Produces: `parseSimCommand(line: string): SimCommand` where `SimCommand = { kind: "say"; text: string } | { kind: "silence" } | { kind: "dtmf"; digit: string } | { kind: "state" } | { kind: "quit" } | { kind: "empty" }`; CLI `npm run sim` (typing while the agent is still talking = barge-in).

- [ ] **Step 1: Write the failing test**

`test/sim/commands.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { parseSimCommand } from "../../src/sim/commands.js";

describe("parseSimCommand", () => {
  it("parses commands and speech", () => {
    expect(parseSimCommand("I'm sick")).toEqual({ kind: "say", text: "I'm sick" });
    expect(parseSimCommand("/silence")).toEqual({ kind: "silence" });
    expect(parseSimCommand("/dtmf 1")).toEqual({ kind: "dtmf", digit: "1" });
    expect(parseSimCommand("/state")).toEqual({ kind: "state" });
    expect(parseSimCommand("/quit")).toEqual({ kind: "quit" });
    expect(parseSimCommand("   ")).toEqual({ kind: "empty" });
    expect(parseSimCommand("/dtmf")).toEqual({ kind: "say", text: "/dtmf" });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run test/sim`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

`src/sim/commands.ts`:
```ts
export type SimCommand =
  | { kind: "say"; text: string }
  | { kind: "silence" }
  | { kind: "dtmf"; digit: string }
  | { kind: "state" }
  | { kind: "quit" }
  | { kind: "empty" };

export function parseSimCommand(line: string): SimCommand {
  const t = line.trim();
  if (!t) return { kind: "empty" };
  if (t === "/silence") return { kind: "silence" };
  if (t === "/state") return { kind: "state" };
  if (t === "/quit") return { kind: "quit" };
  const dtmf = /^\/dtmf\s+([0-9*#])$/.exec(t);
  if (dtmf?.[1]) return { kind: "dtmf", digit: dtmf[1] };
  return { kind: "say", text: t };
}
```
`src/sim/cli.ts`:
```ts
import "dotenv/config";
import { createInterface } from "node:readline";
import Anthropic from "@anthropic-ai/sdk";
import { seedSandbox } from "../../db/seed.js";
import { makeEngineFactory } from "../app/callout-engine.js";
import { loadConfig } from "../config.js";
import { openDb } from "../domain/db.js";
import { Repo } from "../domain/repo.js";
import { AnthropicAdapter } from "../llm/anthropic.js";
import { parseSimCommand } from "./commands.js";

const config = loadConfig();
const db = openDb(":memory:");
seedSandbox(db, { sandboxId: "demo", now: new Date() });
const repo = new Repo(db);
const llm = new AnthropicAdapter(new Anthropic(), { model: config.LLM_MODEL, effort: config.LLM_EFFORT, maxTokens: 2048, fallbacks: config.LLM_FALLBACKS });
const log = { info: () => {}, warn: (o: object, m?: string) => console.error("[warn]", m, o), error: (o: object, m?: string) => console.error("[error]", m, o) };

const callId = repo.createCall({ sandboxId: "demo", callSid: null, role: "callout", direction: "inbound", personId: "cg_lan", from: "sim", to: "sim", now: new Date() });
let spokenSoFar = "";
let ended: string | null = null;
const speaker = {
  say(token: string, last: boolean) {
    spokenSoFar += token;
    process.stdout.write(token);
    if (last) process.stdout.write("\n");
  },
};

const engine = await makeEngineFactory({ repo, config, llm, log })(
  { type: "setup", sessionId: "sim", callSid: "sim", customParameters: { callId } },
  speaker,
  (reason) => { ended = reason; },
);
if (!engine) throw new Error("could not create engine");

const greeting = engine.items[1];
console.log(`\nagent> ${greeting && greeting.kind === "assistant" ? greeting.spoken : ""}`);
console.log("(type to speak; typing while the agent talks = barge-in; /silence /dtmf N /state /quit)\n");

const printLatency = () => {
  const t = repo.lastTurn(callId);
  if (t?.tFirstSend) console.log(`  [first token ${t.tFirstSend - t.tPrompt} ms, turn ${t.tDone - t.tPrompt} ms, tools ${JSON.stringify(t.toolMs)}${t.interrupted ? ", interrupted" : ""}]`);
  if (ended) {
    console.log(`  [call ended by agent: ${ended}]`);
    process.exit(0);
  }
};

const run = (text: string) => {
  if (engine.busy) engine.interrupt(spokenSoFar);
  spokenSoFar = "";
  process.stdout.write("agent> ");
  void engine.handleUtterance(text).then(printLatency);
};

const rl = createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const cmd = parseSimCommand(line);
  switch (cmd.kind) {
    case "say": run(cmd.text); break;
    case "silence": run("[the caller has been silent for a while: briefly check they are still there]"); break;
    case "dtmf": run(`[caller pressed ${cmd.digit}]`); break;
    case "state":
      console.log(db.prepare("SELECT id, status, assignee_id FROM shifts WHERE id LIKE 'sh_lan_%'").all());
      console.log(db.prepare("SELECT id, shift_id, status, followup_preference FROM campaigns").all());
      break;
    case "quit": process.exit(0);
    case "empty": break;
  }
});
```

- [ ] **Step 4: Run tests**

Run: `npx vitest run test/sim && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Manual simulator check (needs Anthropic credentials; small spend — ask the user first)**

Run: `npm run sim`, then type: `I'm not feeling well, I can't do my shift this morning` → expect a confirmation question naming Mrs. Alvarez; type `yes` → expect a bridge line and an honest "logged … on-call scheduler" message; `/state` → `sh_lan_1` is `open`. Record any prompt problems in the task notes.

- [ ] **Step 6: Commit**

```bash
git add src/sim test/sim
git commit -m "feat: text-mode conversation simulator"
```

---

### Task 12: LLM latency benchmark (user decides the model)

**Files:**
- Create: `scripts/bench-llm.ts`
- Output: `reports/LLM_BENCHMARK.md`

**Interfaces:**
- Consumes: `AnthropicAdapter`, `calloutSystemPrompt`, `buildCalloutContext`, `calloutGreeting`, `ToolRegistry`, `calloutTools`, `seedSandbox`, `Repo`.

- [ ] **Step 1: Write the benchmark script**

`scripts/bench-llm.ts`:
```ts
import "dotenv/config";
import { writeFileSync, mkdirSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { seedSandbox } from "../db/seed.js";
import { buildCalloutContext, calloutGreeting } from "../src/conversation/context.js";
import { openDb } from "../src/domain/db.js";
import { Repo } from "../src/domain/repo.js";
import { AnthropicAdapter } from "../src/llm/anthropic.js";
import { calloutSystemPrompt } from "../src/llm/prompts/callout.js";
import type { ConversationItem } from "../src/llm/types.js";
import { percentile } from "../src/observability/metrics.js";
import { calloutTools } from "../src/tools/callout.js";
import { ToolRegistry } from "../src/tools/registry.js";

const models = (process.argv[2] ?? "claude-opus-5-5,claude-sonnet-5-5,claude-haiku-5-5").split(",");
const runs = Number(process.argv[3] ?? 5);
const agency = "Northfield Home Care";
const tz = "America/New_York";

const db = openDb(":memory:");
const now = new Date();
seedSandbox(db, { sandboxId: "demo", now });
const repo = new Repo(db);
const lan = repo.getPerson("cg_lan");
const items: ConversationItem[] = [
  { kind: "user", text: buildCalloutContext({ agencyName: agency, now, tz, caller: lan, shifts: repo.upcomingShifts("cg_lan", now, 36) }) },
  { kind: "assistant", spoken: calloutGreeting(agency, lan), toolCalls: [] },
  { kind: "user", text: "Hi, yeah, I'm really sick, I can't make it in this morning." },
];
const tools = new ToolRegistry(calloutTools()).definitionsFor("callout");
const client = new Anthropic();
const rows: string[] = [];

for (const model of models) {
  const adapter = new AnthropicAdapter(client, { model, effort: "low", maxTokens: 2048, fallbacks: false });
  const ttft: number[] = [];
  const total: number[] = [];
  let premature = 0;
  let sample = "";
  for (let i = 0; i < runs; i++) {
    const t0 = Date.now();
    let first: number | null = null;
    let spoken = "";
    for await (const ev of adapter.streamTurn({ system: calloutSystemPrompt(agency), tools, items, signal: new AbortController().signal })) {
      if (ev.type === "text" && ev.delta) {
        first ??= Date.now() - t0;
        spoken += ev.delta;
      }
      if (ev.type === "done" && ev.assistant.toolCalls.some((c) => c.name === "report_callout")) premature++;
    }
    total.push(Date.now() - t0);
    if (first !== null) ttft.push(first);
    sample = spoken;
  }
  rows.push(`| ${model} | ${percentile(ttft, 50)} | ${percentile(ttft, 95)} | ${percentile(total, 50)} | ${premature}/${runs} | ${sample.replace(/\|/g, "/").slice(0, 120)} |`);
  console.log(rows.at(-1));
}

mkdirSync("reports", { recursive: true });
writeFileSync("reports/LLM_BENCHMARK.md", [
  "# LLM benchmark — call-out first turn",
  "",
  `Measured ${new Date().toISOString()} from this machine (network location affects numbers; re-run from the deployment region).`,
  `Runs per model: ${runs}. Effort: low. Premature = called report_callout before the caller confirmed (must be 0).`,
  "",
  "| Model | TTFT p50 ms | TTFT p95 ms | Full turn p50 ms | Premature tool calls | Sample reply |",
  "|---|---|---|---|---|---|",
  ...rows,
  "",
].join("\n"));
console.log("Wrote reports/LLM_BENCHMARK.md");
```

- [ ] **Step 2: Typecheck**

Run: `npm run typecheck`
Expected: clean.

- [ ] **Step 3: Get the user's go-ahead, then run (spends roughly $0.05–0.15)**

Ask the user: *"Run the model latency benchmark (3 models × 5 calls, about $0.10 of Anthropic usage)?"* Only after a yes:
Run: `npm run bench`
Expected: a table in `reports/LLM_BENCHMARK.md`. Present it and ask the user to choose `LLM_MODEL` (and optionally a cheaper model for candidate calls in Plan 2). Do not change the default without the user's decision.

- [ ] **Step 4: Commit**

```bash
git add scripts/bench-llm.ts reports/LLM_BENCHMARK.md
git commit -m "chore: LLM latency benchmark for the call-out first turn"
```

---

### Task 13: First real phone call (user participation required)

**Files:**
- Create: `scripts/latency-report.ts`, `reports/VOICE_PERFORMANCE.md`, `reports/CONVERSATION_TESTS.md`, `README.md` (development section)

**Interfaces:**
- Consumes: `openDb`, `Repo.latencyRows`, `latencySummary`, `loadConfig`.

- [ ] **Step 1: Write the latency report script**

`scripts/latency-report.ts`:
```ts
import "dotenv/config";
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { loadConfig } from "../src/config.js";
import { openDb } from "../src/domain/db.js";
import { Repo } from "../src/domain/repo.js";
import { latencySummary } from "../src/observability/metrics.js";

const config = loadConfig();
const s = latencySummary(new Repo(openDb(config.DB_PATH)).latencyRows());
const line = `| ${new Date().toISOString()} | ${config.LLM_MODEL} (${config.LLM_EFFORT}) | ${s.turns} | ${s.firstDeltaP50} | ${s.firstDeltaP95} | ${s.firstSendP50} | ${s.firstSendP95} |\n`;
mkdirSync("reports", { recursive: true });
if (!existsSync("reports/VOICE_PERFORMANCE.md")) {
  writeFileSync("reports/VOICE_PERFORMANCE.md", [
    "# Voice performance (measured on real calls)",
    "",
    "Server-side timing from ConversationRelay `prompt` (caller finished speaking, as detected by Twilio) to the first LLM token and to the first `text` frame sent back. Twilio STT/endpointing before `prompt` and TTS after `text` are not included; see Twilio Conversation Relay Insights for those.",
    "",
    "| Measured at | Model | Turns | First token p50 ms | p95 | First send p50 ms | p95 |",
    "|---|---|---|---|---|---|---|",
    "",
  ].join("\n"));
}
appendFileSync("reports/VOICE_PERFORMANCE.md", line);
console.log(line);
```

- [ ] **Step 2: Prerequisites the user must complete (Claude cannot do these)**

1. Twilio account created (phone verification), **upgraded** (promo code or top-up — user approves spending), and the *Predictive and Generative AI/ML Features Addendum* accepted (Console → Voice → Settings) so ConversationRelay works.
2. A US local number bought in the Console (first month free in US/CA) — user approves.
3. An ngrok account with a free static domain; `ngrok config add-authtoken …` done by the user.
4. `.env` created from `.env.example` with `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `PUBLIC_BASE_URL=https://<static-domain>`, `DEMO_CALLER_PHONE=<user's mobile in E.164>`, and Anthropic credentials (`ANTHROPIC_API_KEY` or `ant auth login`).

- [ ] **Step 3: Start the stack**

Run:
```bash
npm run seed
npm run dev
```
In another terminal:
```bash
ngrok http --url=<static-domain> 8080
```
In the Twilio Console → Phone Numbers → the number → Voice configuration: *A call comes in* → Webhook → `https://<static-domain>/twiml/inbound`, HTTP POST. Save.

- [ ] **Step 4: Place the first real call and verify**

The user calls the Twilio number from `DEMO_CALLER_PHONE`. Verify in order, noting each result in `reports/CONVERSATION_TESTS.md` (date, model, pass/fail, notes):
- Server log shows `inbound call` with `known: true`, then `relay websocket signature verified` with a `variant` value. **Record which variant (`wss` or `https`) Twilio signs**; if neither matched, set `VALIDATE_TWILIO_SIGNATURE=false` only temporarily, capture the header and URL in the log, and fix `validateWsUpgrade` before continuing.
- Greeting "Hi Lan, it's Covered…" is heard (test A1).
- Say "I'm sick, I can't make my shift" → agent confirms the shift by client and time, asks for yes → say "yes" → hears a bridge line and the honest logged message. `npm run sim`-style check: `GET /api/metrics/latency` shows turns; DB shows `sh_lan_1` open.
- Interrupt the agent mid-sentence (test A4) → it stops within about a second and answers the new sentence.
- Stay silent after a question (test A11) → reprompt, then goodbye and hang-up.
- Hang up; `/relay/ended` logs `SessionStatus`.

- [ ] **Step 5: Record latency**

Run: `npm run report:latency`
Expected: a new row in `reports/VOICE_PERFORMANCE.md`. Report the numbers to the user as measured, without rounding them into claims.

- [ ] **Step 6: Write the development section of the README**

`README.md`:
```markdown
# Covered

One call. Shift covered. A phone line for home-care agencies: when a caregiver calls in sick, Covered (Twilio ConversationRelay + Claude) handles the call-out.

> Status: Plan 1 (foundation and first real call). Outbound replacement calls arrive in Plan 2.

## Run locally

1. Node 22.13+ and an ngrok static domain.
2. `cp .env.example .env` and fill in Twilio, Anthropic and `PUBLIC_BASE_URL`.
3. `npm install && npm run seed && npm run dev`
4. `ngrok http --url=<your-domain> 8080`
5. Point your Twilio number's voice webhook to `https://<your-domain>/twiml/inbound` (POST).
6. Call the number from the phone in `DEMO_CALLER_PHONE`.

Text-only iteration without phone minutes: `npm run sim`.
Tests: `npm test` · Types: `npm run typecheck` · Latency report: `npm run report:latency`.
```

- [ ] **Step 7: Commit**

```bash
git add scripts/latency-report.ts reports README.md
git commit -m "docs: first real call results, latency report and dev README"
```

---

## Definition of done for Plan 1

- `npm test` and `npm run typecheck` pass.
- A real call from the user's phone completes A1, A4 and A11 with results written to `reports/CONVERSATION_TESTS.md`.
- `reports/VOICE_PERFORMANCE.md` has at least one measured row; `reports/LLM_BENCHMARK.md` exists and the user has chosen the model.
- The WebSocket signature variant is known and enforcement is on.
