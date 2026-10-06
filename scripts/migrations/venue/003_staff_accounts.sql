-- VenueOS table staff_accounts. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE staff_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name text,
  email text,
  phone text,
  status text,
  created_at timestamptz,
  updated_at timestamptz
);
