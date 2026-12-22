CREATE TABLE google_protection (
  owner TEXT PRIMARY KEY REFERENCES google_accounts(owner) ON DELETE CASCADE,
  workspace_account INTEGER CHECK (workspace_account IN (0, 1)),
  sign_in_after INTEGER NOT NULL DEFAULT 0,
  restriction TEXT CHECK (restriction IN ('hijacking', 'disabled')),
  state_changed INTEGER NOT NULL DEFAULT 0,
  password_advice INTEGER,
  review_at INTEGER
) STRICT;

CREATE TABLE risc_events (
  token_id TEXT NOT NULL,
  type TEXT NOT NULL,
  issued INTEGER NOT NULL,
  received INTEGER NOT NULL,
  owner TEXT REFERENCES google_accounts(owner) ON DELETE SET NULL,
  outcome TEXT NOT NULL,
  PRIMARY KEY (token_id, type)
) STRICT;
CREATE INDEX risc_events_received ON risc_events(received);
CREATE INDEX risc_events_owner ON risc_events(owner);

CREATE TABLE risc_health (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  client_id TEXT,
  last_test INTEGER,
  last_event INTEGER,
  rejected INTEGER NOT NULL DEFAULT 0,
  last_rejected INTEGER,
  last_rejection TEXT
) STRICT;
INSERT INTO risc_health(id) VALUES (1);

CREATE TABLE ended_sessions (
  token_hash TEXT PRIMARY KEY,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX ended_sessions_expiry ON ended_sessions(expires);
