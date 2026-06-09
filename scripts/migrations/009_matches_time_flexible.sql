-- Module: Matches – add "time is flexible" flag
-- Dependency: 008_matches

ALTER TABLE matches
  ADD COLUMN IF NOT EXISTS time_flexible BOOLEAN NOT NULL DEFAULT FALSE;
