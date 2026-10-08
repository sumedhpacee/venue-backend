-- ============================================================
-- Migration 048: Phase 9–11 permissions + role grants
-- Apply ONLY to NEW_VENUE_DB_URL via run-venue-migration.js
-- ============================================================

INSERT INTO permissions (key, description) VALUES
  ('venue_setup.read', 'Read venue hours, settings, policies, legal entities, bank accounts'),
  ('venue_setup.manage', 'Manage venue hours, settings, policies, legal entities, bank accounts'),
  ('campaigns.read', 'List and view campaigns'),
  ('campaigns.manage', 'Create and update campaigns'),
  ('growth_credits.read', 'View growth credit balance and ledger'),
  ('growth_credits.post', 'Post growth credit ledger entries (append-only)'),
  ('ad_wallet.read', 'View ad wallet balance and ledger'),
  ('ad_wallet.post', 'Post ad wallet ledger entries (append-only)'),
  ('support.read', 'List and view support tickets'),
  ('support.manage', 'Create and update support tickets'),
  ('audit.read', 'Read audit event history')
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
    'venue_setup.read', 'venue_setup.manage',
    'campaigns.read', 'campaigns.manage',
    'growth_credits.read', 'growth_credits.post',
    'ad_wallet.read', 'ad_wallet.post',
    'support.read', 'support.manage',
    'audit.read'
  )
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE LOWER(r.name) IN ('staff', 'receptionist')
  AND p.key IN (
    'venue_setup.read',
    'campaigns.read',
    'growth_credits.read',
    'ad_wallet.read',
    'support.read', 'support.manage',
    'audit.read'
  )
ON CONFLICT DO NOTHING;
