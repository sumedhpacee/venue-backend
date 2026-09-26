-- Module: Venue facilities (amenities + indoor/outdoor)
-- Dependency: 004_venues
--
-- Mirrors the existing sports / venue_sports pattern exactly: a canonical
-- lookup table (amenities) + a venue_id/amenity_id junction table
-- (venue_amenities), rather than a JSON blob column, so filtering can use
-- the same EXISTS-subquery pattern already proven for the sport filter in
-- venues.service.js (see listVenues).
--
-- Parking and Lighting are amenities (amenity_key = 'parking' / 'lighting'),
-- not separate venues columns — per product spec, avoiding duplicate
-- infrastructure for what is fundamentally the same "does this venue have
-- X" relationship as every other amenity.

CREATE TABLE IF NOT EXISTS amenities (
  id   SERIAL PRIMARY KEY,
  key  TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL
);

-- Canonical, deliberately small starter list — extensible by inserting more
-- rows later, not by schema change.
INSERT INTO amenities (key, name) VALUES
  ('parking',          'Parking'),
  ('washroom',         'Washroom'),
  ('changing_room',    'Changing Room'),
  ('drinking_water',   'Drinking Water'),
  ('seating',          'Seating'),
  ('cafe',             'Cafe/Food'),
  ('equipment_rental', 'Equipment Rental'),
  ('lockers',          'Lockers'),
  ('shower',           'Shower'),
  ('wifi',             'Wi-Fi'),
  ('lighting',         'Lighting')
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS venue_amenities (
  venue_id   INTEGER NOT NULL REFERENCES venues(id)    ON DELETE CASCADE,
  amenity_id INTEGER NOT NULL REFERENCES amenities(id) ON DELETE CASCADE,
  PRIMARY KEY (venue_id, amenity_id)
);

-- The PK above already indexes (venue_id, amenity_id) for "does this venue
-- have amenity X" lookups; this covers the reverse direction — "which
-- venues have amenity X" — used by the amenities filter's EXISTS subquery.
CREATE INDEX IF NOT EXISTS idx_venue_amenities_amenity_id ON venue_amenities(amenity_id);

-- Indoor/outdoor: a single controlled-vocabulary column on venues, not a
-- new table — this is a property of the venue itself, one value per venue,
-- unlike amenities which are many-to-many.
ALTER TABLE venues ADD COLUMN IF NOT EXISTS venue_type VARCHAR(10) NOT NULL DEFAULT 'both';

-- Guard the CHECK constraint add with a catalog lookup: ADD CONSTRAINT has
-- no IF NOT EXISTS, and re-running this file (this runner has no
-- already-applied tracking — see run-migrations.js) would otherwise fail
-- with "constraint already exists" on every subsequent run.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'venues_venue_type_check'
  ) THEN
    ALTER TABLE venues ADD CONSTRAINT venues_venue_type_check
      CHECK (venue_type IN ('indoor', 'outdoor', 'both'));
  END IF;
END $$;
