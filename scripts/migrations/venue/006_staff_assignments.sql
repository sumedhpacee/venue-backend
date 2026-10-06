-- VenueOS table staff_assignments. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE staff_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_account_id uuid NOT NULL REFERENCES staff_accounts (id),
  organisation_id uuid NOT NULL REFERENCES organisations (id),
  venue_id integer REFERENCES venues (id),
  role_id uuid NOT NULL REFERENCES roles (id),
  starts_at timestamptz,
  ends_at timestamptz,
  active boolean NOT NULL,
  created_at timestamptz
);
