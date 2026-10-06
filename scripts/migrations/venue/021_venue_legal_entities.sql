-- VenueOS table venue_legal_entities. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE venue_legal_entities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id integer NOT NULL REFERENCES venues (id),
  legal_name text,
  gstin text,
  pan text,
  registration_number text,
  address text,
  created_at timestamptz,
  updated_at timestamptz
);
