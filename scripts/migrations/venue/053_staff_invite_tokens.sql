-- VenueOS staff invite secure tokens. Apply ONLY via:
--   node scripts/run-venue-migration.js 053_staff_invite_tokens.sql
-- Targets NEW_VENUE_DB_URL (patient-lake). Does not touch PACEE.

ALTER TABLE staff_invites
  ADD COLUMN IF NOT EXISTS token_hash text;

CREATE INDEX IF NOT EXISTS idx_staff_invites_token_hash
  ON staff_invites (token_hash);
