-- One active assignment per staff account at a venue (VenueOS patient-lake only).
-- Apply: node scripts/run-venue-migration.js 050_staff_assignment_unique_active.sql

-- Deactivate exact duplicate active rows (same account/org/venue/role); keep earliest.
WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY staff_account_id, organisation_id, venue_id, role_id
      ORDER BY created_at ASC NULLS LAST, id ASC
    ) AS rn
  FROM staff_assignments
  WHERE active = true
    AND venue_id IS NOT NULL
    AND (ends_at IS NULL OR ends_at > NOW())
)
UPDATE staff_assignments sa
SET active = false, ends_at = NOW()
FROM ranked
WHERE sa.id = ranked.id
  AND ranked.rn > 1;

-- If multiple different roles remain active at the same venue, keep earliest only.
WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY staff_account_id, organisation_id, venue_id
      ORDER BY created_at ASC NULLS LAST, id ASC
    ) AS rn
  FROM staff_assignments
  WHERE active = true
    AND venue_id IS NOT NULL
    AND (ends_at IS NULL OR ends_at > NOW())
)
UPDATE staff_assignments sa
SET active = false, ends_at = NOW()
FROM ranked
WHERE sa.id = ranked.id
  AND ranked.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS staff_assignments_one_active_per_venue
  ON staff_assignments (staff_account_id, organisation_id, venue_id)
  WHERE active = true AND venue_id IS NOT NULL;
