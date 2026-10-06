-- VenueOS table membership_plans. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE membership_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id integer NOT NULL REFERENCES venues (id),
  name text,
  description text,
  price numeric(10, 2),
  duration_days integer,
  status text,
  created_at timestamptz,
  updated_at timestamptz
);
