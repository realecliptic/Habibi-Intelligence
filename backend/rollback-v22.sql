-- Returns a schema 22 database to schema 21. Only the cards of place searches and the request counts are removed.
BEGIN IMMEDIATE;
DROP TABLE place_replies;
DROP TABLE place_usage;
PRAGMA user_version = 21;
COMMIT;
