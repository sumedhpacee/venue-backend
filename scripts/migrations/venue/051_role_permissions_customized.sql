-- VenueOS: track owner permission customisations + idempotent Finance Team role.
-- Apply ONLY via:
--   node scripts/run-venue-migration.js 051_role_permissions_customized.sql
-- Targets NEW_VENUE_DB_URL (patient-lake). Does not touch PACEE.
-- Safe to re-run: does not overwrite owner/manager/staff grants or existing finance customisations.

ALTER TABLE roles
  ADD COLUMN IF NOT EXISTS permissions_customized boolean NOT NULL DEFAULT false;

-- Create missing finance system roles (one per organisation).
INSERT INTO roles (organisation_id, name, description, system_role, created_at, updated_at)
SELECT
  o.id,
  'finance',
  'Finance Team',
  true,
  NOW(),
  NOW()
FROM organisations o
WHERE NOT EXISTS (
  SELECT 1 FROM roles r
  WHERE r.organisation_id = o.id
    AND lower(r.name) = 'finance'
);

-- Default grants only for finance roles that currently have zero permissions
-- (newly created, or empty). Never wipe existing custom finance grants.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.key IN (
  'org.read',
  'venue.read',
  'bookings.read',
  'customers.read',
  'invoices.read',
  'invoices.write',
  'payments.read',
  'payments.refund',
  'payments.allocate',
  'settlements.read',
  'settlements.manage',
  'pricing.manage',
  'reports.read',
  'memberships.read',
  'audit.read'
)
WHERE lower(r.name) = 'finance'
  AND r.system_role = true
  AND NOT EXISTS (
    SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id
  )
ON CONFLICT DO NOTHING;
