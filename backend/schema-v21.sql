CREATE TABLE calendar_connections (
  owner TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  level TEXT NOT NULL CHECK (level IN ('read', 'edit')),
  email TEXT NOT NULL,
  time_zone TEXT NOT NULL,
  -- Encrypted. NULL means Google no longer accepts it and the member has to connect again.
  refresh_token TEXT,
  settings TEXT NOT NULL CHECK (json_valid(settings)),
  connected_at INTEGER NOT NULL,
  last_sync TEXT
) STRICT;

CREATE TABLE calendar_oauth (
  state_hash TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  session TEXT NOT NULL REFERENCES google_sessions(id) ON DELETE CASCADE,
  verifier TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('read', 'edit')),
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX calendar_oauth_owner ON calendar_oauth(owner);

CREATE TABLE calendar_proposals (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  conversation TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('create', 'update', 'delete')),
  status TEXT NOT NULL CHECK (status IN ('choose', 'pending', 'executing', 'done', 'failed', 'unknown', 'cancelled')),
  revision INTEGER NOT NULL DEFAULT 1,
  data TEXT NOT NULL CHECK (json_valid(data)),
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  FOREIGN KEY (owner, conversation) REFERENCES conversations(owner, id) ON DELETE CASCADE
) STRICT;
CREATE INDEX calendar_proposals_owner ON calendar_proposals(owner, conversation);

-- Marks every reply that contains calendar information, so sharing can leave it out.
CREATE TABLE calendar_replies (
  owner TEXT NOT NULL,
  conversation TEXT NOT NULL,
  message TEXT NOT NULL,
  items TEXT NOT NULL CHECK (json_valid(items)),
  PRIMARY KEY (owner, conversation, message),
  FOREIGN KEY (owner, conversation, message) REFERENCES messages(owner, conversation, id) ON DELETE CASCADE
) STRICT;
