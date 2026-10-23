-- VenueOS invitation integrity hardening.
--
-- Apply only after the migration runner has positively verified an authorized
-- non-production NEW_VENUE_DB_URL. This migration intentionally does not alter
-- historical rows. NOT VALID makes the constraint enforce new/changed rows
-- while leaving existing unusable invites available for documented revoke or
-- resend remediation.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'staff_invites_pending_security_check'
  ) THEN
    ALTER TABLE staff_invites
      ADD CONSTRAINT staff_invites_pending_security_check
      CHECK (
        status <> 'pending'
        OR (token_hash IS NOT NULL AND expires_at IS NOT NULL)
      ) NOT VALID;
  END IF;
END $$;
