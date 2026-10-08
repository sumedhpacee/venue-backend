-- ============================================================
-- Migration 045: Add firebase_uid to staff_accounts
-- ============================================================
--
-- Purpose:
--   Enables VenueOS staff to authenticate independently from
--   PACEE consumer accounts (Rules 1, 4, 24).
--
--   After this migration, requireVenueAuth middleware can look
--   up staff_accounts.firebase_uid instead of falling through
--   to the PACEE users table.
--
-- Rollback:
--   ALTER TABLE staff_accounts DROP COLUMN IF EXISTS firebase_uid;
--   DROP INDEX IF EXISTS idx_staff_accounts_firebase_uid;
-- ============================================================

ALTER TABLE staff_accounts
  ADD COLUMN IF NOT EXISTS firebase_uid TEXT;

-- Unique constraint: one Firebase UID per staff account
ALTER TABLE staff_accounts
  DROP CONSTRAINT IF EXISTS uq_staff_accounts_firebase_uid;

ALTER TABLE staff_accounts
  ADD CONSTRAINT uq_staff_accounts_firebase_uid
  UNIQUE (firebase_uid);

-- Fast lookup index used by requireVenueAuth on every request
CREATE INDEX IF NOT EXISTS idx_staff_accounts_firebase_uid
  ON staff_accounts (firebase_uid)
  WHERE firebase_uid IS NOT NULL;

-- Audit
COMMENT ON COLUMN staff_accounts.firebase_uid IS
  'Firebase Auth UID for VenueOS-native staff login. NULL for legacy/unlinked staff.';
