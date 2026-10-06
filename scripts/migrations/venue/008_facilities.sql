-- VenueOS table facilities. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE facilities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id integer NOT NULL REFERENCES venues (id),
  sport_id integer NOT NULL REFERENCES sports (id),
  name text NOT NULL,
  facility_type text,
  environment text,
  capacity integer,
  status text,
  base_price numeric(10, 2),
  description text,
  sequence_no integer,
  created_at timestamptz,
  updated_at timestamptz,
  UNIQUE (venue_id, name)
);
