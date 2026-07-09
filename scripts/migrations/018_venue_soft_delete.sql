-- Module: Venue soft delete
-- Dependency: 004_venues

ALTER TABLE venues
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP;

-- Partial index keeps active-venue reads fast as soft-deleted rows accumulate.
CREATE INDEX IF NOT EXISTS idx_venues_active ON venues (id) WHERE deleted_at IS NULL;
