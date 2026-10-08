-- VenueOS table settlements. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id integer NOT NULL REFERENCES venues (id),
  bank_account_id uuid REFERENCES venue_bank_accounts (id),
  period_start date,
  period_end date,
  gross_amount numeric(10, 2),
  commission_amount numeric(10, 2),
  gateway_fee numeric(10, 2),
  net_amount numeric(10, 2),
  status text,
  utr text,
  paid_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
);
