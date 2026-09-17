-- Module: Competitive Rating V1 (Phase P10)
-- Dependency: 002_users, 001_sports, 008_matches, 026_match_attendance
--
-- Implements the generic match-side/format/result/confirmation/dispute/
-- rating architecture identified in the Phase 10A audit. Nothing here
-- touches attendance, MVP, reliability, or self-selected skill — all
-- remain fully independent, per the locked product decisions.
--
-- ─────────────────────────────────────────────────────────────────────────
-- DESIGN NOTES (read before extending this module)
-- ─────────────────────────────────────────────────────────────────────────
--
-- 1. `format` and `roster_frozen_at` are added directly to `matches` rather
--    than a separate 1:1 "rating config" table — there is exactly one
--    format per match and exactly one freeze moment per match, so a
--    separate table would only add a join for no relational benefit
--    (mirrors this project's existing precedent of adding preference
--    columns directly via ALTER, e.g. profiles.travel_radius_km).
--
-- 2. `match_sides` / `match_side_players` are intentionally NOT the
--    existing `groups`/`group_members` tables. A group is a persistent,
--    reusable social squad; a match side is scoped to exactly one match
--    and has no existence outside it. Conflating the two was explicitly
--    ruled out in the Phase 10A audit.
--
-- 3. `match_side_players.match_id` is a deliberate denormalization (it is
--    reachable via match_side_id -> match_sides.match_id) — it exists
--    solely so `UNIQUE(match_id, user_id)` can be a real DB constraint
--    enforcing "one participant belongs to at most one side per match" at
--    the database level, not just in application code.
--
-- 4. `match_results` is a version CHAIN, not a single mutable row: a
--    correction never overwrites a result, it inserts a new row and links
--    back via `previous_result_id`, flipping the old row's `is_current` to
--    false (enforced as "exactly one current row per match" by the partial
--    unique index below). This is what makes deterministic replay and an
--    honest audit trail possible.
--
-- 5. `rating_events` is the append-only source of truth; `player_sport_ratings`
--    is a derived/cached "current value" row, recomputable from the event
--    log — the exact same split this project already uses for
--    match_attendance (events) -> profiles.reliability_score (derived).
--    A correction never deletes a rating_event; it marks the superseded
--    ones `event_status = 'superseded'` and inserts fresh 'active' events
--    for every match in the replay chain.
--
-- 6. Every FK from these new tables back to `users`/`matches` uses
--    ON DELETE CASCADE for match-scoped rows (a match's sides/results/
--    disputes have no meaning without the match) and ON DELETE RESTRICT
--    for "who did this" actor references (submitted_by, corrected_by,
--    raised_by, resolved_by) — same convention as
--    match_attendance.marked_by / match_mvp_awards.awarded_by, so a
--    user deletion can never silently erase who was responsible for an
--    audit-relevant action.

-- ─── 1. Match-level rating configuration (format + roster freeze) ─────────

ALTER TABLE matches
  ADD COLUMN IF NOT EXISTS format TEXT
    CHECK (format IS NULL OR format IN ('singles', 'doubles', 'five_a_side'));

ALTER TABLE matches
  ADD COLUMN IF NOT EXISTS roster_frozen_at TIMESTAMPTZ;

-- Which (sport, format) combinations are eligible for Competitive Rating
-- V1 is enforced in application code (src/utils/competitiveRating.js),
-- mirroring the existing SPORT_MIN_MATCH_DURATION_MINUTES precedent
-- (src/utils/matchDuration.js) — not encoded as a DB CHECK, since it needs
-- to reference sports.name (via a join), which a column CHECK cannot do.

-- ─── 2. Match sides ────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS match_sides (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id   UUID        NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  side_label TEXT        NOT NULL CHECK (side_label IN ('A', 'B')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE (match_id, side_label)
);

CREATE INDEX IF NOT EXISTS idx_match_sides_match_id ON match_sides(match_id);

-- ─── 3. Match side players (the frozen roster) ────────────────────────

CREATE TABLE IF NOT EXISTS match_side_players (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  match_side_id UUID        NOT NULL REFERENCES match_sides(id) ON DELETE CASCADE,
  -- Denormalized from match_sides.match_id — see design note 3 above.
  match_id      UUID        NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id       UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE (match_side_id, user_id), -- no duplicate membership within one side
  UNIQUE (match_id, user_id)       -- a player is on at most one side per match
);

CREATE INDEX IF NOT EXISTS idx_match_side_players_match_side_id ON match_side_players(match_side_id);
CREATE INDEX IF NOT EXISTS idx_match_side_players_user_id       ON match_side_players(user_id);

-- ─── 4. Match results (version chain — see design note 4) ─────────────

CREATE TABLE IF NOT EXISTS match_results (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id            UUID        NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  outcome             TEXT        NOT NULL CHECK (outcome IN ('side_a_win', 'side_b_win', 'draw')),
  result_detail       TEXT,                          -- freeform score/detail text, kept separate from `outcome` (the Elo-relevant value)
  submitted_by        UUID        NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  submitted_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status              TEXT        NOT NULL DEFAULT 'pending_confirmation'
                         CHECK (status IN ('pending_confirmation', 'confirmed', 'disputed', 'unverified_expired', 'superseded')),
  validation_deadline TIMESTAMPTZ NOT NULL,           -- submitted_at + the configured validation window (72h in V1)
  is_current          BOOLEAN     NOT NULL DEFAULT TRUE,
  previous_result_id  UUID        REFERENCES match_results(id) ON DELETE SET NULL,
  correction_reason   TEXT,
  corrected_by        UUID        REFERENCES users(id) ON DELETE SET NULL,
  corrected_at        TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_match_results_match_id ON match_results(match_id);

-- Exactly one "current" result version per match at any time — the row a
-- correction supersedes has is_current flipped to false in the same
-- transaction that inserts the new one.
CREATE UNIQUE INDEX IF NOT EXISTS idx_match_results_one_current_per_match
  ON match_results(match_id) WHERE is_current;

-- ─── 5. Result confirmations ───────────────────────────────────────────

CREATE TABLE IF NOT EXISTS match_result_confirmations (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  match_result_id  UUID        NOT NULL REFERENCES match_results(id) ON DELETE CASCADE,
  user_id          UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  confirmed_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE (match_result_id, user_id) -- no duplicate confirmation from the same player
);

CREATE INDEX IF NOT EXISTS idx_match_result_confirmations_result_id ON match_result_confirmations(match_result_id);

-- ─── 6. Result disputes ─────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS match_result_disputes (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  match_result_id UUID        NOT NULL REFERENCES match_results(id) ON DELETE CASCADE,
  raised_by       UUID        NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason          TEXT        NOT NULL CHECK (reason IN ('did_not_play', 'wrong_team', 'wrong_result', 'wrong_result_details')),
  detail          TEXT,
  raised_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status          TEXT        NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  resolution      TEXT,
  resolved_by     UUID        REFERENCES users(id) ON DELETE SET NULL,
  resolved_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_match_result_disputes_result_id ON match_result_disputes(match_result_id);

-- ─── 7. Current rating per (user, sport, format) — derived/cached ─────

CREATE TABLE IF NOT EXISTS player_sport_ratings (
  id                   UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              UUID          NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sport_id             INTEGER       NOT NULL REFERENCES sports(id) ON DELETE CASCADE,
  format               TEXT          NOT NULL CHECK (format IN ('singles', 'doubles', 'five_a_side')),
  rating               NUMERIC(10,4) NOT NULL DEFAULT 1200,
  rated_matches_count  INTEGER       NOT NULL DEFAULT 0,
  last_rated_match_at  TIMESTAMPTZ,
  updated_at           TIMESTAMPTZ   NOT NULL DEFAULT NOW(),

  UNIQUE (user_id, sport_id, format)
);

CREATE INDEX IF NOT EXISTS idx_player_sport_ratings_user_id ON player_sport_ratings(user_id);

-- ─── 8. Rating events — append-only source of truth (see design note 5) ──

CREATE TABLE IF NOT EXISTS rating_events (
  id                     UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                UUID          NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sport_id               INTEGER       NOT NULL REFERENCES sports(id) ON DELETE CASCADE,
  format                 TEXT          NOT NULL CHECK (format IN ('singles', 'doubles', 'five_a_side')),
  match_id               UUID          NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  match_result_id        UUID          NOT NULL REFERENCES match_results(id) ON DELETE CASCADE,
  side_label             TEXT          NOT NULL CHECK (side_label IN ('A', 'B')),
  pre_rating             NUMERIC(10,4) NOT NULL,
  opponent_side_rating   NUMERIC(10,4) NOT NULL, -- the other side's average pre-match rating (transparency: "why did I gain/lose this much")
  expected_outcome       NUMERIC(10,6) NOT NULL,
  actual_outcome         NUMERIC(3,2)  NOT NULL CHECK (actual_outcome IN (0, 0.5, 1)),
  rating_delta           NUMERIC(10,4) NOT NULL,
  post_rating            NUMERIC(10,4) NOT NULL,
  k_factor               INTEGER       NOT NULL,
  algorithm_version      TEXT          NOT NULL DEFAULT 'elo-v1',
  event_status           TEXT          NOT NULL DEFAULT 'active' CHECK (event_status IN ('active', 'superseded')),
  -- If this event is a replay-recalculation triggered by an earlier
  -- match's correction, points at the event it superseded (for this exact
  -- match_result_id/user_id pair) — forms the deterministic replay chain.
  replay_of_event_id     UUID          REFERENCES rating_events(id) ON DELETE SET NULL,
  created_at             TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rating_events_user_sport_format ON rating_events(user_id, sport_id, format);
CREATE INDEX IF NOT EXISTS idx_rating_events_match_result_id   ON rating_events(match_result_id);
CREATE INDEX IF NOT EXISTS idx_rating_events_match_id          ON rating_events(match_id);

-- Duplicate-application protection: at most one ACTIVE event per
-- (match_result, user) at a time — a replay/correction supersedes the old
-- one (event_status = 'superseded') before/while inserting the new one,
-- so this index is never violated by a legitimate replay, only by an
-- actual duplicate-application bug.
CREATE UNIQUE INDEX IF NOT EXISTS idx_rating_events_one_active_per_result_user
  ON rating_events(match_result_id, user_id) WHERE event_status = 'active';
