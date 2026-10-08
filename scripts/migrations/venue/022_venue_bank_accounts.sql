-- VenueOS table venue_bank_accounts. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE venue_bank_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id integer NOT NULL REFERENCES venues (id),
  account_name text,
  account_number_encrypted text,
  ifsc text,
  bank_name text,
  verification_status text,
  is_primary boolean,
  created_at timestamptz,
  updated_at timestamptz
);
