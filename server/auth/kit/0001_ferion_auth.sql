-- @ferion/auth-server schema. Copy this file in as your app's FIRST D1 migration.
-- Tables are prefixed auth_ so they never clash with app tables.

CREATE TABLE IF NOT EXISTS auth_users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name          TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
  disabled      INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL,
  last_login_at INTEGER
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  id          TEXT PRIMARY KEY,           -- SHA-256 of the cookie token
  user_id     TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  user_agent  TEXT
);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id);

CREATE TABLE IF NOT EXISTS auth_invites (
  code        TEXT PRIMARY KEY,
  email       TEXT COLLATE NOCASE,        -- optional: lock invite to one address
  role        TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
  created_by  TEXT REFERENCES auth_users(id) ON DELETE SET NULL,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  used_by     TEXT REFERENCES auth_users(id) ON DELETE SET NULL,
  used_at     INTEGER
);

CREATE TABLE IF NOT EXISTS auth_password_resets (
  id          TEXT PRIMARY KEY,           -- SHA-256 of the reset token
  user_id     TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  used_at     INTEGER
);

CREATE TABLE IF NOT EXISTS auth_login_attempts (
  key         TEXT NOT NULL,              -- lower-cased email
  at          INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auth_login_attempts ON auth_login_attempts(key, at);
