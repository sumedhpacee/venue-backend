-- ============================================================
-- Migration 047: Phase 5–8 permissions + role grants
-- Apply ONLY to NEW_VENUE_DB_URL via run-venue-migration.js
-- ============================================================

INSERT INTO permissions (key, description) VALUES
  ('memberships.read', 'List and view membership plans and memberships'),
  ('memberships.manage', 'Create/update/archive plans; assign/renew/cancel memberships'),
  ('academies.read', 'List and view academies, batches, and roster'),
  ('academies.manage', 'Manage academies, batches, and roster'),
  ('equipment.read', 'List and view equipment and issues'),
  ('equipment.manage', 'Manage equipment and issues'),
  ('maintenance.read', 'List and view maintenance tasks'),
  ('maintenance.manage', 'Create/update/complete maintenance tasks'),
  ('events.read', 'List and view events and registrations'),
  ('events.manage', 'Manage events and registrations'),
  ('settlements.read', 'List and view settlements'),
  ('settlements.manage', 'Create and update settlements'),
  ('payments.allocate', 'Allocate payments to bookings')
ON CONFLICT (key) DO NOTHING;

-- Owners get every permission (including newly inserted)
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE LOWER(r.name) = 'owner'
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE LOWER(r.name) IN ('manager', 'venue manager')
  AND p.key IN (
    'memberships.read', 'memberships.manage',
    'academies.read', 'academies.manage',
    'equipment.read', 'equipment.manage',
    'maintenance.read', 'maintenance.manage',
    'events.read', 'events.manage',
    'settlements.read', 'settlements.manage',
    'payments.allocate'
  )
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE LOWER(r.name) IN ('staff', 'receptionist')
  AND p.key IN (
    'memberships.read', 'memberships.manage',
    'academies.read', 'academies.manage',
    'equipment.read', 'equipment.manage',
    'maintenance.read', 'maintenance.manage',
    'events.read', 'events.manage',
    'settlements.read'
  )
ON CONFLICT DO NOTHING;
