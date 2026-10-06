-- Module: Profile Sport-Specific Skills
-- Dependency: 002_users, 001_sports, 003_profiles (user_sports)
--
-- One skill rating per (user, sport) — independent of the global
-- profiles.skill_level (kept as-is: a compatibility/fallback value still
-- read by Discover, Matches, and Chat — this migration/feature never
-- touches that column) and of user_sports (pure sport membership; still
-- carries no skill value of its own). A row here may only exist for a
-- sport the user already has in user_sports — enforced at the service
-- layer (SPORT_NOT_SELECTED), not by a DB trigger, matching this
-- codebase's existing preference for application-layer business-rule
-- enforcement (ownership checks, overlap checks, etc.) over triggers.
--
-- References users(id) (not profiles(id)), matching every other per-user
-- child table added in this project (profile_photos, profile_playing_areas,
-- profile_availability, etc.).

CREATE TABLE IF NOT EXISTS profile_sport_skills (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sport_id    INTEGER     NOT NULL REFERENCES sports(id) ON DELETE CASCADE,
  skill_level TEXT        NOT NULL CHECK (skill_level IN ('beginner', 'intermediate', 'advanced')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, sport_id)
);

-- No separate index on user_id alone: the UNIQUE(user_id, sport_id)
-- constraint above already creates a btree index whose leftmost column is
-- user_id, which already serves "WHERE user_id = X" (GET /sport-skills)
-- lookups efficiently — a second single-column index would be redundant.
