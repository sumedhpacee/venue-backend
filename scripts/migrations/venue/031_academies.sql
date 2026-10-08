-- VenueOS table academies. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE academies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id integer NOT NULL REFERENCES venues (id),
  name text,
  sport_id integer REFERENCES sports (id),
  description text,
  status text,
  created_at timestamptz,
  updated_at timestamptz
);
