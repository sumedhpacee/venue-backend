-- VenueOS table staff_invites. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE staff_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations (id),
  venue_id integer REFERENCES venues (id),
  email text,
  phone text,
  role_id uuid NOT NULL REFERENCES roles (id),
  status text NOT NULL,
  expires_at timestamptz,
  accepted_at timestamptz,
  created_at timestamptz
);
