-- Module: Notifications
-- Dependency: 002_users

-- ─────────────────────────────────────────────
-- 1. notifications — persistent in-app notifications
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS notifications (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type            VARCHAR(30)  NOT NULL,
  title           TEXT         NOT NULL,
  message         TEXT         NOT NULL,
  meta            TEXT,
  is_read         BOOLEAN      NOT NULL DEFAULT FALSE,
  action_status   VARCHAR(20)  DEFAULT NULL,

  -- Reference fields for actionable notifications
  reference_id    UUID,
  reference_type  VARCHAR(30),
  actor_id        UUID         REFERENCES users(id) ON DELETE SET NULL,

  created_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_notifications_user
  ON notifications(user_id);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON notifications(user_id, is_read)
  WHERE is_read = FALSE;

CREATE INDEX IF NOT EXISTS idx_notifications_created
  ON notifications(user_id, created_at DESC);
