-- VenueOS table refunds. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES payments (id),
  booking_id uuid NOT NULL REFERENCES bookings (id),
  amount numeric(10, 2) NOT NULL,
  status text NOT NULL,
  reason text,
  created_at timestamptz,
  updated_at timestamptz
);
