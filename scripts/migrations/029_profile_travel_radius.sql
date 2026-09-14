-- Module: Profile Travel Radius
-- Dependency: 003_profiles
--
-- A single informational preference on profiles — how far (in km) the user
-- says they're willing to travel. Purely a stored preference for this
-- phase: NOT read by Discover, match filtering, or venue search anywhere.
-- Does not touch profiles.latitude/longitude or /profile/location.
--
-- NUMERIC(6,2) matches the precision style already used on this same table
-- for other decimal preference/score columns (reliability_score NUMERIC(5,2),
-- respect_score NUMERIC(3,2) — see 003_profiles.sql) rather than introducing
-- a new numeric convention; 6 total digits comfortably covers any realistic
-- travel distance without inventing a maximum value.
--
-- Nullable (no radius selected yet is a valid state) with a CHECK requiring
-- any provided value to be strictly greater than 0 — no upper bound, per
-- product decision.

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS travel_radius_km NUMERIC(6,2);

-- Postgres has no "ADD CONSTRAINT IF NOT EXISTS" — matching the existing
-- precedent in 024_matches_player_count_check.sql, which also adds a bare
-- CHECK without one. Safe here regardless: travel_radius_km is a brand-new
-- column added by this same migration, so no pre-existing row can already
-- violate it — no NOT VALID needed either (unlike 024, which had to account
-- for existing data it couldn't inspect).
ALTER TABLE profiles
  ADD CONSTRAINT chk_profiles_travel_radius_km_positive
  CHECK (travel_radius_km IS NULL OR travel_radius_km > 0);
