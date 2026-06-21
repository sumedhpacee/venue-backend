-- Migration: Fix match_merge_requests foreign key
-- The original group_id FK pointed to the groups table, which only covers
-- squad groups. Chat-only groups (created via chat/new) live in conversations.
-- 
-- Solution: store the conversation_id instead of group_id.
-- Every group (squad or chat) has exactly one linked conversation.
-- We drop the old FK column and add a conversation_id column.

-- 1. Drop the broken FK constraint + column
ALTER TABLE match_merge_requests
  DROP COLUMN IF EXISTS group_id;

-- 2. Add conversation_id referencing conversations (covers both group types)
ALTER TABLE match_merge_requests
  ADD COLUMN IF NOT EXISTS conversation_id UUID REFERENCES conversations(id) ON DELETE CASCADE;

-- 3. Add group_name text column so we can store the name without a JOIN
ALTER TABLE match_merge_requests
  ADD COLUMN IF NOT EXISTS group_name TEXT;

-- 4. Rebuild the unique constraint on the new column
DROP INDEX IF EXISTS match_merge_requests_match_id_group_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS uq_merge_request_conv
  ON match_merge_requests(match_id, conversation_id);
