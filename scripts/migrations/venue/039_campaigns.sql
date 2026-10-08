-- VenueOS table campaigns. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id integer NOT NULL REFERENCES venues (id),
  created_by_staff_id uuid REFERENCES staff_accounts (id),
  name text,
  objective text,
  audience text,
  channel text,
  start_date date,
  end_date date,
  budget numeric(10, 2),
  credits_used numeric(10, 2),
  description text,
  status text,
  created_at timestamptz,
  updated_at timestamptz
);
