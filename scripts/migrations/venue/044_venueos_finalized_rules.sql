-- VenueOS finalized business-rule constraints.
-- Apply ONLY to NEW_VENUE_DB_URL (current VenueOS DB).
-- Does not alter PACEE tables or contracts.
-- Does not invent DEFERRED behavior (smart pricing modes, desk payments, ledger enums).

-- ---------------------------------------------------------------------------
-- Helpers: add named CHECK / UNIQUE only if missing
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  -- facilities.status: authoritative active|inactive|archived
  ALTER TABLE facilities ALTER COLUMN status SET DEFAULT 'active';
  UPDATE facilities SET status = 'active' WHERE status IS NULL;
  ALTER TABLE facilities ALTER COLUMN status SET NOT NULL;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'facilities_status_check'
  ) THEN
    ALTER TABLE facilities
      ADD CONSTRAINT facilities_status_check
      CHECK (status IN ('active', 'inactive', 'archived'));
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'facility_allocations_status_check'
  ) THEN
    ALTER TABLE facility_allocations
      ADD CONSTRAINT facility_allocations_status_check
      CHECK (status IN ('active', 'cancelled'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'facility_allocations_booking_id_by_kind'
  ) THEN
    ALTER TABLE facility_allocations
      ADD CONSTRAINT facility_allocations_booking_id_by_kind
      CHECK (
        (kind = 'booking' AND booking_id IS NOT NULL)
        OR (kind IN ('block', 'maintenance', 'holiday') AND booking_id IS NULL)
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'facility_allocations_time_order'
  ) THEN
    ALTER TABLE facility_allocations
      ADD CONSTRAINT facility_allocations_time_order
      CHECK (ends_at > starts_at);
  END IF;
END $$;

-- Overlap protection: excl_facility_allocations_active_no_overlap must already exist.
-- Do not recreate or alter it.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'guest_customers_venue_phone_key'
  ) THEN
    ALTER TABLE guest_customers
      ADD CONSTRAINT guest_customers_venue_phone_key
      UNIQUE (venue_id, phone);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'invoices_exactly_one_customer'
  ) THEN
    ALTER TABLE invoices
      ADD CONSTRAINT invoices_exactly_one_customer
      CHECK (num_nonnulls(user_id, guest_customer_id) = 1);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'organisations_status_check'
  ) THEN
    ALTER TABLE organisations
      ADD CONSTRAINT organisations_status_check
      CHECK (status IN ('active', 'suspended', 'archived'));
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'staff_invites_status_check'
  ) THEN
    ALTER TABLE staff_invites
      ADD CONSTRAINT staff_invites_status_check
      CHECK (status IN ('pending', 'accepted', 'expired', 'revoked'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'staff_invites_contact_check'
  ) THEN
    ALTER TABLE staff_invites
      ADD CONSTRAINT staff_invites_contact_check
      CHECK (num_nonnulls(email, phone) >= 1);
  END IF;
END $$;

ALTER TABLE staff_invites
  ALTER COLUMN expires_at SET DEFAULT (now() + interval '7 days');

-- pricing_rules.status is authoritative; pricing_rules.active is legacy and must not be synced.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'pricing_rules'
      AND column_name = 'status'
  ) THEN
    ALTER TABLE pricing_rules
      ADD COLUMN status text NOT NULL DEFAULT 'draft';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'pricing_rules_status_check'
  ) THEN
    ALTER TABLE pricing_rules
      ADD CONSTRAINT pricing_rules_status_check
      CHECK (status IN ('draft', 'active', 'inactive'));
  END IF;
END $$;

COMMENT ON COLUMN pricing_rules.status IS
  'Authoritative VenueOS pricing-rule state. draft: does not affect player-facing pricing; active: eligible to affect player-facing pricing (via venue_pricing sync); inactive: does not affect player-facing pricing. Do not synchronize with pricing_rules.active.';

COMMENT ON COLUMN pricing_rules.active IS
  'Legacy boolean from initial table create. Not authoritative. Do not synchronize with pricing_rules.status.';

CREATE UNIQUE INDEX IF NOT EXISTS venue_bank_accounts_one_primary_per_venue
  ON venue_bank_accounts (venue_id)
  WHERE is_primary IS TRUE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'venue_hours_venue_id_day_of_week_key'
  ) THEN
    ALTER TABLE venue_hours
      ADD CONSTRAINT venue_hours_venue_id_day_of_week_key
      UNIQUE (venue_id, day_of_week);
  END IF;
END $$;

COMMENT ON COLUMN events.registered_count IS
  'Non-authoritative cache. Prefer counting rows from event_registrations.';

-- Append-only ledgers
CREATE OR REPLACE FUNCTION venueos_forbid_ledger_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION '% is append-only; corrections must insert a new compensating row',
    TG_TABLE_NAME;
END;
$$;

DROP TRIGGER IF EXISTS growth_credit_ledger_append_only ON growth_credit_ledger;
CREATE TRIGGER growth_credit_ledger_append_only
  BEFORE UPDATE OR DELETE ON growth_credit_ledger
  FOR EACH ROW
  EXECUTE FUNCTION venueos_forbid_ledger_mutation();

DROP TRIGGER IF EXISTS ad_wallet_ledger_append_only ON ad_wallet_ledger;
CREATE TRIGGER ad_wallet_ledger_append_only
  BEFORE UPDATE OR DELETE ON ad_wallet_ledger
  FOR EACH ROW
  EXECUTE FUNCTION venueos_forbid_ledger_mutation();

-- Selective FK / lookup indexes (skip columns already uniquely indexed)
CREATE INDEX IF NOT EXISTS idx_guest_customers_venue_id ON guest_customers (venue_id);
CREATE INDEX IF NOT EXISTS idx_guest_customers_converted_user_id ON guest_customers (converted_user_id);
CREATE INDEX IF NOT EXISTS idx_venue_hours_venue_id ON venue_hours (venue_id);
CREATE INDEX IF NOT EXISTS idx_venue_bank_accounts_venue_id ON venue_bank_accounts (venue_id);
CREATE INDEX IF NOT EXISTS idx_pricing_rules_venue_id ON pricing_rules (venue_id);
CREATE INDEX IF NOT EXISTS idx_pricing_rules_facility_id ON pricing_rules (facility_id);
CREATE INDEX IF NOT EXISTS idx_pricing_rules_sport_id ON pricing_rules (sport_id);
CREATE INDEX IF NOT EXISTS idx_invoices_venue_id ON invoices (venue_id);
CREATE INDEX IF NOT EXISTS idx_invoices_user_id ON invoices (user_id);
CREATE INDEX IF NOT EXISTS idx_invoices_guest_customer_id ON invoices (guest_customer_id);
CREATE INDEX IF NOT EXISTS idx_facility_allocations_facility_id ON facility_allocations (facility_id);
CREATE INDEX IF NOT EXISTS idx_facility_allocations_booking_id ON facility_allocations (booking_id);
CREATE INDEX IF NOT EXISTS idx_facilities_sport_id ON facilities (sport_id);
CREATE INDEX IF NOT EXISTS idx_staff_invites_organisation_id ON staff_invites (organisation_id);
CREATE INDEX IF NOT EXISTS idx_staff_invites_venue_id ON staff_invites (venue_id);
CREATE INDEX IF NOT EXISTS idx_staff_invites_role_id ON staff_invites (role_id);
CREATE INDEX IF NOT EXISTS idx_staff_assignments_organisation_id ON staff_assignments (organisation_id);
CREATE INDEX IF NOT EXISTS idx_staff_assignments_venue_id ON staff_assignments (venue_id);
CREATE INDEX IF NOT EXISTS idx_staff_assignments_staff_account_id ON staff_assignments (staff_account_id);
CREATE INDEX IF NOT EXISTS idx_memberships_membership_plan_id ON memberships (membership_plan_id);
CREATE INDEX IF NOT EXISTS idx_memberships_user_id ON memberships (user_id);
CREATE INDEX IF NOT EXISTS idx_memberships_guest_customer_id ON memberships (guest_customer_id);
CREATE INDEX IF NOT EXISTS idx_academy_roster_batch_id ON academy_roster (batch_id);
CREATE INDEX IF NOT EXISTS idx_academy_roster_user_id ON academy_roster (user_id);
CREATE INDEX IF NOT EXISTS idx_academy_roster_guest_customer_id ON academy_roster (guest_customer_id);
CREATE INDEX IF NOT EXISTS idx_event_registrations_event_id ON event_registrations (event_id);
CREATE INDEX IF NOT EXISTS idx_event_registrations_user_id ON event_registrations (user_id);
CREATE INDEX IF NOT EXISTS idx_event_registrations_guest_customer_id ON event_registrations (guest_customer_id);
CREATE INDEX IF NOT EXISTS idx_growth_credit_ledger_venue_id ON growth_credit_ledger (venue_id);
CREATE INDEX IF NOT EXISTS idx_growth_credit_ledger_staff_account_id ON growth_credit_ledger (staff_account_id);
CREATE INDEX IF NOT EXISTS idx_ad_wallet_ledger_venue_id ON ad_wallet_ledger (venue_id);
CREATE INDEX IF NOT EXISTS idx_ad_wallet_ledger_staff_account_id ON ad_wallet_ledger (staff_account_id);
CREATE INDEX IF NOT EXISTS idx_venue_customers_user_id ON venue_customers (user_id);
