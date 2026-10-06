-- VenueOS table academy_batches. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE academy_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  academy_id uuid NOT NULL REFERENCES academies (id),
  name text NOT NULL,
  coach_staff_id uuid REFERENCES staff_accounts (id),
  days text,
  start_time time,
  end_time time,
  capacity integer,
  fee numeric(10, 2),
  status text,
  created_at timestamptz,
  updated_at timestamptz
);
