-- Module: Chat (DM uniqueness fix)
-- Dependency: 006_chat
--
-- getOrCreateDmConversation was a plain check-then-act (SELECT existing DM,
-- INSERT if none) with no DB-level guarantee behind it — nothing prevented
-- two DM conversations from existing between the same pair of users.
-- Participants live in a separate junction table (conversation_participants),
-- so a direct UNIQUE constraint on `conversations` needs an explicit pair
-- column to constrain — same shape already used for player_connections in
-- this schema: two canonically-ordered user_id columns (smaller UUID first,
-- matching the [a, b].sort() convention already used in discover.service.js's
-- createConnection), unique only for type = 'dm' (group conversations don't
-- have a "pair").
--
-- Backfill approach for any pre-existing DM conversations: for each pair of
-- users that already has more than one DM conversation, only the oldest
-- (earliest created_at, tie-broken by id) gets its pair columns populated —
-- that's the one the unique index will apply to. Any other pre-existing
-- duplicate is left alone (pair columns stay NULL, exempt from the unique
-- index, since merging their message histories is a separate, larger,
-- destructive operation this migration doesn't attempt). Going forward, no
-- new duplicates can be created.

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS dm_user1_id UUID REFERENCES users(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS dm_user2_id UUID REFERENCES users(id) ON DELETE CASCADE;

WITH dm_pairs AS (
  SELECT
    cp.conversation_id,
    LEAST(cp.user_id, cp2.user_id)    AS u1,
    GREATEST(cp.user_id, cp2.user_id) AS u2
  FROM conversation_participants cp
  JOIN conversation_participants cp2
    ON cp2.conversation_id = cp.conversation_id AND cp2.user_id > cp.user_id
  JOIN conversations c ON c.id = cp.conversation_id AND c.type = 'dm'
  -- Only conversations with exactly 2 participants qualify as a "pair" DM.
  WHERE (
    SELECT COUNT(*) FROM conversation_participants cp3
    WHERE cp3.conversation_id = cp.conversation_id
  ) = 2
),
canonical AS (
  -- Pick one conversation per (u1, u2) pair to own the pair columns: the
  -- oldest, tie-broken by id for determinism if created_at ties exactly.
  SELECT DISTINCT ON (dp.u1, dp.u2)
    dp.conversation_id, dp.u1, dp.u2
  FROM dm_pairs dp
  JOIN conversations c ON c.id = dp.conversation_id
  ORDER BY dp.u1, dp.u2, c.created_at ASC, c.id ASC
)
UPDATE conversations c
SET dm_user1_id = canonical.u1, dm_user2_id = canonical.u2
FROM canonical
WHERE c.id = canonical.conversation_id
  AND c.dm_user1_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_dm_pair_unique
  ON conversations (dm_user1_id, dm_user2_id)
  WHERE type = 'dm';
