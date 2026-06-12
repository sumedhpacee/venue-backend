-- Module: Profiles
-- Dependency: 002_users, 001_sports

CREATE TABLE IF NOT EXISTS profiles (
  id          UUID      PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID      UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  first_name  TEXT,
  last_name   TEXT,
  age         INTEGER,
  gender      TEXT,
  city        TEXT,
  bio         TEXT,
  skill_level TEXT,
  created_at  TIMESTAMP DEFAULT NOW(),
  updated_at  TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profiles_user_id_unique ON profiles(user_id);

CREATE TABLE IF NOT EXISTS user_sports (
  user_id  UUID    NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
  sport_id INTEGER NOT NULL REFERENCES sports(id),
  PRIMARY KEY (user_id, sport_id)
);

CREATE TABLE IF NOT EXISTS onboarding_progress (
  user_id      UUID    NOT NULL PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  current_step INTEGER NOT NULL DEFAULT 1,
  is_complete  BOOLEAN NOT NULL DEFAULT false,
  completed_at TIMESTAMP WITH TIME ZONE,
  updated_at   TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subscription (
  user_id    UUID REFERENCES users(id) ON DELETE CASCADE,
  tier       INTEGER,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS latitude          DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS longitude         DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS reliability_score NUMERIC(5,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS respect_score     NUMERIC(3,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS matches_played    INTEGER      DEFAULT 0,
  ADD COLUMN IF NOT EXISTS photo_url         TEXT;
