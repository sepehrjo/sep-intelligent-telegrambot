-- Conversation history, keyed by Telegram chat_id (stable forever, unlike
-- the website's per-request random session_id).
CREATE TABLE IF NOT EXISTS messages (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id    TEXT    NOT NULL,
  role       TEXT    NOT NULL CHECK(role IN ('user', 'assistant')),
  content    TEXT    NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_chat ON messages(chat_id);
CREATE INDEX IF NOT EXISTS idx_messages_created ON messages(created_at);

-- One row per Telegram user, updated as we learn things about them.
-- Replaces the website's regex-heuristic "collectedData" with a persisted
-- version that survives across sessions (since Telegram chat_id is permanent).
CREATE TABLE IF NOT EXISTS leads (
  chat_id      TEXT PRIMARY KEY,
  username     TEXT,
  name         TEXT,
  company      TEXT,
  project      TEXT,
  budget       TEXT,
  language     TEXT,
  notified     INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
