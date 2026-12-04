CREATE TABLE conversations_v2 (
  owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  title TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('Gemma', 'Gemini', 'ChatGPT')),
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (owner, id)
) STRICT;
INSERT INTO conversations_v2 SELECT owner, id, title, provider, updatedAt FROM conversations;
DROP TABLE conversations;
ALTER TABLE conversations_v2 RENAME TO conversations;
CREATE INDEX conversations_recent ON conversations(owner, updatedAt DESC, id);
INSERT INTO provider_limits VALUES ('Gemma', 3, 20, 200, 1000);

CREATE TABLE generations (
  owner TEXT NOT NULL,
  conversation TEXT NOT NULL,
  prompt TEXT NOT NULL,
  reply TEXT NOT NULL,
  started INTEGER NOT NULL,
  completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
  PRIMARY KEY (owner, conversation, prompt),
  FOREIGN KEY (owner, conversation, prompt) REFERENCES messages(owner, conversation, id) ON DELETE CASCADE
) STRICT;
CREATE UNIQUE INDEX generation_per_chat ON generations(owner, conversation) WHERE completed = 0;
