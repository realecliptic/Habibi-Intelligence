ALTER TABLE messages ADD COLUMN imagePrompt INTEGER NOT NULL DEFAULT 0 CHECK (imagePrompt IN (0, 1));
ALTER TABLE usage ADD COLUMN estimatedNeurons INTEGER NOT NULL DEFAULT 0 CHECK (estimatedNeurons >= 0);
ALTER TABLE usage ADD COLUMN workspace TEXT NOT NULL DEFAULT 'personal' CHECK (workspace IN ('personal', 'guest'));
UPDATE usage SET estimatedNeurons = 200 WHERE provider = 'Gemma' AND timestamp >= date('now') AND status <> 'disabled';
INSERT INTO provider_limits(provider, perMinute, daily, monthly, globalMonthly) VALUES ('FLUX.1 Schnell', 2, 100, 3100, 3100);

CREATE TABLE flux_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  personal INTEGER NOT NULL CHECK (personal IN (0, 1)),
  guest INTEGER NOT NULL CHECK (guest IN (0, 1)),
  daily INTEGER NOT NULL CHECK (daily BETWEEN 0 AND 100),
  guestDaily INTEGER NOT NULL CHECK (guestDaily BETWEEN 0 AND 100),
  sharedDaily INTEGER NOT NULL CHECK (sharedDaily BETWEEN 0 AND 100)
) STRICT;
INSERT INTO flux_settings VALUES (1, 1, 0, 5, 5, 30);

CREATE TABLE generated_images (
  owner TEXT NOT NULL,
  conversation TEXT NOT NULL,
  message TEXT NOT NULL,
  prompt TEXT,
  width INTEGER NOT NULL CHECK (width BETWEEN 1 AND 2048),
  height INTEGER NOT NULL CHECK (height BETWEEN 1 AND 2048),
  bytes BLOB NOT NULL CHECK (length(bytes) BETWEEN 16 AND 2097152),
  PRIMARY KEY (owner, conversation, message),
  FOREIGN KEY (owner, conversation, message) REFERENCES messages(owner, conversation, id) ON DELETE CASCADE
) STRICT;
