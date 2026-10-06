-- VenueOS table venue_customers. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE venue_customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id integer NOT NULL REFERENCES venues (id),
  user_id uuid NOT NULL REFERENCES users (id),
  status text,
  notes text,
  tags text[],
  marketing_consent boolean,
  first_seen_at timestamptz,
  source text,
  created_at timestamptz,
  updated_at timestamptz,
  UNIQUE (venue_id, user_id)
);
