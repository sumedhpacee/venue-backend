-- Module: Matches
-- Dependency: 002_users, 001_sports

-- ─────────────────────────────────────────────
-- 1. groups — basic groups/squads table
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS groups (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name         TEXT        NOT NULL,
  description  TEXT,
  creator_id   UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sport_id     INTEGER     REFERENCES sports(id) ON DELETE SET NULL,
  max_members  INTEGER     DEFAULT 50,
  created_at   TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_groups_creator ON groups(creator_id);

-- ─────────────────────────────────────────────
-- 2. group_members — who belongs to which group
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS group_members (
  group_id    UUID        NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id     UUID        NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
  role        VARCHAR(20) NOT NULL DEFAULT 'member',  -- admin | member
  joined_at   TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  PRIMARY KEY (group_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_group_members_user ON group_members(user_id);

-- ─────────────────────────────────────────────
-- 3. matches — the core match/game entity
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS matches (
  id               UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id       UUID           NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sport_id         INTEGER        NOT NULL REFERENCES sports(id) ON DELETE RESTRICT,

  title            TEXT           NOT NULL,                        -- auto-generated: "<Sport> pickup"
  match_type       VARCHAR(20)    NOT NULL DEFAULT 'casual',       -- casual | competitive | practice
  match_date       DATE           NOT NULL,
  start_time       TIME           NOT NULL,
  end_time         TIME,                                           -- optional end time

  max_players      INTEGER        NOT NULL CHECK (max_players >= 1),
  current_players  INTEGER        NOT NULL DEFAULT 0,

  skill_level      VARCHAR(20)    NOT NULL DEFAULT 'intermediate', -- beginner | intermediate | advanced
  deposit_amount   NUMERIC(10,2)  DEFAULT 0,                       -- informational only (₹20/35/50)
  visibility       VARCHAR(20)    NOT NULL DEFAULT 'public',       -- public | group_only | private

  location_text    TEXT,                                            -- freeform location description
  latitude         DOUBLE PRECISION,
  longitude        DOUBLE PRECISION,

  group_id         UUID           REFERENCES groups(id) ON DELETE SET NULL,

  status           VARCHAR(20)    NOT NULL DEFAULT 'open',  -- open | full | cancelled | completed | expired
  created_at       TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_matches_creator    ON matches(creator_id);
CREATE INDEX IF NOT EXISTS idx_matches_sport      ON matches(sport_id);
CREATE INDEX IF NOT EXISTS idx_matches_status     ON matches(status);
CREATE INDEX IF NOT EXISTS idx_matches_visibility ON matches(visibility);
CREATE INDEX IF NOT EXISTS idx_matches_date       ON matches(match_date);
CREATE INDEX IF NOT EXISTS idx_matches_group      ON matches(group_id);

-- ─────────────────────────────────────────────
-- 4. match_join_requests — swipe-right join flow
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS match_join_requests (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id         UUID        NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  requester_id     UUID        NOT NULL REFERENCES users(id)   ON DELETE CASCADE,
  status           VARCHAR(20) NOT NULL DEFAULT 'pending',  -- pending | accepted | rejected
  created_at       TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_match_requester UNIQUE (match_id, requester_id)
);

CREATE INDEX IF NOT EXISTS idx_join_requests_match     ON match_join_requests(match_id);
CREATE INDEX IF NOT EXISTS idx_join_requests_requester ON match_join_requests(requester_id);
CREATE INDEX IF NOT EXISTS idx_join_requests_status    ON match_join_requests(status);

-- ─────────────────────────────────────────────
-- 5. match_dismissed — swipe-left (hide match from feed)
-- ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS match_dismissed (
  user_id     UUID NOT NULL REFERENCES users(id)    ON DELETE CASCADE,
  match_id    UUID NOT NULL REFERENCES matches(id)  ON DELETE CASCADE,
  created_at  TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, match_id)
);

-- Link conversations to groups (groups is defined above, conversations in 006_chat)
ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS group_id UUID REFERENCES groups(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_conversations_group ON conversations(group_id);

ALTER TABLE matches
  ADD COLUMN IF NOT EXISTS time_flexible BOOLEAN NOT NULL DEFAULT FALSE;
