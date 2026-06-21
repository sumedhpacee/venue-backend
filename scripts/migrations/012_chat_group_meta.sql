-- Module: Chat Group Metadata
-- Dependency: 007_chat_enhancements
--
-- Adds:
--   conversations.created_by  — UUID FK to users; owner/admin of the group.
--                               NULL for legacy rows and DMs.
--   conversations.group_id    — already exists in some envs, guard with IF NOT EXISTS.
--   conversations.updated_at  — tracks last metadata edit.
--
-- Also back-fills created_by for existing match-linked group conversations
-- using the match creator.

-- 1. created_by column
ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id) ON DELETE SET NULL;

-- 2. updated_at column
ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE;

-- 3. group_id (guard — may already exist from a previous migration in some envs)
ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS group_id UUID;

-- 4. Back-fill created_by for match-linked conversations from the match creator
UPDATE conversations c
SET created_by = m.creator_id
FROM matches m
WHERE c.match_id = m.id
  AND c.created_by IS NULL
  AND c.type = 'group';

-- 5. Index for fast owner lookups
CREATE INDEX IF NOT EXISTS idx_conversations_created_by
  ON conversations(created_by)
  WHERE created_by IS NOT NULL;
