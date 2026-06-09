-- Module: Groups ↔ Chat link
-- Dependency: 006_chat (conversations), 008_matches (groups)
-- Adds: conversations.group_id so each squad has one linked group chat.

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS group_id UUID REFERENCES groups(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_conversations_group ON conversations(group_id);
