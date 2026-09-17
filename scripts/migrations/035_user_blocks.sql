-- Module: User Blocks (Phase P11.2)
-- Dependency: 002_users
--
-- Minimal safety foundation for P2P Play Calls — NOT a full moderation
-- system. No report/appeal/admin-review flow exists yet (see the P11.1
-- audit §9/§12): this table only ever answers "has A blocked B" and gates
-- Play Call creation/acceptance and P2P-originated DM creation on it.

CREATE TABLE IF NOT EXISTS user_blocks (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  blocker_id UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT user_blocks_not_self CHECK (blocker_id <> blocked_id),
  UNIQUE (blocker_id, blocked_id)
);

-- Blocking is intentionally one-directional (A blocking B does not imply B
-- has blocked A) — every consumer of this table must check both
-- directions explicitly (see playCalls.service.js's isBlockedEitherDirection).
CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked ON user_blocks(blocked_id);
