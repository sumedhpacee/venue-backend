-- Module: Profile Preferred Playing Areas
-- Dependency: 002_users
--
-- Multiple named preferred-playing-area points per user. Fully independent
-- of profiles.latitude/longitude (the user's own single "home point",
-- already consumed by discover.service.js) — this migration/feature does
-- not read, write, or repurpose that column pair in any way.
--
-- References users(id) (not profiles(id)), matching this codebase's
-- established convention for per-user child tables (match_attendance,
-- profile_photos, matches.creator_id, etc.) — req.userId from requireAuth
-- is already a users.id.
--
-- No maximum-area-count constraint — explicit product decision, same as
-- the profile gallery in 027.

CREATE TABLE IF NOT EXISTS profile_playing_areas (
  id         UUID             PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID             NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT             NOT NULL,
  latitude   DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude  DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  position   INTEGER          NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ      NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ      NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profile_playing_areas_user_position
  ON profile_playing_areas(user_id, position);
