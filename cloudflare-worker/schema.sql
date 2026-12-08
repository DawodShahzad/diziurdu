-- Cloudflare D1 Schema for Dizi Urdu Hybrid Backend
-- Designed for minimal row writes (Free Tier: 5M reads/day, 100k writes/day, 5 GB storage)
-- Every user record is strictly keyed by the verified Firebase UID (`uid`).

CREATE TABLE IF NOT EXISTS users (
  uid TEXT PRIMARY KEY,
  email TEXT,
  display_name TEXT,
  handle TEXT,
  gender TEXT,
  avatar_url TEXT,
  whatsapp TEXT,
  profile_lock_enabled INTEGER NOT NULL DEFAULT 0,
  profile_lock_hash TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_handle_lower
  ON users (LOWER(handle));

-- Per-episode watch progress + piggybacked `watched_seconds` counter for zero-extra-write Top 10 ranking
CREATE TABLE IF NOT EXISTS user_progress (
  uid TEXT NOT NULL,
  show_id TEXT NOT NULL,
  episode_key TEXT NOT NULL,
  show_title TEXT,
  season_number INTEGER,
  episode_number INTEGER,
  episode_id TEXT,
  episode_title TEXT,
  video_url TEXT,
  video_source_type TEXT,
  thumbnail_url TEXT,
  current_time REAL NOT NULL DEFAULT 0,
  raw_video_time REAL NOT NULL DEFAULT 0,
  duration REAL NOT NULL DEFAULT 0,
  progress_percent INTEGER NOT NULL DEFAULT 0,
  completed INTEGER NOT NULL DEFAULT 0,
  is_next_episode_prompt INTEGER NOT NULL DEFAULT 0,
  watched_seconds REAL NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (uid, show_id, episode_key)
);

-- Covering index for 15-minute cached Top 10 watch-time & 24-hour Trending queries
CREATE INDEX IF NOT EXISTS idx_user_progress_top10
  ON user_progress (updated_at, show_id, watched_seconds);

-- Fast per-user hydration ordered by most recently watched
CREATE INDEX IF NOT EXISTS idx_user_progress_uid
  ON user_progress (uid, updated_at DESC);

CREATE TABLE IF NOT EXISTS user_watchlist (
  uid TEXT NOT NULL,
  show_id TEXT NOT NULL,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (uid, show_id)
);

CREATE TABLE IF NOT EXISTS user_likes (
  uid TEXT NOT NULL,
  show_id TEXT NOT NULL,
  liked_at INTEGER NOT NULL,
  PRIMARY KEY (uid, show_id)
);

-- 4-Digit Email OTP Verifications (Sign-Up & Profile PIN Reset)
CREATE TABLE IF NOT EXISTS otp_verifications (
  email TEXT NOT NULL,
  purpose TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_sent_at INTEGER NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (email, purpose)
);

-- Versioned Admin Catalog slices (shows, feeds, categories, notifications, settings)
CREATE TABLE IF NOT EXISTS catalog_state (
  slice TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS catalog_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO catalog_meta (id, version, updated_at) VALUES (1, 1, 0);

-- TV Cross-Device Pairing Sessions (10-minute short-lived codes)
CREATE TABLE IF NOT EXISTS tv_pair_sessions (
  code TEXT PRIMARY KEY,
  secret TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  approved_at INTEGER,
  tv_session_token TEXT,
  uid TEXT,
  email TEXT,
  name TEXT,
  picture TEXT
);

CREATE INDEX IF NOT EXISTS idx_tv_pair_sessions_expires_at
  ON tv_pair_sessions (expires_at);

-- Long-lived TV Sessions (stores ONLY SHA-256 hash of session token, never raw token)
CREATE TABLE IF NOT EXISTS tv_sessions (
  token_hash TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  email TEXT NOT NULL,
  name TEXT,
  picture TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tv_sessions_uid
  ON tv_sessions (uid);

-- Persistent rate-limit & PIN lockout counters
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL,
  locked_until INTEGER NOT NULL DEFAULT 0
);

