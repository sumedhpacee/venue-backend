-- VenueOS staff onboarding columns. Apply ONLY via:
--   node scripts/run-venue-migration.js 049_staff_onboarding.sql
-- Targets NEW_VENUE_DB_URL (patient-lake). Does not touch PACEE.

ALTER TABLE staff_accounts
  ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;

ALTER TABLE staff_invites
  ADD COLUMN IF NOT EXISTS invited_by_staff_account_id uuid REFERENCES staff_accounts (id),
  ADD COLUMN IF NOT EXISTS display_name text,
  ADD COLUMN IF NOT EXISTS email_status text,
  ADD COLUMN IF NOT EXISTS email_last_error text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'staff_invites_email_status_check'
  ) THEN
    ALTER TABLE staff_invites
      ADD CONSTRAINT staff_invites_email_status_check
      CHECK (
        email_status IS NULL
        OR email_status IN ('pending', 'sent', 'failed', 'skipped')
      );
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS staff_invites_one_pending_email_per_org
  ON staff_invites (organisation_id, lower(email))
  WHERE status = 'pending' AND email IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_staff_invites_invited_by
  ON staff_invites (invited_by_staff_account_id);
