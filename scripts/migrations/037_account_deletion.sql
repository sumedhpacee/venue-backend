-- Module: Account Deletion (Phase P12)
-- Dependency: 002_users
--
-- Soft-delete only — NOT a hard DELETE FROM users. Deliberate: several
-- existing FKs are ON DELETE RESTRICT specifically so a user's account
-- can never silently erase who was responsible for an audit-relevant
-- action (match_attendance.marked_by, match_mvp_awards.awarded_by,
-- match_results.submitted_by, match_result_disputes.raised_by — see each
-- of those migrations' own comments). A hard delete would therefore
-- outright FAIL for any user with that kind of history, and for users
-- without it would still destroy relationship history that OTHER users
-- legitimately still need (chat messages they sent, match join requests,
-- notifications, competitive rating history, etc.).
--
-- deleted_at is the single source of truth for "this account is no longer
-- usable": auth.service.js's getUserIdByFirebaseUid excludes deleted
-- users, and account.service.js's own account-deletion flow de-identifies
-- the row's personal fields (email/phone/display_name/photo_url) and
-- removes the genuinely private preference tables (photos, playing
-- areas, availability, sport skills, sport selections) that have zero
-- reference value to any other user. Relationship/history tables are
-- deliberately left alone.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_users_deleted_at ON users(deleted_at) WHERE deleted_at IS NOT NULL;
