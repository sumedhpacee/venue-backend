-- Module: Discover
-- Dependency: 003_profiles, 002_users
-- Adds: lat/lon + player stats to profiles, player_swipes, player_connections

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS latitude          DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS longitude         DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS reliability_score NUMERIC(5,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS respect_score     NUMERIC(3,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS matches_played    INTEGER      DEFAULT 0;

CREATE TABLE IF NOT EXISTS player_swipes (
  swiper_id  UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  swipee_id  UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  direction  VARCHAR(10) NOT NULL CHECK (direction IN ('like', 'pass', 'superlike')),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  PRIMARY KEY (swiper_id, swipee_id)
);

CREATE INDEX IF NOT EXISTS idx_player_swipes_swipee ON player_swipes(swipee_id);

CREATE TABLE IF NOT EXISTS player_connections (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user1_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user2_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  initiator_id UUID NOT NULL REFERENCES users(id),
  created_at   TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE (user1_id, user2_id)
);

CREATE INDEX IF NOT EXISTS idx_player_connections_user1 ON player_connections(user1_id);
CREATE INDEX IF NOT EXISTS idx_player_connections_user2 ON player_connections(user2_id);
