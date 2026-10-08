-- VenueOS table closures. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE closures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id integer NOT NULL REFERENCES venues (id),
  allocation_id uuid NOT NULL REFERENCES facility_allocations (id),
  title text,
  reason text,
  public_note text,
  created_at timestamptz
);
