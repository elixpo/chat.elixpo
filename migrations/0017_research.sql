-- One row per research plan. No reference to the chat: deleting a chat must not give back the day's report.
CREATE TABLE research_runs (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  question        TEXT NOT NULL,
  title           TEXT NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('planned', 'running', 'done', 'stopped', 'cancelled')),
  day             TEXT,                        -- the day it was started
  ceiling         INTEGER NOT NULL DEFAULT 0,  -- credits it may never pass
  spent           INTEGER NOT NULL DEFAULT 0,
  created_at      INTEGER NOT NULL
);
CREATE INDEX idx_research_user_day ON research_runs(user_id, day);
