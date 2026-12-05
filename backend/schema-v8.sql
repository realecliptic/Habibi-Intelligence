ALTER TABLE google_sessions ADD COLUMN mfa_pending INTEGER NOT NULL DEFAULT 0 CHECK (mfa_pending IN (0, 1));

CREATE TABLE account_two_factor (
  owner TEXT PRIMARY KEY REFERENCES google_accounts(owner) ON DELETE CASCADE,
  encrypted_secret TEXT NOT NULL,
  recovery_hashes TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  setup_session TEXT,
  setup_expires INTEGER,
  last_step INTEGER NOT NULL DEFAULT -1,
  CHECK ((enabled = 0 AND setup_session IS NOT NULL AND setup_expires IS NOT NULL) OR
         (enabled = 1 AND setup_session IS NULL AND setup_expires IS NULL))
) STRICT;
