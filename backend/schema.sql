CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  preferences TEXT NOT NULL DEFAULT '{}'
) STRICT;

CREATE TABLE conversations (
  owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  title TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('Gemini', 'ChatGPT')),
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (owner, id)
) STRICT;
CREATE INDEX conversations_recent ON conversations(owner, updatedAt DESC, id);

CREATE TABLE messages (
  sequence INTEGER PRIMARY KEY,
  owner TEXT NOT NULL,
  conversation TEXT NOT NULL,
  id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  text TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  UNIQUE (owner, conversation, id),
  FOREIGN KEY (owner, conversation) REFERENCES conversations(owner, id) ON DELETE CASCADE
) STRICT;
CREATE INDEX messages_conversation_order ON messages(owner, conversation, sequence);

CREATE TABLE provider_limits (
  provider TEXT PRIMARY KEY,
  perMinute INTEGER NOT NULL,
  daily INTEGER NOT NULL,
  monthly INTEGER NOT NULL,
  globalMonthly INTEGER NOT NULL
) STRICT;
INSERT INTO provider_limits VALUES ('Gemini', 5, 25, 250, 1000), ('ChatGPT', 5, 25, 250, 1000);

CREATE TABLE usage (
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL,
  provider TEXT NOT NULL REFERENCES provider_limits(provider),
  timestamp TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('disabled', 'reserved', 'success', 'error')),
  tokens INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX usage_subject_period ON usage(subject, provider, timestamp);
CREATE INDEX usage_provider_period ON usage(provider, timestamp);

CREATE TABLE request_limits (
  subject TEXT PRIMARY KEY,
  minute INTEGER NOT NULL,
  requests INTEGER NOT NULL
) STRICT;
