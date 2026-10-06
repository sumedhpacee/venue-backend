-- VenueOS table facility_allocations. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE facility_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id uuid NOT NULL REFERENCES facilities (id),
  booking_id uuid REFERENCES bookings (id),
  kind text NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  status text NOT NULL,
  created_at timestamptz,
  CONSTRAINT facility_allocations_kind_check
    CHECK (kind IN ('booking', 'block', 'maintenance', 'holiday')),
  CONSTRAINT excl_facility_allocations_active_no_overlap
    EXCLUDE USING gist (
      facility_id WITH =,
      tstzrange(starts_at, ends_at) WITH &&
    ) WHERE (status = 'active')
);
