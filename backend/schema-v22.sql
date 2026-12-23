-- What a reply about places showed: the search and the identifiers of the places. Never a position or details from a source.
CREATE TABLE place_replies (
  owner TEXT NOT NULL,
  conversation TEXT NOT NULL,
  message TEXT NOT NULL,
  items TEXT NOT NULL CHECK (json_valid(items)),
  PRIMARY KEY (owner, conversation, message),
  FOREIGN KEY (owner, conversation, message) REFERENCES messages(owner, conversation, id) ON DELETE CASCADE
) STRICT;

-- Counts requests to Google, so the free allowance can't be passed.
CREATE TABLE place_usage (
  day TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('search', 'photo')),
  subject TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (day, kind, subject)
) STRICT, WITHOUT ROWID;
