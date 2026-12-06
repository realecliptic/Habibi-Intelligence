CREATE TABLE conversation_shares (
  owner TEXT NOT NULL,
  conversation TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'off' CHECK (mode IN ('off', 'restricted', 'anyone')),
  linkSeed TEXT,
  linkHash TEXT UNIQUE,
  allowKey INTEGER NOT NULL DEFAULT 0 CHECK (allowKey IN (0, 1)),
  PRIMARY KEY (owner, conversation),
  FOREIGN KEY (owner, conversation) REFERENCES conversations(owner, id) ON DELETE CASCADE
) STRICT;

CREATE TABLE conversation_collaborators (
  owner TEXT NOT NULL,
  conversation TEXT NOT NULL,
  email TEXT NOT NULL REFERENCES google_allowlist(email) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('viewer', 'editor')),
  requestLimit INTEGER CHECK (requestLimit BETWEEN 0 AND 10000),
  PRIMARY KEY (owner, conversation, email),
  FOREIGN KEY (owner, conversation) REFERENCES conversation_shares(owner, conversation) ON DELETE CASCADE
) STRICT;
CREATE INDEX conversation_collaborators_member ON conversation_collaborators(email);

CREATE TABLE collaborator_usage (
  owner TEXT NOT NULL,
  conversation TEXT NOT NULL,
  actor TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  requests INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (owner, conversation, actor),
  FOREIGN KEY (owner, conversation) REFERENCES conversation_shares(owner, conversation) ON DELETE CASCADE
) STRICT;

ALTER TABLE messages ADD COLUMN author TEXT REFERENCES accounts(id) ON DELETE SET NULL;
ALTER TABLE messages ADD COLUMN authorRole TEXT NOT NULL DEFAULT 'owner' CHECK (authorRole IN ('owner', 'editor'));
ALTER TABLE messages ADD COLUMN attachments TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(attachments));
