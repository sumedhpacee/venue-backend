-- VenueOS table academy_roster. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE academy_roster (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES academy_batches (id),
  user_id uuid REFERENCES users (id),
  guest_customer_id uuid REFERENCES guest_customers (id),
  joined_at timestamptz,
  left_at timestamptz,
  CONSTRAINT academy_roster_exactly_one_customer
    CHECK (num_nonnulls(user_id, guest_customer_id) = 1)
);
