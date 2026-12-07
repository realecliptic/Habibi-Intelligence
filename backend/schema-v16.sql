CREATE TABLE generated_files (
  owner TEXT NOT NULL,
  conversation TEXT NOT NULL,
  message TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  format TEXT NOT NULL,
  recipe TEXT NOT NULL CHECK (json_valid(recipe)),
  bytes BLOB NOT NULL CHECK (length(bytes) BETWEEN 1 AND 2097152),
  PRIMARY KEY (owner, conversation, message, id),
  FOREIGN KEY (owner, conversation, message) REFERENCES messages(owner, conversation, id) ON DELETE CASCADE
) STRICT;
