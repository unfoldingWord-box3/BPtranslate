-- 0091: Help panel searches that found nothing (issue #547).
--
-- One row per search of the in-app guide that matched no article, so admins
-- and the guide's authors can see which topics are missing. Only the searched
-- words are kept: never who searched, and never Ask AI text. Rows are deleted
-- after 90 days by the daily cron (api/src/help/helpMisses.ts), and reads
-- ignore anything older.
--
-- query       normalized search text (trimmed, single spaces, lowercase), at most 100 characters
-- lang        language of the guide that was searched
-- created_at  unix seconds
--
-- Additive only.

CREATE TABLE IF NOT EXISTS help_search_misses (
  id          INTEGER PRIMARY KEY,
  query       TEXT    NOT NULL,
  lang        TEXT    NOT NULL,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_help_search_misses_created ON help_search_misses (created_at);
