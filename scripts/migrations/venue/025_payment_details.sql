-- VenueOS table payment_details. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE payment_details (
  payment_id uuid PRIMARY KEY REFERENCES payments (id),
  collected_by_staff_id uuid REFERENCES staff_accounts (id),
  reconciliation_status text,
  proof_reference text,
  notes text,
  reconciled_at timestamptz
);
