-- Module: Chat Enhancements
-- Dependency: 006_chat
-- Adds: read_receipts table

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
