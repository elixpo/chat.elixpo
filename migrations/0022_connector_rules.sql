-- What a person decided about single tools of an app, as {"tool name": "ask" | "off"}.
ALTER TABLE connectors ADD COLUMN rules TEXT NOT NULL DEFAULT '{}';
-- Set when the app no longer accepts our key, until it is connected again.
ALTER TABLE connectors ADD COLUMN broken INTEGER NOT NULL DEFAULT 0;
