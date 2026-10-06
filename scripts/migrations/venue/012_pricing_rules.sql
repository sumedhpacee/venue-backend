-- VenueOS table pricing_rules. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE pricing_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id integer NOT NULL REFERENCES venues (id),
  facility_id uuid REFERENCES facilities (id),
  sport_id integer REFERENCES sports (id),
  name text NOT NULL,
  priority integer NOT NULL,
  days_of_week integer[],
  start_time time,
  end_time time,
  valid_from date,
  valid_until date,
  price numeric(10, 2) NOT NULL,
  billing_unit text,
  active boolean,
  created_at timestamptz,
  updated_at timestamptz
);
