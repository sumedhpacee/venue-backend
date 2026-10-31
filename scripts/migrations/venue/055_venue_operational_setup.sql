-- VenueOS operational setup completion timestamp.
-- Apply only after the migration runner has positively verified an authorized
-- NEW_VENUE_DB_URL. Existing venues with ≥1 active facility AND ≥1 sport are
-- grandfathered as Setup Complete. Zero-facility venues are not backfilled.

ALTER TABLE venues
  ADD COLUMN IF NOT EXISTS operational_setup_completed_at TIMESTAMPTZ;

UPDATE venues v
SET operational_setup_completed_at = COALESCE(v.created_at, NOW())
WHERE v.operational_setup_completed_at IS NULL
  AND EXISTS (
    SELECT 1 FROM facilities f
    WHERE f.venue_id = v.id
      AND f.status = 'active'
  )
  AND EXISTS (
    SELECT 1 FROM venue_sports vs
    WHERE vs.venue_id = v.id
  );
