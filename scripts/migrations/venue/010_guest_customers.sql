-- VenueOS table guest_customers. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE guest_customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id integer NOT NULL REFERENCES venues (id),
  name text NOT NULL,
  phone text NOT NULL,
  email text,
  status text,
  converted_user_id uuid REFERENCES users (id),
  converted_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
);
