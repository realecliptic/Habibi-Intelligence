CREATE TABLE conversations_v11 (
  owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  title TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('Gemma', 'Gemini', 'ChatGPT', 'Claude')),
  updatedAt TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
  PRIMARY KEY (owner, id)
) STRICT;
INSERT INTO conversations_v11 (owner, id, title, provider, updatedAt, pinned, archived)
  SELECT owner, id, title, provider, updatedAt, pinned, archived FROM conversations;
DROP TABLE conversations;
ALTER TABLE conversations_v11 RENAME TO conversations;
CREATE INDEX conversations_recent ON conversations(owner, updatedAt DESC, id);

INSERT INTO provider_limits (provider, perMinute, daily, monthly, globalMonthly)
  VALUES ('Claude', 5, 25, 250, 1000);

CREATE TABLE provider_credentials (
  owner TEXT NOT NULL REFERENCES google_accounts(owner) ON DELETE CASCADE,
  provider TEXT NOT NULL REFERENCES provider_limits(provider) CHECK (provider IN ('Gemini', 'ChatGPT', 'Claude')),
  encrypted_key TEXT NOT NULL,
  PRIMARY KEY (owner, provider)
) STRICT;
