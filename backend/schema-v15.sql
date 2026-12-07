CREATE TABLE web_search_limits (
  bucket TEXT PRIMARY KEY,
  period TEXT NOT NULL,
  requests INTEGER NOT NULL CHECK (requests > 0)
) STRICT;
