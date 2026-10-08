-- Module: Match Attendance
-- Dependency: 008_matches, 002_users
--
-- Foundation for real reliability scoring (a later phase — this migration
-- and its service layer deliberately stop at recording attendance; nothing
-- here computes or writes profiles.reliability_score).
--
-- One row per (match, user) — the creator marks each genuine participant's
-- outcome after the match. "Genuine participant" is enforced at the
-- application layer (match creator, or a user with an accepted
-- match_join_requests row) — this table itself doesn't encode that
-- constraint, since match_join_requests already owns it and duplicating it
-- here (e.g. a CHECK referencing another table) isn't something Postgres
-- can express or enforce cleanly.

CREATE TABLE IF NOT EXISTS match_attendance (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id   UUID        NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id    UUID        NOT NULL REFERENCES users(id)   ON DELETE CASCADE,
  status     VARCHAR(20) NOT NULL
               CHECK (status IN ('attended', 'no_show', 'late_cancel')),
  marked_at  TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  marked_by  UUID        NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),

  UNIQUE (match_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_match_attendance_match_id  ON match_attendance(match_id);
CREATE INDEX IF NOT EXISTS idx_match_attendance_user_id   ON match_attendance(user_id);
CREATE INDEX IF NOT EXISTS idx_match_attendance_status    ON match_attendance(status);
