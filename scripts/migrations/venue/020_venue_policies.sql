-- VenueOS table venue_policies. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE venue_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id integer NOT NULL REFERENCES venues (id),
  policy_type text,
  policy_text text,
  active boolean,
  created_at timestamptz,
  updated_at timestamptz
);
