-- Module: Match MVP (Player Recognition)
-- Dependency: 008_matches, 002_users, 026_match_attendance
--
-- One MVP award per match, creator-chosen (no voting in this phase — see
-- Phase 6D-6 analysis). UNIQUE(match_id) — not (match_id, user_id) — is the
-- deliberate structural choice that encodes "exactly one MVP per match" as
-- a hard DB constraint, and makes a "change the MVP" write a plain
-- INSERT ... ON CONFLICT (match_id) DO UPDATE (one atomic statement, no
-- DELETE-then-INSERT race).
--
-- user_id = the MVP recipient. awarded_by = the match creator who chose
-- them (same REFERENCES/ON DELETE RESTRICT convention as
-- match_attendance.marked_by — never let a user-deletion silently erase
-- who made this call).
--
-- Deliberately does NOT add profiles.mvp_count — this project already has
-- two denormalized profile counters that were added and never kept in sync
-- (profiles.matches_played, profiles.respect_score, both confirmed dead in
-- matches.service.js). mvpCount is derived live via COUNT(*) instead (see
-- getMvpCount in matches.service.js).

CREATE TABLE IF NOT EXISTS match_mvp_awards (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id   UUID        NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id    UUID        NOT NULL REFERENCES users(id)   ON DELETE CASCADE,
  awarded_by UUID        NOT NULL REFERENCES users(id)   ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE (match_id)
);

-- No index on match_id alone: the UNIQUE(match_id) constraint above already
-- creates one. user_id needs its own index — mvpCount (COUNT(*) WHERE
-- user_id = ...) and any future "matches I MVP'd" query both filter on it,
-- and it isn't the leftmost (or only) column of any existing index here.
CREATE INDEX IF NOT EXISTS idx_match_mvp_awards_user_id ON match_mvp_awards(user_id);
