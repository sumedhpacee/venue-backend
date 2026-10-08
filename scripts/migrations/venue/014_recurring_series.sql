-- VenueOS table recurring_series. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE recurring_series (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id integer NOT NULL REFERENCES venues (id),
  created_by_staff_id uuid REFERENCES staff_accounts (id),
  recurrence_rule text,
  start_date date,
  end_date date,
  status text,
  created_at timestamptz,
  updated_at timestamptz
);
