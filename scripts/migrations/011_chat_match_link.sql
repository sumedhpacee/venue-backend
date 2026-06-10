-- Module: Chat <-> Match link
-- Dependency: 006_chat, 007_chat_enhancements, 008_matches
--
-- Every match created from this migration onward will have exactly one
-- companion `conversations` row (type='group') whose `match_id` points back
-- to the match. The partial unique index below enforces that one-to-one
-- relationship at the DB level so we cannot accidentally create two chats
-- for the same match.
--
-- Pre-existing conversations whose `match_id` is NULL (DMs, and any legacy
-- ad-hoc group chats) are unaffected by this index.

CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_match_unique
  ON conversations(match_id)
  WHERE match_id IS NOT NULL;
