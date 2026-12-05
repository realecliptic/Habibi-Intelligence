CREATE TABLE google_allowlist (
  email TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
  status TEXT NOT NULL CHECK (status IN ('approved', 'suspended')),
  code_hash TEXT,
  code_expires INTEGER,
  CHECK ((code_hash IS NULL) = (code_expires IS NULL))
) STRICT;

CREATE TABLE google_accounts (
  owner TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  subject TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL REFERENCES google_allowlist(email),
  display_name TEXT NOT NULL,
  picture TEXT,
  created_at INTEGER NOT NULL,
  last_sign_in INTEGER NOT NULL
) STRICT;

CREATE TABLE google_sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT UNIQUE NOT NULL,
  owner TEXT NOT NULL REFERENCES google_accounts(owner) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX google_sessions_owner ON google_sessions(owner, created_at);
CREATE INDEX google_sessions_expiry ON google_sessions(expires);

CREATE TABLE google_challenges (
  nonce_hash TEXT PRIMARY KEY,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX google_challenges_expiry ON google_challenges(expires);

CREATE TABLE account_provider_limits (
  owner TEXT NOT NULL REFERENCES google_accounts(owner) ON DELETE CASCADE,
  provider TEXT NOT NULL REFERENCES provider_limits(provider),
  daily INTEGER NOT NULL CHECK (daily >= 0),
  monthly INTEGER NOT NULL CHECK (monthly >= daily),
  PRIMARY KEY (owner, provider)
) STRICT;

ALTER TABLE usage ADD COLUMN model TEXT;
ALTER TABLE usage ADD COLUMN tokens_known INTEGER NOT NULL DEFAULT 0 CHECK (tokens_known IN (0, 1));
