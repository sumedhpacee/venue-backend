-- VenueOS table events. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id integer NOT NULL REFERENCES venues (id),
  sport_id integer REFERENCES sports (id),
  allocation_id uuid REFERENCES facility_allocations (id),
  name text,
  event_type text,
  created_by_staff_id uuid REFERENCES staff_accounts (id),
  capacity integer,
  registered_count integer,
  revenue numeric(10, 2),
  status text,
  created_at timestamptz,
  updated_at timestamptz
);
