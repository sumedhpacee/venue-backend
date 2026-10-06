-- VenueOS table booking_details. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE booking_details (
  booking_id uuid PRIMARY KEY REFERENCES bookings (id),
  created_by_staff_id uuid REFERENCES staff_accounts (id),
  pricing_rule_id uuid REFERENCES pricing_rules (id),
  recurring_series_id uuid REFERENCES recurring_series (id),
  bulk_agreement_id uuid REFERENCES bulk_agreements (id),
  activity_title text,
  tax_amount numeric(10, 2),
  player_count integer,
  internal_notes text,
  created_at timestamptz,
  updated_at timestamptz
);
