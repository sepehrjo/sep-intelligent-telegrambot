-- Lets a user pin a specific reply language via /language, overriding
-- per-message auto-detect. NULL means "keep auto-detecting".
ALTER TABLE leads ADD COLUMN language_pref TEXT;
