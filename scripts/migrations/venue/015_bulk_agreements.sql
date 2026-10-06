-- VenueOS table bulk_agreements. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE bulk_agreements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id integer NOT NULL REFERENCES venues (id),
  created_by_staff_id uuid REFERENCES staff_accounts (id),
  client_name text,
  agreement_type text,
  facility_id uuid REFERENCES facilities (id),
  start_date date,
  end_date date,
  start_time time,
  end_time time,
  amount numeric(10, 2),
  status text,
  created_at timestamptz,
  updated_at timestamptz
);
