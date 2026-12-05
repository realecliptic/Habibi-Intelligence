ALTER TABLE conversations ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1));
ALTER TABLE conversations ADD COLUMN archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1));
ALTER TABLE messages ADD COLUMN feedback TEXT CHECK (feedback IN ('up', 'down'));

CREATE TABLE chat_folders (
  owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  icon TEXT NOT NULL,
  PRIMARY KEY (owner, id)
) STRICT;

CREATE TABLE chat_folder_membership (
  owner TEXT NOT NULL,
  conversation TEXT NOT NULL,
  folder TEXT NOT NULL,
  PRIMARY KEY (owner, conversation),
  FOREIGN KEY (owner, conversation) REFERENCES conversations(owner, id) ON DELETE CASCADE,
  FOREIGN KEY (owner, folder) REFERENCES chat_folders(owner, id) ON DELETE CASCADE
) STRICT;
CREATE INDEX chat_folder_members ON chat_folder_membership(owner, folder);
