CREATE TABLE upload_tickets (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  auth_version INTEGER NOT NULL,
  base_version INTEGER NOT NULL,
  filename TEXT NOT NULL,
  pathname TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0 CHECK(used IN (0,1))
);
CREATE INDEX upload_expiry ON upload_tickets(expires_at);
