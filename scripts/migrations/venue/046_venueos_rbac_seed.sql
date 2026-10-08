-- ============================================================
-- Migration 046: VenueOS RBAC permission seed + owner backfill
-- Apply ONLY to NEW_VENUE_DB_URL via run-venue-migration.js
-- ============================================================

INSERT INTO permissions (key, description) VALUES
  ('org.read', 'Read organisation'),
  ('org.update', 'Update organisation'),
  ('staff.read', 'Read staff directory and assignments'),
  ('staff.invite', 'Invite staff'),
  ('staff.manage', 'Manage staff directory'),
  ('roles.manage', 'Manage roles and permissions'),
  ('venue.read', 'Read venue profile'),
  ('venue.update', 'Update venue profile'),
  ('bookings.read', 'List and view bookings'),
  ('bookings.create', 'Create desk bookings'),
  ('bookings.cancel', 'Cancel bookings'),
  ('facilities.read', 'List facilities'),
  ('facilities.manage', 'Create/update facilities'),
  ('allocations.manage', 'Create/cancel facility allocations'),
  ('customers.read', 'List customers'),
  ('customers.write', 'Walk-in and guest updates'),
  ('pricing.manage', 'Manage pricing rules and slots'),
  ('invoices.read', 'List invoices'),
  ('invoices.write', 'Create invoices'),
  ('payments.read', 'View payments'),
  ('payments.refund', 'Request refunds'),
  ('reviews.reply', 'Reply to reviews'),
  ('reports.read', 'View reports and overview')
ON CONFLICT (key) DO NOTHING;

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
    'org.read', 'staff.read', 'staff.invite', 'venue.read', 'venue.update',
    'bookings.read', 'bookings.create', 'bookings.cancel',
    'facilities.read', 'facilities.manage', 'allocations.manage',
    'customers.read', 'customers.write', 'pricing.manage',
    'invoices.read', 'invoices.write', 'payments.read', 'payments.refund',
    'reviews.reply', 'reports.read'
  )
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE LOWER(r.name) IN ('staff', 'receptionist')
  AND p.key IN (
    'venue.read', 'bookings.read', 'bookings.create',
    'facilities.read', 'customers.read', 'customers.write',
    'invoices.read', 'payments.read', 'reports.read'
  )
ON CONFLICT DO NOTHING;
