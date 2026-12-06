CREATE TABLE conversation_summaries (
  owner TEXT NOT NULL,
  conversation TEXT NOT NULL,
  digest TEXT NOT NULL,
  text TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  PRIMARY KEY (owner, conversation),
  FOREIGN KEY (owner, conversation) REFERENCES conversations(owner, id) ON DELETE CASCADE
) STRICT;

CREATE TRIGGER conversation_summary_after_edit
AFTER UPDATE OF id, text ON messages
BEGIN
  DELETE FROM conversation_summaries WHERE owner = OLD.owner AND conversation = OLD.conversation;
END;

CREATE TRIGGER conversation_summary_after_delete
AFTER DELETE ON messages
BEGIN
  DELETE FROM conversation_summaries WHERE owner = OLD.owner AND conversation = OLD.conversation;
END;

CREATE TABLE memory_notes (
  owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  text TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  PRIMARY KEY (owner, id)
) STRICT;
