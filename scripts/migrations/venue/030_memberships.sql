-- VenueOS table memberships. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  membership_plan_id uuid NOT NULL REFERENCES membership_plans (id),
  user_id uuid REFERENCES users (id),
  guest_customer_id uuid REFERENCES guest_customers (id),
  start_date date,
  end_date date,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  CONSTRAINT memberships_exactly_one_customer
    CHECK (num_nonnulls(user_id, guest_customer_id) = 1)
);
