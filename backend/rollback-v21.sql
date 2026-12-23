-- Returns a schema 21 database to schema 20. Only Google Calendar connections, change previews and event cards are removed.
-- Members' permissions stay listed in their Google Account until they remove them there, so disconnect first where possible.
BEGIN IMMEDIATE;
DROP TABLE calendar_replies;
DROP TABLE calendar_proposals;
DROP TABLE calendar_oauth;
DROP TABLE calendar_connections;
PRAGMA user_version = 20;
COMMIT;
