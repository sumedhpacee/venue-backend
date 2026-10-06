-- VenueOS table support_tickets. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id integer NOT NULL REFERENCES venues (id),
  created_by_staff_id uuid REFERENCES staff_accounts (id),
  subject text,
  category text,
  priority text,
  description text,
  status text,
  created_at timestamptz,
  updated_at timestamptz
);
