CREATE TABLE IF NOT EXISTS sandboxes (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('demo','judge','agency')),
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
  active INTEGER NOT NULL DEFAULT 1,
  gender TEXT NOT NULL DEFAULT 'unspecified',
  languages TEXT NOT NULL DEFAULT '["en"]',
  allergies TEXT NOT NULL DEFAULT '[]',
  consent_at TEXT,
  consent_source TEXT,
  opted_out_at TEXT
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
  status TEXT NOT NULL CHECK (status IN ('CREATED','RANKING','DIALING','PENDING_APPROVAL','PARTIAL_PENDING','FILLED','ESCALATED','HANDED_OFF','CANCELLED','UNFILLED')),
  followup_preference TEXT CHECK (followup_preference IN ('stay','callback')),
  wave INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  filled_at TEXT,
  filled_by TEXT,
  rules_version INTEGER,
  held_for TEXT,
  held_until TEXT,
  booking_id TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS campaigns_one_open_per_shift
  ON campaigns(shift_id) WHERE status IN ('CREATED','RANKING','DIALING','PENDING_APPROVAL','PARTIAL_PENDING','ESCALATED');

CREATE TABLE IF NOT EXISTS attempts (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  caregiver_id TEXT NOT NULL REFERENCES caregivers(id),
  call_sid TEXT,
  wave INTEGER NOT NULL,
  rank INTEGER NOT NULL,
  rank_reasons TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL,
  decline_reason TEXT,
  played_by_ai INTEGER NOT NULL DEFAULT 0,
  amd_result TEXT,
  started_at TEXT,
  ended_at TEXT,
  -- Said yes while the shift was held for someone else (told "not needed for now"): re-offered if that hold ends unbooked.
  yes_while_held INTEGER NOT NULL DEFAULT 0,
  -- This call re-offers the shift to someone who said yes during an earlier hold.
  reoffer INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS partial_offers (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  caregiver_id TEXT NOT NULL REFERENCES caregivers(id),
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  status TEXT NOT NULL
);

-- A shift covered by two people: who does which hours. A shift one person covers has no rows here (shifts.assignee_id says who).
CREATE TABLE IF NOT EXISTS shift_parts (
  shift_id TEXT NOT NULL REFERENCES shifts(id),
  campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  caregiver_id TEXT NOT NULL REFERENCES caregivers(id),
  attempt_id TEXT NOT NULL REFERENCES attempts(id),
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  PRIMARY KEY (shift_id, caregiver_id)
);

CREATE TABLE IF NOT EXISTS calls (
  id TEXT PRIMARY KEY,
  sandbox_id TEXT NOT NULL REFERENCES sandboxes(id),
  call_sid TEXT UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('callout','candidate','scheduler','family','followup')),
  direction TEXT NOT NULL CHECK (direction IN ('inbound','outbound')),
  person_id TEXT,
  from_number TEXT,
  to_number TEXT,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  end_reason TEXT,
  attempt_id TEXT,
  followup_id INTEGER
);

CREATE TABLE IF NOT EXISTS turns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  call_id TEXT NOT NULL REFERENCES calls(id),
  idx INTEGER NOT NULL,
  user_text TEXT NOT NULL,
  spoken TEXT NOT NULL,
  interrupted INTEGER NOT NULL DEFAULT 0,
  synthetic INTEGER NOT NULL DEFAULT 0,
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
CREATE INDEX IF NOT EXISTS events_campaign ON events(campaign_id, id);

CREATE TABLE IF NOT EXISTS demo_bindings (
  phone TEXT PRIMARY KEY,
  sandbox_id TEXT NOT NULL,
  caregiver_id TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- Rules (spec §5.1, §7). Each version is a full snapshot: version N is every row with version = N.
CREATE TABLE IF NOT EXISTS rule_versions (
  sandbox_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  author TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (sandbox_id, version)
);

CREATE TABLE IF NOT EXISTS rules (
  id TEXT NOT NULL,
  sandbox_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('agency','client','caregiver')),
  subject_id TEXT,
  type TEXT NOT NULL,
  params TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (sandbox_id, version, id)
);

CREATE TABLE IF NOT EXISTS proposed_rules (
  id TEXT PRIMARY KEY,
  sandbox_id TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('decline','opt_out','intake')),
  caregiver_id TEXT,
  campaign_id TEXT,
  payload TEXT NOT NULL,
  sentence TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('proposed','confirmed','dismissed','applied')),
  created_at TEXT NOT NULL,
  decided_at TEXT,
  decided_by TEXT,
  applied_version INTEGER
);

-- One row per campaign: the facts snapshot, trace and ranking it started from (ruling R9).
CREATE TABLE IF NOT EXISTS decision_traces (
  campaign_id TEXT PRIMARY KEY,
  sandbox_id TEXT NOT NULL,
  rules_version INTEGER NOT NULL,
  facts TEXT NOT NULL,
  trace TEXT NOT NULL,
  ranking TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS credentials (
  caregiver_id TEXT NOT NULL,
  name TEXT NOT NULL,
  valid_until TEXT NOT NULL,
  PRIMARY KEY (caregiver_id, name)
);

CREATE TABLE IF NOT EXISTS client_contacts (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  relation TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS offers_ledger (
  caregiver_id TEXT NOT NULL,
  week TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (caregiver_id, week)
);

CREATE TABLE IF NOT EXISTS test_runs (
  id TEXT PRIMARY KEY,
  model TEXT NOT NULL,
  mode TEXT NOT NULL,
  started_at TEXT NOT NULL,
  pass INTEGER NOT NULL,
  total INTEGER NOT NULL,
  results TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS spend (
  sandbox_id TEXT NOT NULL DEFAULT '_unattributed',
  day TEXT NOT NULL,
  twilio_est REAL NOT NULL DEFAULT 0,
  llm_est REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (sandbox_id, day)
);
-- One row per (CallSid, callback event): replays of a Twilio webhook change nothing (spec §2.4).
CREATE TABLE IF NOT EXISTS twilio_events (
  call_sid TEXT NOT NULL,
  event TEXT NOT NULL,
  at TEXT NOT NULL,
  UNIQUE (call_sid, event)
);
-- Estimated spend per campaign, for the per-campaign cap (spec §2.7).
CREATE TABLE IF NOT EXISTS campaign_spend (
  campaign_id TEXT PRIMARY KEY,
  sandbox_id TEXT NOT NULL,
  twilio_est REAL NOT NULL DEFAULT 0,
  llm_est REAL NOT NULL DEFAULT 0
);
-- Calls owed after a decision, keyed by the event that planned them: consumed exactly once (spec §2.6).
CREATE TABLE IF NOT EXISTS followups (
  event_id INTEGER PRIMARY KEY,
  sandbox_id TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('family','callback','replacement','hold_released','scheduler')),
  to_id TEXT,
  to_name TEXT NOT NULL,
  line TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('planned','dialing','done','no_answer','skipped','expired','failed')),
  call_sid TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
-- At most one scheduler call per campaign, whichever escalation or partial offer planned it first.
CREATE UNIQUE INDEX IF NOT EXISTS followups_one_scheduler_call ON followups(campaign_id) WHERE kind = 'scheduler';

-- Plan 2b staff sign-in (spec §3.6, §4). Every row is keyed by its sandbox. Tokens are stored only as HMACs.
CREATE TABLE IF NOT EXISTS staff (
  id TEXT PRIMARY KEY,
  sandbox_id TEXT NOT NULL REFERENCES sandboxes(id),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  role TEXT NOT NULL CHECK (role IN ('owner','scheduler')),
  webauthn_user_id TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  disabled_at TEXT
);
CREATE INDEX IF NOT EXISTS staff_by_sandbox ON staff(sandbox_id);

CREATE TABLE IF NOT EXISTS passkeys (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL REFERENCES staff(id),
  sandbox_id TEXT NOT NULL REFERENCES sandboxes(id),
  public_key BLOB NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0,
  transports TEXT NOT NULL DEFAULT '[]',
  device_type TEXT NOT NULL CHECK (device_type IN ('singleDevice','multiDevice')),
  backed_up INTEGER NOT NULL CHECK (backed_up IN (0,1)),
  created_at TEXT NOT NULL,
  last_used_at TEXT
);
CREATE INDEX IF NOT EXISTS passkeys_by_staff ON passkeys(sandbox_id, staff_id);

CREATE TABLE IF NOT EXISTS staff_sessions (
  id_hash TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL REFERENCES staff(id),
  sandbox_id TEXT NOT NULL REFERENCES sandboxes(id),
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  ended_at TEXT
);

CREATE TABLE IF NOT EXISTS staff_invites (
  token_hash TEXT PRIMARY KEY,
  sandbox_id TEXT NOT NULL REFERENCES sandboxes(id),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  role TEXT NOT NULL CHECK (role IN ('owner','scheduler')),
  staff_id TEXT REFERENCES staff(id),
  created_by TEXT REFERENCES staff(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

-- Try it (spec 2026-12-12 §3.1): one row per judge run. The write key is stored only as an HMAC.
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  sandbox_id TEXT NOT NULL,
  campaign_id TEXT NOT NULL,
  write_key_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  -- call_in: the judge called the agency number as Lan (2026-12-18); nobody is called but AI-played caregivers.
  mode TEXT NOT NULL DEFAULT 'text' CHECK (mode IN ('text','phone','call_in')),
  phone_hash TEXT,
  ended_at TEXT,
  end_reason TEXT CHECK (end_reason IN ('finished','time_limit','spend_cap','dropped')),
  -- A phone run's call the carrier refused to place: its error (e.g. twilio_21216), never the number.
  dial_error TEXT,
  -- A call-in run's receipt code (six digits), said on the call: no text is ever sent. Its unique index is made in migrate().
  receipt_code TEXT
);
CREATE INDEX IF NOT EXISTS runs_ip ON runs(ip_hash, created_at);

-- Try it phone mode (spec 2026-12-13 §5): wrong access codes, by IP hash only, for the per-IP limit. Purged after 7 days.
CREATE TABLE IF NOT EXISTS tryit_phone_refusals (
  ip_hash TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tryit_phone_refusals_ip ON tryit_phone_refusals(ip_hash, at);
