-- Module: Profile Gallery
-- Dependency: 002_users
--
-- Multiple gallery photos per user, fully additive and separate from the
-- existing single avatar (profiles.photo_url) — that column, its service
-- functions (getProfilePhotoUrl/updateProfilePhotoUrl/removeProfilePhotoUrl),
-- and its upload/delete endpoints are untouched by this migration.
--
-- References users(id) (not profiles(id)) to match this codebase's
-- established convention — every other per-user table (match_attendance,
-- matches.creator_id, etc.) FKs to users(id) directly; req.userId from
-- requireAuth is already a users.id.
--
-- No maximum-photo-count constraint — explicit product decision (Phase 6C):
-- no cap exists in the current product requirements or code, so none is
-- invented here.

CREATE TABLE IF NOT EXISTS profile_photos (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  photo_url  TEXT        NOT NULL,
  public_id  TEXT        NOT NULL,
  position   INTEGER     NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profile_photos_user_position ON profile_photos(user_id, position);
