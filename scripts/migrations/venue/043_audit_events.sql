-- VenueOS table audit_events. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_account_id uuid NOT NULL REFERENCES staff_accounts (id),
  organisation_id uuid NOT NULL REFERENCES organisations (id),
  venue_id integer REFERENCES venues (id),
  action text NOT NULL,
  target_type text,
  target_id text,
  metadata jsonb,
  ip_address text,
  created_at timestamptz
);
