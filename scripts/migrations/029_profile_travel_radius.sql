-- Module: Profile Travel Radius
-- Dependency: 003_profiles
--
-- A single informational preference on profiles — how far (in km) the user
-- says they're willing to travel. Purely a stored preference for this
-- phase: NOT read by Discover, match filtering, or venue search anywhere.
-- Does not touch profiles.latitude/longitude or /profile/location.
--
-- NUMERIC(6,2) matches the precision style already used on this same table
-- for other decimal preference/score columns.
--
-- Nullable (no radius selected yet is a valid state) with a CHECK requiring
-- any provided value to be strictly greater than 0 — no upper bound.

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS travel_radius_km NUMERIC(6,2);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_profiles_travel_radius_km_positive'
      AND conrelid = 'profiles'::regclass
  ) THEN
    ALTER TABLE profiles
      ADD CONSTRAINT chk_profiles_travel_radius_km_positive
      CHECK (travel_radius_km IS NULL OR travel_radius_km > 0);
  END IF;
END
$$;
