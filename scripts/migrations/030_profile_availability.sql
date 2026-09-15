-- Module: Profile Weekly Availability
-- Dependency: 002_users
--
-- Recurring weekly availability windows. Preference data only for this
-- phase — never read by Discover or match filtering/visibility anywhere.
-- day_of_week: 0=Sunday .. 6=Saturday (Postgres EXTRACT(DOW ...) convention,
-- adopted here even though nothing in this migration computes it from a
-- DATE — chosen so a future integration wouldn't have to translate between
-- two different day-numbering schemes). A day with no rows means
-- unavailable — no separate "unavailable" flag/row.
--
-- References users(id) (not profiles(id)), matching every other per-user
-- child table added in this project (profile_photos, profile_playing_areas,
-- match_attendance, etc.).

CREATE TABLE IF NOT EXISTS profile_availability (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day_of_week INTEGER    NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  start_time TIME        NOT NULL,
  end_time   TIME        NOT NULL CHECK (end_time > start_time), -- rejects overnight ranges (no date component to wrap through)
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profile_availability_user_day_start
  ON profile_availability(user_id, day_of_week, start_time);

-- ─────────────────────────────────────────────────────────────────────────
-- Overlap prevention: same user + same day cannot have overlapping windows.
--
-- Postgres has no built-in "time of day range" type (only tsrange/tstzrange/
-- daterange/int4range etc.), so start_time/end_time (TIME) can't be handed
-- directly to a range-typed EXCLUDE constraint. The standard, safe
-- workaround — used here — is to project each window onto an arbitrary
-- FIXED calendar date (2000-01-01) as a plain (timezone-less) timestamp
-- range: this is pure wall-clock arithmetic with no timezone conversion and
-- no dependency on which real calendar date the row is ever queried on, so
-- it exactly represents "distance between two times of day" without
-- inheriting any date/timezone semantics — start_time/end_time themselves
-- remain the columns of record; the fixed-date timestamps exist only inside
-- this constraint's own comparison.
--
-- Built via `date + time` (not `text || time` cast to timestamp) —
-- verified directly against a real Postgres instance: the text-concatenation
-- form throws "functions in index expression must be marked IMMUTABLE"
-- because the text->timestamp cast isn't guaranteed immutable, while the
-- date+time addition operator is.
--
-- EXCLUDE (not just a CHECK) because "no overlapping row already exists"
-- cannot be expressed as a per-row CHECK — it inherently compares against
-- other rows, which is exactly what GiST exclusion constraints are for.
--
-- Requires btree_gist for the `=` operator class on UUID/INTEGER inside a
-- GiST index (GiST doesn't support plain scalar equality without it). This
-- is a standard, widely-supported core Postgres contrib extension — not
-- PostGIS, and not enabled anywhere else in this project yet. Run as its
-- own statement, before the ALTER TABLE, so it's not rolled back together
-- with a later statement if this migration is ever re-attempted after a
-- partial failure.
CREATE EXTENSION IF NOT EXISTS btree_gist;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'excl_profile_availability_no_overlap'
      AND conrelid = 'profile_availability'::regclass
  ) THEN
    ALTER TABLE profile_availability
      ADD CONSTRAINT excl_profile_availability_no_overlap
      EXCLUDE USING gist (
        user_id WITH =,
        day_of_week WITH =,
        tsrange(
          ('2000-01-01'::date + start_time),
          ('2000-01-01'::date + end_time),
          '[)'
        ) WITH &&
      );
  END IF;
END
$$;
