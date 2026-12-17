CREATE TABLE IF NOT EXISTS links (
  id          TEXT PRIMARY KEY,
  deck_id     TEXT NOT NULL,
  viewer      TEXT NOT NULL,            -- email or name, printed in the watermark
  expires_at  INTEGER NOT NULL,         -- unix ms
  max_views   INTEGER NOT NULL DEFAULT 20,
  views       INTEGER NOT NULL DEFAULT 0,
  device_id   TEXT,                     -- bound on first open
  revoked     INTEGER NOT NULL DEFAULT 0,
  tripped     TEXT,                     -- reason, once DevTools/bot detected
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id          TEXT PRIMARY KEY,
  link_id     TEXT NOT NULL REFERENCES links(id),
  challenge   TEXT NOT NULL,
  verified    INTEGER NOT NULL DEFAULT 0,
  nonce       TEXT,                     -- rotates on every slide request
  last_at     INTEGER NOT NULL DEFAULT 0,
  tripped     TEXT,
  ip          TEXT,
  ua          TEXT,
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  at          INTEGER NOT NULL,
  link_id     TEXT,
  session_id  TEXT,
  kind        TEXT NOT NULL,            -- open, slide, trip, bot, blocked, revoke, reset
  detail      TEXT,
  ip          TEXT
);
CREATE INDEX IF NOT EXISTS events_link ON events(link_id, at);

CREATE TABLE IF NOT EXISTS unlocks (
  link_id TEXT PRIMARY KEY,
  used    INTEGER NOT NULL DEFAULT 0   -- self-service unlocks used after a trip (max 2)
);

-- Team links: shared by a whole team, any device or IP. Each browser is a "client".
CREATE TABLE IF NOT EXISTS team_links (
  link_id     TEXT PRIMARY KEY,
  client_max  INTEGER NOT NULL DEFAULT 6,     -- opens, PDF downloads and restores allowed per client
  max_clients INTEGER NOT NULL DEFAULT 25     -- distinct browsers that may use the link
);

CREATE TABLE IF NOT EXISTS clients (
  link_id   TEXT NOT NULL,
  device_id TEXT NOT NULL,
  first_at  INTEGER NOT NULL,
  opens     INTEGER NOT NULL DEFAULT 0,
  pdfs      INTEGER NOT NULL DEFAULT 0,
  unlocks   INTEGER NOT NULL DEFAULT 0,
  tripped   TEXT,
  PRIMARY KEY (link_id, device_id)
);

-- Open team access: team links whose viewers may select, copy, print and scrape the page,
-- with no viewer watermark and no DevTools blanking. For trusted internal team members only.
-- Link auth, expiry, revoke, logging, rate limits and per-device limits still apply.
CREATE TABLE IF NOT EXISTS open_links (
  link_id    TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
