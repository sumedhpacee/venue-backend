-- VenueOS table growth_credit_ledger. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE growth_credit_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id integer NOT NULL REFERENCES venues (id),
  staff_account_id uuid REFERENCES staff_accounts (id),
  amount numeric(10, 2),
  entry_type text,
  reference_type text,
  reference_id uuid,
  description text,
  created_at timestamptz
);
