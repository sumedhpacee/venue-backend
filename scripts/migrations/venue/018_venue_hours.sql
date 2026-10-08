-- VenueOS table venue_hours. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE venue_hours (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id integer NOT NULL REFERENCES venues (id),
  day_of_week integer NOT NULL,
  open_time time,
  close_time time,
  closed boolean,
  created_at timestamptz,
  updated_at timestamptz
);
