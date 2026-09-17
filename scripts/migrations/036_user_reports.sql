-- Module: User Reports (Phase P11.8)
-- Dependency: 002_users
--
-- Minimal report foundation — deliberately NOT a moderation/admin system.
-- No status-management endpoint, no admin dashboard, no appeal flow exist
-- yet (see the P11.8 final report's own non-goals). Every report is
-- created 'open' and stays that way until a future phase adds the tooling
-- to actually review it. Reporting and blocking are separate actions —
-- creating a report never touches user_blocks.

CREATE TABLE IF NOT EXISTS user_reports (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id       UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reported_user_id  UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason            TEXT        NOT NULL
                        CHECK (reason IN ('harassment', 'spam', 'inappropriate_behavior', 'impersonation', 'scam', 'other')),
  details           TEXT        CHECK (details IS NULL OR char_length(details) <= 1000),
  -- What the reporter was looking at when they reported — informational
  -- only, never used to pull in private message contents or anything
  -- beyond a type + the id of the thing itself.
  context_type      TEXT        CHECK (context_type IS NULL OR context_type IN ('profile', 'play_call', 'chat')),
  context_id        UUID,
  status            TEXT        NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT user_reports_not_self CHECK (reporter_id <> reported_user_id)
);

CREATE INDEX IF NOT EXISTS idx_user_reports_reporter       ON user_reports(reporter_id);
CREATE INDEX IF NOT EXISTS idx_user_reports_reported_user  ON user_reports(reported_user_id);
CREATE INDEX IF NOT EXISTS idx_user_reports_status         ON user_reports(status);

-- Duplicate-report guard: the same reporter can't file two still-OPEN
-- reports against the same user for the same context (e.g. mashing
-- "Report" on the same profile). A NEW context (or after the earlier
-- report is resolved) is allowed — this is spam protection, not a
-- one-report-ever limit.
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_reports_no_duplicate_open
  ON user_reports(reporter_id, reported_user_id, COALESCE(context_type, ''), COALESCE(context_id::text, ''))
  WHERE status = 'open';
