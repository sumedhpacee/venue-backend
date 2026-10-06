-- VenueOS table event_registrations. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE event_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES events (id),
  user_id uuid REFERENCES users (id),
  guest_customer_id uuid REFERENCES guest_customers (id),
  registered_at timestamptz,
  status text,
  CONSTRAINT event_registrations_exactly_one_customer
    CHECK (num_nonnulls(user_id, guest_customer_id) = 1)
);
