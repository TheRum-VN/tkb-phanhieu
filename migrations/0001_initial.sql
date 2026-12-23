PRAGMA foreign_keys = ON;
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  role TEXT NOT NULL DEFAULT 'teacher' CHECK(role IN ('teacher','manager')),
  auth_version INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  csrf TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id),
  auth_version INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL
);
CREATE INDEX session_expiry ON sessions(expires_at);
CREATE TABLE versions (
  id INTEGER PRIMARY KEY,
  operation_id TEXT NOT NULL UNIQUE,
  filename TEXT NOT NULL,
  workbook_key TEXT NOT NULL UNIQUE,
  schedule TEXT NOT NULL,
  audit TEXT NOT NULL,
  created_at TEXT NOT NULL,
  author TEXT NOT NULL,
  description TEXT NOT NULL
);
CREATE TABLE proposals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  base_version INTEGER NOT NULL REFERENCES versions(id),
  author TEXT NOT NULL,
  reason TEXT NOT NULL,
  swaps TEXT NOT NULL,
  changes TEXT NOT NULL,
  audit TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','stale')),
  created_at TEXT NOT NULL,
  reviewer TEXT,
  review_note TEXT,
  reviewed_at TEXT,
  result_version INTEGER REFERENCES versions(id)
);
CREATE INDEX proposal_status ON proposals(status);
CREATE TABLE rate_limits (bucket TEXT NOT NULL, client TEXT NOT NULL, happened INTEGER NOT NULL);
CREATE INDEX rate_lookup ON rate_limits(bucket,client,happened);
