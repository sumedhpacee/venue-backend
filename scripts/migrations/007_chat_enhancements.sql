-- Module: Chat Enhancements
-- Dependency: 006_chat
-- Adds: group metadata columns on conversations, read_receipts table

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS name         TEXT,
  ADD COLUMN IF NOT EXISTS avatar_color TEXT DEFAULT '#6366f1',
  ADD COLUMN IF NOT EXISTS match_id     UUID;

-- read_receipts tracks the last time each user read each conversation,
-- enabling unread message count computation.
CREATE TABLE IF NOT EXISTS read_receipts (
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id)         ON DELETE CASCADE,
  last_read_at    TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  PRIMARY KEY (conversation_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_read_receipts_user
  ON read_receipts(user_id);
