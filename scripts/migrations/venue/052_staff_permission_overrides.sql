-- Individual staff permission overrides (grant/deny). VenueOS patient-lake only.
-- Apply: node scripts/run-venue-migration.js 052_staff_permission_overrides.sql
-- Idempotent. Does not modify role_permissions, staff_assignments, or PACEE.

CREATE TABLE IF NOT EXISTS staff_permission_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_account_id uuid NOT NULL REFERENCES staff_accounts (id),
  organisation_id uuid NOT NULL REFERENCES organisations (id),
  venue_id integer NOT NULL REFERENCES venues (id),
  permission_id uuid NOT NULL REFERENCES permissions (id),
  effect text NOT NULL CHECK (effect IN ('grant', 'deny')),
  created_by_staff_account_id uuid REFERENCES staff_accounts (id),
  updated_by_staff_account_id uuid REFERENCES staff_accounts (id),
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE (staff_account_id, organisation_id, venue_id, permission_id)
);

CREATE INDEX IF NOT EXISTS idx_spo_lookup
  ON staff_permission_overrides (staff_account_id, organisation_id, venue_id);
