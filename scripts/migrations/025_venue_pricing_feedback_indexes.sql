-- Module: Venues (performance)
-- Dependency: 004_venues
--
-- venues.service.js's listVenues() runs a per-venue correlated subquery
-- against venue_pricing (availability + current price) and a LEFT JOIN
-- against venue_feedback (rating) for every row it returns. Both tables only
-- had a FK constraint on venue_id, which Postgres does NOT auto-index — so
-- both lookups were sequential-scanning venue_pricing/venue_feedback once
-- per venue on every /api/v1/venues request. Purely additive; does not
-- change any query result, only how it's planned/executed.

CREATE INDEX IF NOT EXISTS idx_venue_pricing_venue_id  ON venue_pricing(venue_id);
CREATE INDEX IF NOT EXISTS idx_venue_feedback_venue_id ON venue_feedback(venue_id);
