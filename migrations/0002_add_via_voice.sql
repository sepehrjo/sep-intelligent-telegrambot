-- Added after initial deploy; tracks whether a turn was voice-based.
ALTER TABLE messages ADD COLUMN via_voice INTEGER NOT NULL DEFAULT 0;
