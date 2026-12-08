CREATE TABLE web_search_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  accountDaily INTEGER NOT NULL CHECK (accountDaily BETWEEN 0 AND 100),
  workspaceDaily INTEGER NOT NULL CHECK (workspaceDaily BETWEEN 0 AND 100),
  workspaceMonthly INTEGER NOT NULL CHECK (workspaceMonthly BETWEEN 0 AND 3000)
) STRICT;

INSERT INTO web_search_settings VALUES (1, 5, 20, 300);
