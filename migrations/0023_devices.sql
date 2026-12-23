-- Terminals that are signed in with a person's account. Only the hash of a token is kept.
CREATE TABLE devices (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  name       TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  held       INTEGER NOT NULL DEFAULT 0,  -- credits set aside for calls that are running
  held_at    INTEGER NOT NULL DEFAULT 0,  -- when some were last set aside; old ones no longer count
  created_at INTEGER NOT NULL,
  used_at    INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_devices_user ON devices(user_id);

-- Sign-ins that wait for a person to confirm the code on the website.
CREATE TABLE device_codes (
  code_hash  TEXT PRIMARY KEY,             -- of the code the terminal keeps to itself
  user_code  TEXT NOT NULL UNIQUE,         -- the one a person reads and confirms
  name       TEXT NOT NULL,
  state      TEXT NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'allowed', 'denied')),
  user_id    TEXT,
  interval_s INTEGER NOT NULL,
  polled_at  INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_device_codes_expires ON device_codes(expires_at);
