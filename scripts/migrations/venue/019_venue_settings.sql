-- VenueOS table venue_settings. Apply only to VENUE_DATABASE_URL.
-- Does not alter existing PACEE tables.

CREATE TABLE venue_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id integer NOT NULL UNIQUE REFERENCES venues (id),
  cancellation_window_hours integer,
  max_advance_booking_days integer,
  advance_deposit_pct numeric(5, 2),
  min_slot_minutes integer,
  max_slot_minutes integer,
  auto_confirm_bookings boolean,
  allow_walk_in_bookings boolean,
  created_at timestamptz,
  updated_at timestamptz
);
