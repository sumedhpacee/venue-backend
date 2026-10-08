-- Module: Group Invite Links
-- Dependency: 006_chat, 012_chat_group_meta
--
-- Stores invite tokens for group conversations.
-- A single group can have multiple tokens — old ones are deactivated,
-- new ones are generated. This enables revoke-without-destroying-the-group.
--
-- Columns:
--   token        — short random URL-safe string (16 chars), publicly shareable
--   is_active    — false = revoked
--   expires_at   — NULL = never expires; set for match-linked groups
--   max_uses     — NULL = unlimited; set to cap how many can join via this link
--   use_count    — incremented atomically on each successful join

CREATE TABLE IF NOT EXISTS group_invite_links (
  id               UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id  UUID         NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  token            TEXT         NOT NULL UNIQUE,
  created_by       UUID         REFERENCES users(id) ON DELETE SET NULL,
  is_active        BOOLEAN      NOT NULL DEFAULT TRUE,
  expires_at       TIMESTAMP WITH TIME ZONE DEFAULT NULL,
  max_uses         INTEGER      DEFAULT NULL,
  use_count        INTEGER      NOT NULL DEFAULT 0,
  created_at       TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invite_links_token            ON group_invite_links(token);
CREATE INDEX IF NOT EXISTS idx_invite_links_conversation     ON group_invite_links(conversation_id);
CREATE INDEX IF NOT EXISTS idx_invite_links_active           ON group_invite_links(conversation_id, is_active)
  WHERE is_active = TRUE;
