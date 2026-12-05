ALTER TABLE google_sessions ADD COLUMN google_authenticated_at INTEGER
  CHECK (google_authenticated_at > 0);
ALTER TABLE google_sessions ADD COLUMN google_authentication_strength TEXT
  CHECK (google_authentication_strength IN ('mfa', 'hardware_key', 'software_key', 'phone', 'password'));
