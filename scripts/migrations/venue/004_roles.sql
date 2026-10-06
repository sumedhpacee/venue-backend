-- VenueOS table roles. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid REFERENCES organisations (id),
  name text NOT NULL,
  description text,
  system_role boolean,
  created_at timestamptz,
  updated_at timestamptz
);
