CREATE TABLE notification_preferences (
  owner TEXT PRIMARY KEY REFERENCES google_accounts(owner) ON DELETE CASCADE,
  settings TEXT NOT NULL CHECK (json_valid(settings))
) STRICT;

CREATE TABLE push_devices (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES google_accounts(owner) ON DELETE CASCADE,
  session TEXT NOT NULL REFERENCES google_sessions(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  label TEXT NOT NULL,
  updated INTEGER NOT NULL,
  viewing TEXT,
  visible_until INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX push_devices_owner ON push_devices(owner);

CREATE TABLE push_deliveries (
  device TEXT NOT NULL REFERENCES push_devices(id) ON DELETE CASCADE,
  event TEXT NOT NULL,
  kind TEXT NOT NULL,
  path TEXT NOT NULL,
  created INTEGER NOT NULL,
  sent INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (device, event)
) STRICT;
CREATE INDEX push_pending ON push_deliveries(sent, created);

CREATE TABLE service_announcements (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('service', 'updates')),
  message TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 280),
  published INTEGER NOT NULL
) STRICT;
