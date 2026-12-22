-- Returns a schema 20 database to schema 19. Only Cross-Account Protection records are removed.
BEGIN IMMEDIATE;
DROP TABLE ended_sessions;
DROP TABLE risc_health;
DROP TABLE risc_events;
DROP TABLE google_protection;
PRAGMA user_version = 19;
COMMIT;
